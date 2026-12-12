-- 041: Points shop (name frames, extra badge slots, streak freezes) and Bar of the Month voting.

-- ---------- Spending ----------
-- Take points for something; refuses if the balance is too low. The profile row lock keeps one spend at a time per account.
create or replace function public._spend(p_uid uuid, p_cost int, p_ref text) returns void
language plpgsql security definer set search_path = '' as $$
declare bal int;
begin
  perform 1 from public.profiles where id = p_uid for update;
  select coalesce(sum(amount), 0) into bal from public.points_ledger where user_id = p_uid;
  if bal < p_cost then raise exception 'not_enough_points'; end if;
  insert into public.points_ledger (user_id, amount, reason, ref) values (p_uid, -p_cost, 'spend', p_ref || ':' || extract(epoch from clock_timestamp()));
end $$;
revoke all on function public._spend(uuid, int, text) from public, anon, authenticated;

create table if not exists public.owned_items (
  user_id uuid not null references auth.users(id) on delete cascade,
  item text not null,
  bought_at timestamptz not null default now(),
  primary key (user_id, item)
);
alter table public.owned_items enable row level security;
drop policy if exists "owned items own read" on public.owned_items;
create policy "owned items own read" on public.owned_items for select to authenticated using (user_id = (select auth.uid()));

-- Prices. Frames are kept for good; badge slot 3 needs slot 2 first.
create or replace function public._shop_price(p_item text) returns int
language sql immutable set search_path = '' as $$
  select case p_item
    when 'frame:gold' then 25 when 'frame:sunset' then 25 when 'frame:neon' then 25 when 'frame:legend' then 60
    when 'slot:2' then 30 when 'slot:3' then 50
    when 'freeze' then 15 else null end
$$;

alter table public.profiles add column if not exists frame text;
alter table public.profiles add column if not exists badges text[] not null default '{}';

create table if not exists public.streak_freezes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  bought_at timestamptz not null default now(),
  used_week date            -- the weekend (week starting Monday) it saved; null = ready to use
);
create index if not exists streak_freezes_user on public.streak_freezes (user_id);
alter table public.streak_freezes enable row level security;
drop policy if exists "freezes own read" on public.streak_freezes;
create policy "freezes own read" on public.streak_freezes for select to authenticated using (user_id = (select auth.uid()));

create or replace function public.buy_item(p_item text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); price int := public._shop_price(p_item);
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if price is null then raise exception 'unknown_item'; end if;
  if p_item = 'freeze' then
    if (select count(*) from public.streak_freezes where user_id = uid and used_week is null) >= 2 then raise exception 'freeze_limit'; end if;
    perform public._spend(uid, price, 'freeze');
    insert into public.streak_freezes (user_id) values (uid);
    return 'ok';
  end if;
  if exists (select 1 from public.owned_items where user_id = uid and item = p_item) then raise exception 'already_owned'; end if;
  if p_item = 'slot:3' and not exists (select 1 from public.owned_items where user_id = uid and item = 'slot:2') then raise exception 'needs_slot_2'; end if;
  perform public._spend(uid, price, p_item);
  insert into public.owned_items (user_id, item) values (uid, p_item);
  if p_item like 'frame:%' then update public.profiles set frame = substr(p_item, 7) where id = uid; end if;
  return 'ok';
end $$;
revoke all on function public.buy_item(text) from public, anon;
grant execute on function public.buy_item(text) to authenticated;

-- Frames and extra badges can only be set to things the account owns / has unlocked
create or replace function public._check_flair() returns trigger
language plpgsql security definer set search_path = '' as $$
declare b text; slots int;
begin
  if new.frame is not null and new.frame is distinct from old.frame
     and not exists (select 1 from public.owned_items where user_id = new.id and item = 'frame:' || new.frame) then
    raise exception 'frame_not_owned';
  end if;
  if new.badges is distinct from old.badges then
    slots := (select count(*) from public.owned_items where user_id = new.id and item in ('slot:2','slot:3'));
    if coalesce(array_length(new.badges, 1), 0) > slots then raise exception 'not_enough_slots'; end if;
    foreach b in array new.badges loop
      if not exists (select 1 from public.achievements where user_id = new.id and code = b) then raise exception 'badge_not_unlocked'; end if;
    end loop;
  end if;
  return new;
end $$;
revoke all on function public._check_flair() from public, anon, authenticated;
drop trigger if exists profiles_flair on public.profiles;
create trigger profiles_flair before update of frame, badges on public.profiles for each row execute function public._check_flair();

-- ---------- Streaks with freezes ----------
-- Weekends in a row counting back from week p_w (inclusive). A weekend saved by a freeze keeps the run going but doesn't add to it.
create or replace function public._streak_from(p_uid uuid, p_w date) returns int
language plpgsql stable security definer set search_path = '' as $$
declare n int := 0; w date := p_w;
begin
  loop
    if exists (select 1 from public.stamps where user_id = p_uid and date_trunc('week', night)::date = w and extract(dow from night) in (5,6,0)) then n := n + 1;
    elsif exists (select 1 from public.streak_freezes where user_id = p_uid and used_week = w) then null;
    else exit; end if;
    w := w - 7;
  end loop;
  return n;
end $$;
revoke all on function public._streak_from(uuid, date) from public, anon, authenticated;

create or replace function public._weekend_streak(p_uid uuid, out cur int, out done_this_week boolean)
language plpgsql stable security definer set search_path = '' as $$
declare wk date := date_trunc('week', ((now() at time zone 'Asia/Nicosia') - interval '6 hours'))::date;
begin
  done_this_week := exists (select 1 from public.stamps where user_id = p_uid and date_trunc('week', night)::date = wk and extract(dow from night) in (5,6,0));
  cur := (case when done_this_week then 1 else 0 end) + public._streak_from(p_uid, wk - 7);
end $$;
revoke all on function public._weekend_streak(uuid) from public, anon, authenticated;

-- Monday morning (6am Cyprus, when the weekend's last night ends): a missed weekend uses a ready freeze if there was a streak to save
create or replace function public._use_streak_freezes() returns int
language plpgsql security definer set search_path = '' as $$
declare wk date := date_trunc('week', ((now() at time zone 'Asia/Nicosia') - interval '6 hours'))::date; last_wk date := wk - 7;
        r record; kept int; n int := 0;
begin
  if extract(dow from (now() at time zone 'Asia/Nicosia')) <> 1 or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 6 then return 0; end if;
  for r in select distinct user_id from public.streak_freezes where used_week is null loop
    continue when exists (select 1 from public.stamps where user_id = r.user_id and date_trunc('week', night)::date = last_wk and extract(dow from night) in (5,6,0));
    continue when exists (select 1 from public.streak_freezes where user_id = r.user_id and used_week = last_wk);
    kept := public._streak_from(r.user_id, last_wk - 7);
    continue when kept < 1;
    update public.streak_freezes set used_week = last_wk
      where id = (select id from public.streak_freezes where user_id = r.user_id and used_week is null order by bought_at limit 1);
    insert into public.notifications (user_id, kind, body) values (r.user_id, 'streak_frozen',
      '🧊 You missed last weekend, so a streak freeze saved your ' || kept || '-weekend streak. Go out this weekend to keep it going.');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._use_streak_freezes() from public, anon, authenticated;
select cron.unschedule('streak-freezes') where exists (select 1 from cron.job where jobname = 'streak-freezes');
select cron.schedule('streak-freezes', '10 * * * 1', 'select public._use_streak_freezes()');

-- Achievements: weekend runs bridge weekends saved by a freeze (without counting them)
create or replace function public._achv_progress(p_uid uuid)
returns table (code text, name text, cur int, target int)
language sql stable security definer set search_path = '' as $$
  with s as (select st.*, v.district from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  realw as (select distinct date_trunc('week', night)::date w from s where extract(dow from night) in (5,6,0)),
  allw as (select w, true r from realw union select used_week, false from public.streak_freezes f
           where f.user_id = p_uid and f.used_week is not null and f.used_week not in (select w from realw)),
  runs as (select count(*) filter (where r) c from (select w, r, w - (row_number() over (order by w))::int * 7 g from allw) x group by g),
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

-- ---------- Bar of the Month ----------
-- 3 points a vote, up to 3 votes a month (all on one bar or spread out), only for bars you've had a verified visit at.
create table if not exists public.bom_votes (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  venue_id text not null references public.venues(id) on delete cascade,
  month date not null,
  created_at timestamptz not null default now()
);
create index if not exists bom_votes_month on public.bom_votes (month, venue_id);
create index if not exists bom_votes_user on public.bom_votes (user_id, month);
alter table public.bom_votes enable row level security;
drop policy if exists "bom votes own read" on public.bom_votes;
create policy "bom votes own read" on public.bom_votes for select to authenticated using (user_id = (select auth.uid()));

create table if not exists public.bom_winners (
  month date not null,
  venue_id text not null references public.venues(id) on delete cascade,
  votes int not null,
  primary key (month, venue_id)
);
alter table public.bom_winners enable row level security;
drop policy if exists "bom winners public read" on public.bom_winners;
create policy "bom winners public read" on public.bom_winners for select to anon, authenticated using (true);

create or replace function public._bom_month() returns date
language sql stable set search_path = '' as $$ select date_trunc('month', now() at time zone 'Asia/Nicosia')::date $$;

create or replace function public.vote_bar(p_venue text) returns int
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mo date := public._bom_month(); used int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from public.venues where id = p_venue and not test_only) then raise exception 'unknown_bar'; end if;
  if public.owns_venue(p_venue) then raise exception 'own_bar'; end if;
  if not exists (select 1 from public.stamps where user_id = uid and venue_id = p_venue) then raise exception 'not_visited'; end if;
  perform 1 from public.profiles where id = uid for update;
  used := (select count(*) from public.bom_votes where user_id = uid and month = mo);
  if used >= 3 then raise exception 'no_votes_left'; end if;
  perform public._spend(uid, 3, 'vote:' || p_venue);
  insert into public.bom_votes (user_id, venue_id, month) values (uid, p_venue, mo);
  return 3 - used - 1;
end $$;
revoke all on function public.vote_bar(text) from public, anon;
grant execute on function public.vote_bar(text) to authenticated;

-- This month's standings (vote counts per bar only, never who voted) and past winners
create or replace function public.bom_standings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'month', public._bom_month(),
    'top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n) order by n desc, venue_id) from (
              select venue_id, count(*)::int n from public.bom_votes where month = public._bom_month() group by venue_id order by n desc, venue_id limit 10) x), '[]'),
    'winners', coalesce((select jsonb_agg(jsonb_build_object('m', month, 'v', venue_id, 'n', votes) order by month desc, venue_id)
              from public.bom_winners), '[]'))
$$;
revoke all on function public.bom_standings() from public;
grant execute on function public.bom_standings() to anon, authenticated;

-- 1st of the month, 9am Cyprus: last month's winner (joint winners on a tie); the owner (if claimed) and the voters hear about it
create or replace function public._crown_bar_of_month() returns int
language plpgsql security definer set search_path = '' as $$
declare lm date := (public._bom_month() - interval '1 month')::date; best int; r record; nm text;
begin
  if extract(day from (now() at time zone 'Asia/Nicosia')) <> 1 or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9 then return 0; end if;
  if exists (select 1 from public.bom_winners where month = lm) then return 0; end if;
  select max(n) into best from (select count(*) n from public.bom_votes where month = lm group by venue_id) x;
  if best is null then return 0; end if;
  insert into public.bom_winners (month, venue_id, votes)
    select lm, venue_id, count(*) from public.bom_votes where month = lm group by venue_id having count(*) = best;
  for r in select w.venue_id, v.name, v.claimed_by from public.bom_winners w join public.venues v on v.id = w.venue_id where w.month = lm loop
    if r.claimed_by is not null then
      insert into public.notifications (user_id, kind, venue_id, body) values (r.claimed_by, 'bar_of_month', r.venue_id,
        '🏆 ' || r.name || ' is Cyprus Nights Bar of the Month for ' || to_char(lm, 'FMMonth YYYY') || ', voted by people who go there. It now shows on your page.');
    end if;
  end loop;
  select string_agg(v.name, ' and ' order by v.name) into nm from public.bom_winners w join public.venues v on v.id = w.venue_id where w.month = lm;
  insert into public.notifications (user_id, kind, venue_id, body)
    select distinct on (b.user_id) b.user_id, 'bar_of_month', (select venue_id from public.bom_winners where month = lm order by venue_id limit 1),
           '🏆 The votes are in: ' || nm || ' is Bar of the Month for ' || to_char(lm, 'FMMonth YYYY') || '. Thanks for voting! You have 3 new votes for this month.'
    from public.bom_votes b where b.month = lm
      and not exists (select 1 from public.venues v where v.claimed_by = b.user_id and v.id in (select venue_id from public.bom_winners where month = lm));
  return best;
end $$;
revoke all on function public._crown_bar_of_month() from public, anon, authenticated;
select cron.unschedule('bar-of-month') where exists (select 1 from cron.job where jobname = 'bar-of-month');
select cron.schedule('bar-of-month', '20 * 1 * *', 'select public._crown_bar_of_month()');

-- ---------- What's shown publicly next to display names ----------
create or replace function public.review_flair() returns table (review_id uuid, badge text, badges text[], frame text, earned int)
language sql stable security definer set search_path = '' as $$
  select r.id,
         case when exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = p.badge) then p.badge end,
         coalesce((select array_agg(b) from unnest(p.badges) b where exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = b)), '{}'),
         case when exists (select 1 from public.owned_items o where o.user_id = ra.user_id and o.item = 'frame:' || p.frame) then p.frame end,
         coalesce((select sum(amount) from public.points_ledger l where l.user_id = ra.user_id and l.amount > 0), 0)::int
  from public.reviews r
  join public.review_authors ra on ra.review_id = r.id
  join public.profiles p on p.id = ra.user_id
  where r.shown_as = 'name' and p.username is not null and (p.badge is not null or p.frame is not null or cardinality(p.badges) > 0);
$$;
revoke all on function public.review_flair() from public;
grant execute on function public.review_flair() to anon, authenticated;

create or replace function public.leaderboard(p_period text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); since timestamptz;
begin
  since := case when p_period = 'month' then (date_trunc('month', now() at time zone 'Asia/Nicosia') at time zone 'Asia/Nicosia') else '-infinity'::timestamptz end;
  return (with pts as (
      select l.user_id, sum(l.amount)::int points from public.points_ledger l
      where l.amount > 0 and l.created_at >= since group by l.user_id),
    ranked as (
      select pts.user_id, p.username, pts.points, p.badge, p.badges, p.frame,
             (select coalesce(sum(amount),0) from public.points_ledger x where x.user_id = pts.user_id and x.amount > 0)::int earned,
             rank() over (order by pts.points desc) rk
      from pts join public.profiles p on p.id = pts.user_id
      where p.username is not null and p.on_leaderboard)
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rk, 'name', username, 'points', points, 'earned', earned,
                         'badge', case when exists (select 1 from public.achievements a where a.user_id = r.user_id and a.code = r.badge) then r.badge end,
                         'badges', coalesce((select jsonb_agg(b) from unnest(r.badges) b where exists (select 1 from public.achievements a where a.user_id = r.user_id and a.code = b)), '[]'),
                         'frame', case when exists (select 1 from public.owned_items o where o.user_id = r.user_id and o.item = 'frame:' || r.frame) then r.frame end,
                         'me', r.user_id = uid) order by rk, username)
                        from (select * from ranked order by rk, username limit 25) r), '[]'),
      'me', (select jsonb_build_object('rank', rk, 'points', points) from ranked where user_id = uid),
      'total', (select count(*) from ranked)));
end $$;
revoke all on function public.leaderboard(text) from public;
grant execute on function public.leaderboard(text) to anon, authenticated;

-- ---------- Push titles and links ----------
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
    when 'streak_frozen' then 'Streak saved'
    when 'bar_of_month' then 'Bar of the Month'
    else 'Cyprus Nights' end
$function$;

create or replace function public._queue_push()
 returns trigger language plpgsql security definer set search_path to '' as $function$
begin
  insert into public.push_queue (user_id, title, body, url, tag)
  select n.user_id, public._push_title(n.kind), left(n.body, 300),
         case when n.kind in ('new_show','show_reminder','show_update') and n.event_id is not null then './?show=' || n.event_id
              when n.kind in ('going_cancelled','new_deal','deal_ended','bar_of_month') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('plan_joined','plan_updated') and n.plan_id is not null then './?myplan=' || n.plan_id
              when n.kind = 'new_report' then './?admin=reports'
              when n.kind in ('review_reply','weekly_summary') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('review_reply','weekly_summary') and n.act_id is not null then './?act=' || n.act_id
              when n.kind in ('achievement','streak','streak_frozen') then './?passport'
              else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $function$;

-- ---------- The passport returns shop items, freezes and votes too ----------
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
    'badges', (select to_jsonb(badges) from public.profiles where id = uid),
    'frame', (select frame from public.profiles where id = uid),
    'owned', coalesce((select jsonb_agg(item) from public.owned_items where user_id = uid), '[]'),
    'freezes', (select count(*) from public.streak_freezes where user_id = uid and used_week is null),
    'votes_left', 3 - (select count(*) from public.bom_votes where user_id = uid and month = public._bom_month()),
    'my_votes', coalesce((select jsonb_object_agg(venue_id, n) from (select venue_id, count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() group by venue_id) x), '{}'),
    'streak', st.cur, 'streak_done', st.done_this_week);
end $$;
