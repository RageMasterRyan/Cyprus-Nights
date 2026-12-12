-- 038: Review badges, weekend streak reminders and seasonal achievements.

-- 1. Seasonal achievements (and the rest, unchanged)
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
      coalesce((select max(c) from (select count(distinct venue_id) c from s
         where extract(month from night) = 12 and extract(day from night) between 20 and 26 group by extract(year from night)) x), 0)::int xmas,
      coalesce((select max(c) from (select count(distinct venue_id) c from s
         where extract(month from night) between 6 and 8 group by extract(year from night)) x), 0)::int summer,
      (select count(*) from s where extract(month from night) = 10 and extract(day from night) = 31)::int halloween,
      (select count(*) from s where extract(month from night) = 2 and extract(day from night) = 14)::int valentine,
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
    ('xmas',          'Christmas Crawl',      m.xmas,       3),
    ('summer',        'Summer Season',        m.summer,     10),
    ('halloween',     'Halloween Haunt',      m.halloween,  1),
    ('valentine',     'Valentine’s Night',    m.valentine,  1),
    ('first_verdict', 'First Verdict',        m.reviews,    1),
    ('critic',        'Trusted Critic',       m.reviews,    10),
    ('voice',         'Voice of the Night',   m.reviews,    25)
  ) as d(code, name, val, target);
$$;
revoke all on function public._achv_progress(uuid) from public, anon, authenticated;

create or replace function public._achv_points(p_code text) returns int
language sql immutable set search_path = '' as $$
  select case
    when p_code in ('first_round','bar_hopper','sundowner','night_owl','first_verdict','halloween','valentine') then 10
    when p_code in ('connoisseur','triple','weekend_4','local','regular','critic','xmas') then 25
    when p_code in ('marathon','countdown','weekend_8','voice','summer') then 50
    when p_code in ('legend','weekend_12','island') then 100
    else 0 end
$$;

-- 2. Weekend streaks: weekends in a row (Fri–Sun nights) up to now, and whether this weekend is already done
create or replace function public._weekend_streak(p_uid uuid, out cur int, out done_this_week boolean)
language plpgsql stable security definer set search_path = '' as $$
declare wk date := date_trunc('week', ((now() at time zone 'Asia/Nicosia') - interval '6 hours'))::date; w date;
begin
  done_this_week := exists (select 1 from public.stamps where user_id = p_uid and date_trunc('week', night)::date = wk and extract(dow from night) in (5,6,0));
  cur := case when done_this_week then 1 else 0 end;
  w := wk - 7;
  while exists (select 1 from public.stamps where user_id = p_uid and date_trunc('week', night)::date = w and extract(dow from night) in (5,6,0)) loop
    cur := cur + 1; w := w - 7;
  end loop;
end $$;
revoke all on function public._weekend_streak(uuid) from public, anon, authenticated;

-- Friday at 6pm Cyprus time: a nudge to anyone on a streak of 2+ weekends who hasn't been out yet this weekend
create or replace function public._streak_reminders() returns int
language plpgsql security definer set search_path = '' as $$
declare r record; st record; nxt text; n int := 0;
begin
  if extract(hour from (now() at time zone 'Asia/Nicosia')) <> 18 or extract(dow from (now() at time zone 'Asia/Nicosia')) <> 5 then return 0; end if;
  for r in select distinct user_id from public.stamps where night >= current_date - 21 loop
    select * into st from public._weekend_streak(r.user_id);
    continue when st.cur < 2 or st.done_this_week;
    continue when exists (select 1 from public.notifications where user_id = r.user_id and kind = 'streak' and created_at > now() - interval '5 days');
    select a.name into nxt from (values (4,'weekend_4','Weekend Warrior'), (8,'weekend_8','Never Miss a Weekend'), (12,'weekend_12','Season Ticket')) a(t, code, name)
      where a.t = st.cur + 1 and not exists (select 1 from public.achievements x where x.user_id = r.user_id and x.code = a.code);
    insert into public.notifications (user_id, kind, body) values (r.user_id, 'streak',
      '🔥 You’ve been out ' || st.cur || ' weekends in a row. Go out this weekend to keep your streak going'
      || case when nxt is not null then ': one more unlocks ' || nxt || '.' else ' and make it ' || (st.cur + 1) || '.' end);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._streak_reminders() from public, anon, authenticated;
select cron.unschedule('streak-reminders') where exists (select 1 from cron.job where jobname = 'streak-reminders');
select cron.schedule('streak-reminders', '2 * * * 5', 'select public._streak_reminders()');

-- 3. A badge people choose to show next to their name on reviews (must be an achievement they've unlocked)
alter table public.profiles add column if not exists badge text;
create or replace function public._check_badge() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.badge is not null and new.badge is distinct from old.badge
     and not exists (select 1 from public.achievements where user_id = new.id and code = new.badge) then
    raise exception 'badge_not_unlocked';
  end if;
  return new;
end $$;
revoke all on function public._check_badge() from public, anon, authenticated;
drop trigger if exists profiles_badge on public.profiles;
create trigger profiles_badge before update of badge on public.profiles for each row execute function public._check_badge();

-- Badges for reviews shown with a name (never for anonymous ones), with the author's points earned for their level
create or replace function public.review_badges() returns table (review_id uuid, badge text, earned int)
language sql stable security definer set search_path = '' as $$
  select r.id, p.badge, coalesce((select sum(amount) from public.points_ledger l where l.user_id = ra.user_id and l.amount > 0), 0)::int
  from public.reviews r
  join public.review_authors ra on ra.review_id = r.id
  join public.profiles p on p.id = ra.user_id
  where r.shown_as = 'name' and p.badge is not null
    and exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = p.badge);
$$;
revoke all on function public.review_badges() from public;
grant execute on function public.review_badges() to anon, authenticated;

-- Push title and link for streak reminders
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
    when 'streak' then 'Keep your streak going'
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
              when n.kind in ('achievement','streak') then './?passport'
              else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $function$;

-- The passport also returns the chosen badge and the current weekend streak
create or replace function public.my_passport() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); st record;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into st from public._weekend_streak(uid);
  return jsonb_build_object(
    'progress', coalesce((select jsonb_object_agg(code, jsonb_build_array(cur, target)) from public._achv_progress(uid)), '{}'),
    'unlocked', coalesce((select jsonb_object_agg(code, unlocked_at) from public.achievements where user_id = uid), '{}'),
    'stamps', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', night, 'h', hour) order by night desc, hour desc)
                        from public.stamps where user_id = uid), '[]'),
    'points', coalesce((select sum(amount) from public.points_ledger where user_id = uid), 0),
    'earned', coalesce((select sum(amount) from public.points_ledger where user_id = uid and amount > 0), 0),
    'history', coalesce((select jsonb_agg(jsonb_build_object('a', amount, 'r', reason, 'f', ref, 't', created_at) order by created_at desc, id desc)
                         from (select * from public.points_ledger where user_id = uid order by created_at desc, id desc limit 30) x), '[]'),
    'badge', (select badge from public.profiles where id = uid),
    'streak', st.cur, 'streak_done', st.done_this_week);
end $$;
