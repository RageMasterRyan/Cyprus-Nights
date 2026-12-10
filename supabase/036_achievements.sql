-- 036: Achievements ("Night Out Passport").
-- Each verified visit (check-in + "Still here?") becomes a permanent, private stamp: which bar, which night, what hour.
-- Visits themselves are deleted after 7 days, so stamps are what achievements count.
-- All achievement rules live here; the app only shows names and icons.

create table if not exists public.stamps (
  user_id uuid not null references auth.users(id) on delete cascade,
  venue_id text not null references public.venues(id) on delete cascade,
  night date not null,          -- the night out, Cyprus time; check-ins before 6am count as the night before
  hour smallint not null,       -- check-in hour, Cyprus time (0-23)
  created_at timestamptz not null default now(),
  primary key (user_id, venue_id, night)
);
create index if not exists stamps_user_night on public.stamps (user_id, night);
create index if not exists stamps_venue on public.stamps (venue_id);
alter table public.stamps enable row level security;
drop policy if exists "stamps own read" on public.stamps;
create policy "stamps own read" on public.stamps for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "stamps own delete" on public.stamps;
create policy "stamps own delete" on public.stamps for delete to authenticated using (user_id = (select auth.uid()));

create table if not exists public.achievements (
  user_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, code)
);
alter table public.achievements enable row level security;
drop policy if exists "achievements own read" on public.achievements;
create policy "achievements own read" on public.achievements for select to authenticated using (user_id = (select auth.uid()));

-- Progress towards every achievement for one person: code, name, current value, target.
create or replace function public._achv_progress(p_uid uuid)
returns table (code text, name text, cur int, target int)
language sql stable security definer set search_path = '' as $$
  with s as (select st.*, v.district from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  wk as (select distinct date_trunc('week', night)::date w from s where extract(dow from night) in (5,6,0)),
  runs as (select count(*) c from (select w, w - (row_number() over (order by w))::int * 7 g from wk) x group by g),
  m as (select
      (select count(*) from s)::int visits,
      (select count(distinct venue_id) from s)::int bars,
      coalesce((select max(c) from (select count(*) c from s group by night) x), 0)::int best_night,
      coalesce((select max(c) from runs), 0)::int weekends,
      (select count(distinct district) from s)::int districts,
      coalesce((select max(c) from (select count(distinct venue_id) c from s group by district) x), 0)::int local,
      coalesce((select max(c) from (select count(*) c from s group by venue_id) x), 0)::int regular,
      (select count(*) from s where hour between 1 and 4)::int owl,
      (select count(*) from s where hour between 6 and 17)::int early,
      (select count(*) from s where extract(month from night) = 12 and extract(day from night) = 31)::int nye,
      (select count(*) from public.review_authors ra where ra.user_id = p_uid)::int reviews
  )
  select d.code, d.name, least(d.val, d.target), d.target from m, lateral (values
    ('first_round',   'First Round',          m.visits,     1),
    ('bar_hopper',    'Bar Hopper',           m.bars,       5),
    ('connoisseur',   'Connoisseur',          m.bars,       15),
    ('legend',        'Legend of the Night',  m.bars,       30),
    ('triple',        'Triple Threat',        m.best_night, 3),
    ('marathon',      'Marathon Night',       m.best_night, 5),
    ('weekend_4',     'Weekend Warrior',      m.weekends,   4),
    ('weekend_8',     'Never Miss a Weekend', m.weekends,   8),
    ('weekend_12',    'Season Ticket',        m.weekends,   12),
    ('local',         'Local Hero',           m.local,      5),
    ('island',        'Island Hopper',        m.districts,  5),
    ('regular',       'The Regular',          m.regular,    5),
    ('night_owl',     'Night Owl',            m.owl,        1),
    ('sundowner',     'Sundowner',            m.early,      1),
    ('countdown',     'Countdown',            m.nye,        1),
    ('first_verdict', 'First Verdict',        m.reviews,    1),
    ('critic',        'Trusted Critic',       m.reviews,    10),
    ('voice',         'Voice of the Night',   m.reviews,    25)
  ) as d(code, name, val, target);
$$;

-- Unlock anything newly reached, with a notification for each.
create or replace function public._award(p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if p_uid is null then return; end if;
  for r in
    insert into public.achievements (user_id, code)
    select p_uid, p.code from public._achv_progress(p_uid) p where p.cur >= p.target
    on conflict do nothing
    returning code
  loop
    insert into public.notifications (user_id, kind, body)
    select p_uid, 'achievement', '🏆 Achievement unlocked: ' || p.name || '. See it in your Night Out Passport.'
    from public._achv_progress(p_uid) p where p.code = r.code;
  end loop;
end $$;

create or replace function public._stamp_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.confirmed_at is not null and old.confirmed_at is null then
    insert into public.stamps (user_id, venue_id, night, hour)
    values (new.user_id, new.venue_id,
            ((new.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date,
            extract(hour from (new.started_at at time zone 'Asia/Nicosia'))::smallint)
    on conflict do nothing;
    perform public._award(new.user_id);
  end if;
  return null;
end $$;
drop trigger if exists visits_stamp on public.visits;
create trigger visits_stamp after update of confirmed_at on public.visits for each row execute function public._stamp_visit();

create or replace function public._award_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public._award(new.user_id); return null; end $$;
drop trigger if exists review_authors_award on public.review_authors;
create trigger review_authors_award after insert on public.review_authors for each row execute function public._award_review();

-- What the account page shows.
create or replace function public.my_passport() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  return jsonb_build_object(
    'progress', coalesce((select jsonb_object_agg(code, jsonb_build_array(cur, target)) from public._achv_progress(uid)), '{}'),
    'unlocked', coalesce((select jsonb_object_agg(code, unlocked_at) from public.achievements where user_id = uid), '{}'),
    'stamps', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', night, 'h', hour) order by night desc, hour desc)
                        from public.stamps where user_id = uid), '[]'));
end $$;

revoke all on function public._achv_progress(uuid) from public, anon, authenticated;
revoke all on function public._award(uuid) from public, anon, authenticated;
revoke all on function public._stamp_visit() from public, anon, authenticated;
revoke all on function public._award_review() from public, anon, authenticated;
revoke all on function public.my_passport() from public, anon;
grant execute on function public.my_passport() to authenticated;

-- Push notifications: title and link for the new kind.
create or replace function public._push_title(p_kind text)
 returns text language sql immutable set search_path to '' as $function$
  select case p_kind
    when 'new_show' then 'New show'
    when 'show_reminder' then 'Starting soon'
    when 'going_cancelled' then 'Show cancelled'
    when 'new_deal' then 'New deal'
    when 'plan_joined' then 'Someone joined your plan'
    when 'plan_updated' then 'Plan changed'
    when 'plan_deleted' then 'Plan cancelled'
    when 'new_follower' then 'New follower'
    when 'taxi_recommended' then 'Your taxi firm was recommended'
    when 'booking_request' then 'New booking request'
    when 'booking_reply' then 'Booking update'
    when 'show_cancelled' then 'Show cancelled'
    when 'claim_verified' then 'Claim verified'
    when 'claim_declined' then 'Claim not approved'
    when 'claim_removed' then 'Claim removed'
    when 'venue_added' then 'Now on the map'
    when 'act_added' then 'New act'
    when 'act_added_own' then 'Your act is on Cyprus Nights'
    when 'act_declined' then 'Act not added'
    when 'dispute_upheld' then 'Dispute update'
    when 'dispute_declined' then 'Dispute update'
    when 'new_report' then 'New problem report'
    when 'deal_ended' then 'Deal ended'
    when 'show_update' then 'Show update'
    when 'review_reply' then 'Reply to your review'
    when 'weekly_summary' then 'Your week on Cyprus Nights'
    when 'achievement' then 'Achievement unlocked'
    else 'Cyprus Nights' end
$function$;

create or replace function public._queue_push()
 returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  insert into public.push_queue (user_id, title, body, url, tag)
  select n.user_id, public._push_title(n.kind), left(n.body, 300),
         case when n.kind in ('new_show','show_reminder','show_update') and n.event_id is not null then './?show=' || n.event_id
              when n.kind in ('going_cancelled','new_deal','deal_ended') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('plan_joined','plan_updated') and n.plan_id is not null then './?myplan=' || n.plan_id
              when n.kind = 'new_report' then './?admin=reports'
              when n.kind in ('review_reply','weekly_summary') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('review_reply','weekly_summary') and n.act_id is not null then './?act=' || n.act_id
              when n.kind = 'achievement' then './?passport'
              else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $function$;

-- Stamps for visits already verified, then unlock what they've earned.
insert into public.stamps (user_id, venue_id, night, hour)
select user_id, venue_id, ((started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date,
       extract(hour from (started_at at time zone 'Asia/Nicosia'))::smallint
from public.visits where confirmed_at is not null
on conflict do nothing;
do $$ declare u uuid; begin
  for u in select distinct user_id from public.stamps union select distinct user_id from public.review_authors loop
    perform public._award(u);
  end loop;
end $$;

-- (applied as "achievements_one_notification") Several unlocks at once send one combined notification.
create or replace function public._award(p_uid uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare names text[];
begin
  if p_uid is null then return; end if;
  with ins as (
    insert into public.achievements (user_id, code)
    select p_uid, p.code from public._achv_progress(p_uid) p where p.cur >= p.target
    on conflict do nothing returning code)
  select array_agg(p.name order by p.target, p.name) into names
  from ins join public._achv_progress(p_uid) p on p.code = ins.code;
  if names is null then return; end if;
  insert into public.notifications (user_id, kind, body) values (p_uid, 'achievement',
    case when array_length(names, 1) = 1 then '🏆 Achievement unlocked: ' || names[1] || '. See it in your Night Out Passport.'
         else '🏆 ' || array_length(names, 1) || ' achievements unlocked: ' || array_to_string(names[1:array_length(names,1)-1], ', ') || ' and ' || names[array_length(names,1)] || '. See them in your Night Out Passport.' end);
end $$;
revoke all on function public._award(uuid) from public, anon, authenticated;
