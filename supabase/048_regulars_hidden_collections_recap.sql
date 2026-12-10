-- 048: Regulars, hidden achievements, monthly collections and the Monday recap for visitors.
--
-- Regulars: anyone with verified visits on 3 or more different nights at a bar in a calendar month is one of that bar's
-- regulars that month (a bar can have any number). They get +10 points the first time each month, a 👑 Regular mark on
-- their named reviews of that bar, and can choose to have their display name listed on the bar's page (off by default).
--
-- Hidden achievements: shown as ??? until unlocked. Trailblazer (the first verified visit ever at a bar), Grand Tour
-- (all 5 districts in one Friday-to-Sunday weekend), Mission Master (4 weekly missions fully done) and Many Hats
-- (a regular at 3 bars in the same month).
--
-- Collections: each month 10 bars are featured (2 per district, from bars with their own website). Verified visits at
-- any 5 of them that month earn that month's collectible (+25 points). It can never be earned or bought later.
--
-- Monday recap: one notification on Monday morning for visitors active in the last 2 weeks, with last week's bars,
-- nights and points, their place on this month's leaderboard, and this week's mission.

alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check
  check (reason in ('visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection','challenge'));

alter table public.profiles add column if not exists show_regular boolean not null default false;

create or replace function public._cy_month(p date) returns date
language sql immutable set search_path = '' as $$ select date_trunc('month', p)::date $$;

-- Regulars of a bar in a month: user ids with 3+ different nights there.
create or replace function public._regulars(p_venue text, p_month date) returns table(user_id uuid, nights int)
language sql stable security definer set search_path = '' as $$
  select st.user_id, count(distinct st.night)::int from public.stamps st
   where st.venue_id = p_venue and st.night >= p_month and st.night < (p_month + interval '1 month')::date
   group by st.user_id having count(distinct st.night) >= 3;
$$;

create or replace function public._regular_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mo date := public._cy_month(new.night); n int; nm text;
begin
  select count(distinct night) into n from public.stamps
   where user_id = new.user_id and venue_id = new.venue_id and night >= mo and night < (mo + interval '1 month')::date;
  if n >= 3 then
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 10, 'regular', new.venue_id || ':' || mo)
      on conflict do nothing;
    if found then
      select name into nm from public.venues where id = new.venue_id;
      insert into public.notifications (user_id, kind, body, venue_id) values (new.user_id, 'mission',
        '👑 You’re a Regular at ' || coalesce(nm, 'this bar') || ' this month: 3 nights! +10 points, and a Regular mark on your named reviews of it.', new.venue_id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists stamps_regular on public.stamps;
create trigger stamps_regular after insert on public.stamps for each row execute function public._regular_stamp();

-- Public: how many regulars a bar has this month and last month, and the display names of those who chose to be listed.
create or replace function public.bar_regulars(p_venue text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with mo as (select public._cy_month((now() at time zone 'Asia/Nicosia')::date) m),
  cur as (select r.* from mo, public._regulars(p_venue, mo.m) r),
  prev as (select r.* from mo, public._regulars(p_venue, (mo.m - interval '1 month')::date) r)
  select jsonb_build_object(
    'month', (select m from mo),
    'count', (select count(*) from cur),
    'last_month', (select count(*) from prev),
    'names', coalesce((select jsonb_agg(p.username order by c.nights desc, p.username) from cur c join public.profiles p on p.id = c.user_id
                        where p.show_regular and p.username is not null), '[]'),
    'me', exists (select 1 from cur where user_id = (select auth.uid())),
    'my_nights', (select count(distinct night) from public.stamps, mo where user_id = (select auth.uid()) and venue_id = p_venue
                   and night >= mo.m and night < (mo.m + interval '1 month')::date));
$$;

create or replace function public.set_show_regular(p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_signed_in'; end if;
  update public.profiles set show_regular = coalesce(p_on, false) where id = auth.uid();
  return coalesce(p_on, false);
end $$;

-- Review flair: every named review by someone with a display name, plus whether they were a regular at that bar
-- in the month of the visit (bar reviews only).
drop function if exists public.review_flair();
create function public.review_flair()
returns table(review_id uuid, badge text, badges text[], frame text, earned integer, reps jsonb, regular boolean, name text)
language sql stable security definer set search_path = '' as $$
  select r.id,
         case when exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = p.badge) then p.badge end,
         coalesce((select array_agg(b) from unnest(p.badges) b where exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = b)), '{}'),
         case when exists (select 1 from public.owned_items o where o.user_id = ra.user_id and o.item = 'frame:' || p.frame) then p.frame end,
         coalesce((select sum(amount) from public.points_ledger l where l.user_id = ra.user_id and l.amount > 0), 0)::int,
         public._achv_repeats(ra.user_id),
         r.kind = 'venue' and r.visit_date is not null and exists (
           select 1 from public._regulars(r.target_id, public._cy_month(r.visit_date)) g where g.user_id = ra.user_id),
         p.username
  from public.reviews r
  join public.review_authors ra on ra.review_id = r.id
  join public.profiles p on p.id = ra.user_id
  where r.shown_as = 'name' and p.username is not null;
$$;
grant execute on function public.review_flair() to anon, authenticated;

-- Collections
create table if not exists public.collections (
  month date primary key,
  venues text[] not null,
  created_at timestamptz not null default now()
);
alter table public.collections enable row level security;
drop policy if exists "collections public read" on public.collections;
create policy "collections public read" on public.collections for select to anon, authenticated using (true);

create table if not exists public.collectibles (
  user_id uuid not null references auth.users(id) on delete cascade,
  month date not null,
  earned_at timestamptz not null default now(),
  primary key (user_id, month)
);
alter table public.collectibles enable row level security;
drop policy if exists "collectibles own read" on public.collectibles;
create policy "collectibles own read" on public.collectibles for select to authenticated using (user_id = (select auth.uid()));

create or replace function public._ensure_collection(p_month date) returns text[]
language plpgsql volatile security definer set search_path = '' as $$
declare v text[];
begin
  select venues into v from public.collections where month = p_month;
  if found then return v; end if;
  select array_agg(id) into v from (
    select id, row_number() over (partition by district order by random()) rn from public.venues
     where not test_only and coalesce(website,'') <> '' and district is not null) x where rn <= 2;
  insert into public.collections (month, venues) values (p_month, coalesce(v, '{}')) on conflict (month) do nothing;
  select venues into v from public.collections where month = p_month;
  return v;
end $$;

create or replace function public.current_collection() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare mo date := public._cy_month((now() at time zone 'Asia/Nicosia')::date); v text[]; uid uuid := auth.uid();
begin
  v := public._ensure_collection(mo);
  return jsonb_build_object('month', mo, 'ends', ((mo + interval '1 month')::date - 1), 'venues', to_jsonb(v), 'needed', 5,
    'visited', case when uid is null then '[]'::jsonb else coalesce((select jsonb_agg(distinct venue_id) from public.stamps
                 where user_id = uid and venue_id = any(v) and night >= mo and night < (mo + interval '1 month')::date), '[]') end,
    'collected', case when uid is null then false else exists (select 1 from public.collectibles where user_id = uid and month = mo) end,
    'mine', case when uid is null then '[]'::jsonb else coalesce((select jsonb_agg(month order by month desc) from public.collectibles where user_id = uid), '[]') end);
end $$;

create or replace function public._collection_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mo date := public._cy_month(new.night); v text[]; n int;
begin
  v := public._ensure_collection(mo);
  if not (new.venue_id = any(v)) then return null; end if;
  select count(distinct venue_id) into n from public.stamps
   where user_id = new.user_id and venue_id = any(v) and night >= mo and night < (mo + interval '1 month')::date;
  if n >= 5 then
    insert into public.collectibles (user_id, month) values (new.user_id, mo) on conflict do nothing;
    if found then
      insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 25, 'collection', mo::text) on conflict do nothing;
      insert into public.notifications (user_id, kind, body) values (new.user_id, 'mission',
        '🎟 Collection complete! You visited 5 of this month’s featured bars and earned the ' || to_char(mo, 'FMMonth YYYY')
        || ' collectible (+25 points). It can never be earned again after this month.');
    end if;
  end if;
  return null;
end $$;
drop trigger if exists stamps_collection on public.stamps;
create trigger stamps_collection after insert on public.stamps for each row execute function public._collection_stamp();

-- ===== Part 2: hidden achievements =====
create or replace function public._achv_points(p_code text) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_code in ('first_round','bar_hopper','sundowner','night_owl','first_verdict','halloween','valentine') then 10
    when p_code in ('connoisseur','triple','weekend_4','local','regular','critic','xmas','trailblazer') then 25
    when p_code in ('marathon','countdown','weekend_8','voice','summer','mission_master','many_hats') then 50
    when p_code in ('legend','weekend_12','island','grand_tour') then 100
    else 0 end
$$;

create or replace function public._achv_progress(p_uid uuid)
returns table(code text, name text, cur integer, target integer)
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
      (select count(*) from public.review_authors ra where ra.user_id = p_uid)::int reviews,
      (select count(*) from s where not exists (select 1 from public.stamps o where o.venue_id = s.venue_id and o.created_at < s.created_at))::int trail,
      coalesce((select max(c) from (select count(distinct district) c from s where extract(dow from night) in (5,6,0)
         group by date_trunc('week', night)) x), 0)::int tour,
      (select count(*) from public.missions mi where mi.user_id = p_uid and mi.visited_at is not null and mi.reviewed_at is not null)::int missions,
      coalesce((select max(c) from (select count(*) c from (select venue_id, date_trunc('month', night) mo from s group by 1, 2
         having count(distinct night) >= 3) y group by mo) x), 0)::int hats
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
    ('voice',         'Voice of the Night',   m.reviews,    25),
    ('trailblazer',   'Trailblazer',          m.trail,      1),
    ('grand_tour',    'Grand Tour',           m.tour,       5),
    ('mission_master','Mission Master',       m.missions,   4),
    ('many_hats',     'Many Hats',            m.hats,       3)
  ) as d(code, name, val, target);
$$;

-- Mission Master depends on missions.reviewed_at, which the review-bonus trigger sets: check achievements after it.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._review_bonus()'::regprocedure);
  f := replace(f, $a$      case when r.kind = 'venue' then r.target_id end, case when r.kind = 'act' then r.target_id end);
  end if;
  return null;$a$, $a$      case when r.kind = 'venue' then r.target_id end, case when r.kind = 'act' then r.target_id end);
  end if;
  perform public._award(new.user_id);
  return null;$a$);
  execute f;
  if position('_award' in pg_get_functiondef('public._review_bonus()'::regprocedure)) = 0 then raise exception 'review bonus edit did not apply'; end if;
end $mig$;

-- ===== Part 3: Monday recap for visitors =====
create or replace function public._weekly_recaps() returns int
language plpgsql security definer set search_path = '' as $$
declare wk date := public._cy_week(); lw date := public._cy_week() - 7; u record; nbars int; nnights int; pts int; rk int;
        mv text; mname text; body text; sent int := 0; mo timestamptz;
begin
  mo := date_trunc('month', now() at time zone 'Asia/Nicosia') at time zone 'Asia/Nicosia';
  for u in
    select p.id, p.username, p.on_leaderboard from public.profiles p
     where exists (select 1 from public.stamps st where st.user_id = p.id and st.night >= lw - 7)
        or exists (select 1 from public.points_ledger l where l.user_id = p.id and l.amount > 0 and l.created_at >= now() - interval '14 days')
  loop
    if exists (select 1 from public.notifications n where n.user_id = u.id and n.kind = 'weekly_recap'
               and n.created_at >= (wk::timestamp at time zone 'Asia/Nicosia')) then continue; end if;
    select count(distinct venue_id), count(distinct night) into nbars, nnights from public.stamps
     where user_id = u.id and night >= lw and night < wk;
    select coalesce(sum(amount), 0) into pts from public.points_ledger
     where user_id = u.id and amount > 0 and created_at >= (lw::timestamp at time zone 'Asia/Nicosia') and created_at < (wk::timestamp at time zone 'Asia/Nicosia');
    rk := null;
    if u.on_leaderboard and u.username is not null then
      select r into rk from (select l.user_id, rank() over (order by sum(l.amount) desc) r from public.points_ledger l
        join public.profiles p on p.id = l.user_id where l.amount > 0 and l.created_at >= mo and p.on_leaderboard and p.username is not null
        group by l.user_id) x where x.user_id = u.id;
    end if;
    select venue_id into mv from public.missions where user_id = u.id and week = wk;
    if mv is null then
      mv := public._pick_mission(u.id);
      if mv is not null then insert into public.missions (user_id, week, venue_id) values (u.id, wk, mv) on conflict do nothing; end if;
    end if;
    select name into mname from public.venues where id = mv;
    body := case when nbars > 0
                 then 'Last week: ' || nbars || ' bar' || case when nbars = 1 then '' else 's' end || ' on ' || nnights || ' night' || case when nnights = 1 then '' else 's' end
                      || ' and ' || pts || ' points.'
                 when pts > 0 then 'Last week you earned ' || pts || ' points.'
                 else 'A quiet week last week? No problem.' end
         || case when rk is not null then ' You’re #' || rk || ' on this month’s leaderboard.' else '' end
         || case when mname is not null then ' This week’s mission: ' || mname || ' (up to +30 bonus points).' else '' end;
    insert into public.notifications (user_id, kind, body, venue_id) values (u.id, 'weekly_recap', body, mv);
    sent := sent + 1;
  end loop;
  return sent;
end $$;
revoke all on function public._weekly_recaps() from public, anon, authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._push_title(text)'::regprocedure);
  f := replace(f, $a$when 'mission' then 'Bonus points'$a$, $a$when 'mission' then 'Bonus points'
    when 'weekly_recap' then 'Your week on Cyprus Nights'
    when 'challenge' then 'Challenge complete'$a$);
  execute f;
  f := pg_get_functiondef('public._queue_push()'::regprocedure);
  f := replace(f, $a$when n.kind in ('achievement','streak','streak_frozen','mission') then './?passport'$a$,
                  $a$when n.kind in ('achievement','streak','streak_frozen','mission','weekly_recap','challenge') then './?passport'$a$);
  execute f;
  if position('weekly_recap' in pg_get_functiondef('public._queue_push()'::regprocedure)) = 0
     or position('weekly_recap' in pg_get_functiondef('public._push_title(text)'::regprocedure)) = 0 then
    raise exception 'push edits did not apply';
  end if;
end $mig$;

select cron.schedule('weekly-visitor-recap', '25 7 * * 1', 'select public._weekly_recaps()');

revoke all on function public._regulars(text, date) from public, anon, authenticated;
revoke all on function public._regular_stamp() from public, anon, authenticated;
revoke all on function public._ensure_collection(date) from public, anon, authenticated;
revoke all on function public._collection_stamp() from public, anon, authenticated;
revoke all on function public.set_show_regular(boolean) from public, anon;
grant execute on function public.set_show_regular(boolean) to authenticated;
grant execute on function public.bar_regulars(text) to anon, authenticated;
grant execute on function public.current_collection() to anon, authenticated;
