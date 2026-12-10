-- 042: Points, levels and achievements for bars and acts.
-- Customers' activity earns the business points: check-ins, verified visits ("Still here?"), reviews,
-- people going to shows, verified visits on a show night (acts), and new followers.
-- A business never earns from its own owner's actions (except on test profiles, which use test mode).
-- The ledger is kept separately from visits/going, because visits are deleted after 7 days.

create table if not exists public.biz_points (
  id bigserial primary key,
  kind text not null check (kind in ('venue','act')),
  target text not null,
  amount int not null,
  reason text not null check (reason in ('checkin','visit','review','going','attend','follow','achievement')),
  ref text not null,
  night date,
  event_id uuid,
  created_at timestamptz not null default now(),
  unique (kind, target, reason, ref)
);
create index if not exists biz_points_target on public.biz_points (kind, target, reason);
alter table public.biz_points enable row level security;
revoke all on public.biz_points from anon, authenticated;

create table if not exists public.biz_achievements (
  kind text not null check (kind in ('venue','act')),
  target text not null,
  code text not null,
  unlocked_at timestamptz not null default now(),
  primary key (kind, target, code)
);
alter table public.biz_achievements enable row level security;
revoke all on public.biz_achievements from anon, authenticated;

-- The achievement list: kind, code, name, tier, goal. The app has the same list with icons and descriptions.
create or replace function public._biz_achv_list() returns table (kind text, code text, name text, tier text, goal int)
language sql immutable set search_path = '' as $$
  values
  ('venue','v_busy10','Busy Night','bronze',10), ('venue','v_busy25','Packed House','silver',25), ('venue','v_busy50','Rammed','gold',50),
  ('venue','v_ci100','Hundred Club','bronze',100), ('venue','v_ci250','Crowd Favourite','silver',250), ('venue','v_ci1000','Thousand Nights','gold',1000), ('venue','v_ci2500','Cyprus Classic','legend',2500),
  ('venue','v_rev10','Talked About','bronze',10), ('venue','v_rev50','Word of Mouth','silver',50),
  ('venue','v_fol25','Fan Club','bronze',25), ('venue','v_fol100','Big Following','silver',100),
  ('venue','v_bom','Bar of the Month','gold',1), ('venue','v_bom3','Hall of Fame','legend',3),
  ('act','a_show10','Full Room','bronze',10), ('act','a_show25','Packed Out','silver',25), ('act','a_show50','Headliner','gold',50),
  ('act','a_week25','Busy Week','bronze',25), ('act','a_week75','Week to Remember','silver',75),
  ('act','a_month100','Month of Gigs','silver',100), ('act','a_month250','On Tour','gold',250),
  ('act','a_att50','Crowd Pleaser','silver',50), ('act','a_att500','Island Famous','legend',500),
  ('act','a_rev10','Talked About','bronze',10), ('act','a_rev50','Word of Mouth','silver',50),
  ('act','a_fol25','Fan Club','bronze',25), ('act','a_fol100','Big Following','silver',100)
$$;

create or replace function public._biz_tier_pts(p_tier text) returns int language sql immutable set search_path = '' as $$
  select case p_tier when 'bronze' then 10 when 'silver' then 25 when 'gold' then 50 when 'legend' then 100 else 0 end $$;

-- Levels: 1 Newcomer, 2 On the Map (50), 3 Local Favourite (150), 4 Hotspot (400), 5 Institution (1000), 6 Legend of the Night (2500)
create or replace function public._biz_level(p int) returns int language sql immutable set search_path = '' as $$
  select case when p >= 2500 then 6 when p >= 1000 then 5 when p >= 400 then 4 when p >= 150 then 3 when p >= 50 then 2 else 1 end $$;
create or replace function public._biz_level_name(l int) returns text language sql immutable set search_path = '' as $$
  select (array['Newcomer','On the Map','Local Favourite','Hotspot','Institution','Legend of the Night'])[l] $$;

create or replace function public._biz_total(p_kind text, p_target text) returns int language sql stable set search_path = '' as $$
  select coalesce(sum(amount), 0)::int from public.biz_points where kind = p_kind and target = p_target $$;

create or replace function public._biz_progress(p_kind text, p_target text) returns table (code text, cur int, goal int)
language plpgsql stable security definer set search_path = '' as $$
declare busy int; ci int; rev int; fol int; bom int; show1 int; wk int; mo int; att int;
begin
  select coalesce(max(n),0) into busy from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' group by night) x;
  select count(*) into ci from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin';
  select count(*) into rev from public.biz_points where kind = p_kind and target = p_target and reason = 'review';
  select count(*) into fol from public.biz_points where kind = p_kind and target = p_target and reason = 'follow';
  select count(*) into bom from public.bom_winners where p_kind = 'venue' and venue_id = p_target;
  select coalesce(max(n),0) into show1 from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by event_id) x;
  select coalesce(max(n),0) into wk from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by date_trunc('week', night)) x;
  select coalesce(max(n),0) into mo from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by date_trunc('month', night)) x;
  select count(*) into att from public.biz_points where kind = p_kind and target = p_target and reason = 'attend';
  return query select l.code, (case
      when l.code like 'v_busy%' then busy when l.code like 'v_ci%' then ci
      when l.code like '%_rev%' then rev when l.code like '%_fol%' then fol when l.code like 'v_bom%' then bom
      when l.code like 'a_show%' then show1 when l.code like 'a_week%' then wk when l.code like 'a_month%' then mo
      when l.code like 'a_att%' then att else 0 end)::int, l.goal
    from public._biz_achv_list() l where l.kind = p_kind;
end $$;

-- Unlocks new achievements and tells the owner about them, and about a new level
create or replace function public._biz_award(p_kind text, p_target text, p_level_before int) returns void
language plpgsql security definer set search_path = '' as $$
declare names text[]; owner uuid; bname text; lvl int; body text;
begin
  with ins as (
    insert into public.biz_achievements (kind, target, code)
    select p_kind, p_target, p.code from public._biz_progress(p_kind, p_target) p where p.cur >= p.goal
    on conflict do nothing returning code)
  select array_agg(l.name order by l.goal) into names from ins join public._biz_achv_list() l on l.kind = p_kind and l.code = ins.code;
  if names is not null then
    insert into public.biz_points (kind, target, amount, reason, ref)
    select p_kind, p_target, public._biz_tier_pts(l.tier), 'achievement', l.code
    from public._biz_achv_list() l join public.biz_achievements a on a.kind = l.kind and a.code = l.code
    where l.kind = p_kind and a.target = p_target on conflict do nothing;
  end if;
  lvl := public._biz_level(public._biz_total(p_kind, p_target));
  if (names is null and lvl <= p_level_before) or current_setting('cn.biz_quiet', true) = 'on' then return; end if;
  if p_kind = 'venue' then select claimed_by, name into owner, bname from public.venues where id = p_target;
  else select claimed_by, name into owner, bname from public.acts where id = p_target; end if;
  if owner is null then return; end if;
  body := '🏅 ' || bname || ': ' ||
    concat_ws(' ',
      case when names is not null then (case when array_length(names,1) = 1 then 'achievement unlocked: ' || names[1] || '.' else array_length(names,1) || ' achievements unlocked: ' || array_to_string(names, ', ') || '.' end) end,
      case when lvl > p_level_before then 'Your profile reached Level ' || lvl || ': ' || public._biz_level_name(lvl) || '.' end)
    || ' See them in your dashboard.';
  insert into public.notifications (user_id, kind, venue_id, act_id, body)
  values (owner, 'biz_achievement', case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end, body);
end $$;

-- Gives a business points for something a customer did (once per thing; never for the owner's own actions)
create or replace function public._biz_give(p_kind text, p_target text, p_amount int, p_reason text, p_ref text, p_night date, p_event uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare before int;
begin
  if p_target is null then return; end if;
  if p_kind = 'venue' then
    if not exists (select 1 from public.venues where id = p_target and (claimed_by is distinct from p_user or test_only)) then return; end if;
  else
    if not exists (select 1 from public.acts where id = p_target and (claimed_by is distinct from p_user or test_only)) then return; end if;
  end if;
  before := public._biz_level(public._biz_total(p_kind, p_target));
  insert into public.biz_points (kind, target, amount, reason, ref, night, event_id)
  values (p_kind, p_target, p_amount, p_reason, p_ref, p_night, p_event) on conflict do nothing;
  if found then perform public._biz_award(p_kind, p_target, before); end if;
end $$;

-- ---------- Triggers ----------
create or replace function public._biz_on_visit() returns trigger language plpgsql security definer set search_path = '' as $$
declare n date := ((new.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date; e record; a text;
begin
  if tg_op = 'INSERT' then
    perform public._biz_give('venue', new.venue_id, 1, 'checkin', new.user_id || ':' || n, n, null, new.user_id);
  elsif old.confirmed_at is null and new.confirmed_at is not null then
    perform public._biz_give('venue', new.venue_id, 1, 'checkin', new.user_id || ':' || n, n, null, new.user_id); -- in case the check-in came first under older code
    perform public._biz_give('venue', new.venue_id, 2, 'visit', new.user_id || ':' || n, n, null, new.user_id);
    for e in select id, act_ids from public.events where venue_id = new.venue_id and event_date = n and cancelled_at is null loop
      foreach a in array coalesce(e.act_ids, '{}') loop
        perform public._biz_give('act', a, 2, 'attend', new.user_id || ':' || e.id, n, e.id, new.user_id);
      end loop;
    end loop;
  end if;
  return null;
end $$;
drop trigger if exists biz_on_visit on public.visits;
create trigger biz_on_visit after insert or update of confirmed_at on public.visits for each row execute function public._biz_on_visit();

create or replace function public._biz_on_review() returns trigger language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  select kind, target_id, visit_date into r from public.reviews where id = new.review_id;
  if found and r.kind in ('venue','act') then perform public._biz_give(r.kind, r.target_id, 5, 'review', new.review_id::text, r.visit_date, null, new.user_id); end if;
  return null;
end $$;
drop trigger if exists biz_on_review on public.review_authors;
create trigger biz_on_review after insert on public.review_authors for each row execute function public._biz_on_review();

create or replace function public._biz_on_follow() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.kind in ('venue','act') then perform public._biz_give(new.kind, new.target_id, 1, 'follow', new.user_id::text, null, null, new.user_id); end if;
  return null;
end $$;
drop trigger if exists biz_on_follow on public.follows;
create trigger biz_on_follow after insert on public.follows for each row execute function public._biz_on_follow();

create or replace function public._biz_on_going() returns trigger language plpgsql security definer set search_path = '' as $$
declare e record; a text;
begin
  select id, venue_id, act_ids, event_date into e from public.events where id = new.event_id;
  if not found then return null; end if;
  perform public._biz_give('venue', e.venue_id, 1, 'going', new.user_id || ':' || e.id, e.event_date, e.id, new.user_id);
  foreach a in array coalesce(e.act_ids, '{}') loop
    perform public._biz_give('act', a, 1, 'going', new.user_id || ':' || e.id, e.event_date, e.id, new.user_id);
  end loop;
  return null;
end $$;
drop trigger if exists biz_on_going on public.going;
create trigger biz_on_going after insert on public.going for each row execute function public._biz_on_going();

create or replace function public._biz_on_bom() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public._biz_award('venue', new.venue_id, public._biz_level(public._biz_total('venue', new.venue_id)));
  return null;
end $$;
drop trigger if exists biz_on_bom on public.bom_winners;
create trigger biz_on_bom after insert on public.bom_winners for each row execute function public._biz_on_bom();

revoke all on function public._biz_give(text,text,int,text,text,date,uuid,uuid) from public, anon, authenticated;
revoke all on function public._biz_award(text,text,int) from public, anon, authenticated;
revoke all on function public._biz_progress(text,text) from public, anon, authenticated;
revoke all on function public._biz_total(text,text) from public, anon, authenticated;

-- ---------- What the app reads ----------
-- Public: points, level and unlocked achievements. The owner (or an admin) also gets progress and a breakdown.
create or replace function public.biz_profile(p_kind text, p_target text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mine boolean; pts int;
begin
  if p_kind not in ('venue','act') then return null; end if;
  mine := uid is not null and (public.is_admin() or (p_kind = 'venue' and exists (select 1 from public.venues where id = p_target and claimed_by = uid))
                                                 or (p_kind = 'act' and exists (select 1 from public.acts where id = p_target and claimed_by = uid)));
  pts := public._biz_total(p_kind, p_target);
  return jsonb_build_object('points', pts, 'level', public._biz_level(pts),
    'unlocked', coalesce((select jsonb_object_agg(code, unlocked_at) from public.biz_achievements where kind = p_kind and target = p_target), '{}'))
    || case when mine then jsonb_build_object(
      'progress', coalesce((select jsonb_object_agg(code, jsonb_build_array(cur, goal)) from public._biz_progress(p_kind, p_target)), '{}'),
      'by', coalesce((select jsonb_object_agg(reason, jsonb_build_array(n, s)) from (select reason, count(*) n, sum(amount) s from public.biz_points where kind = p_kind and target = p_target group by reason) x), '{}'),
      'week', (select coalesce(sum(amount),0) from public.biz_points where kind = p_kind and target = p_target and created_at > now() - interval '7 days'))
    else '{}'::jsonb end;
end $$;
revoke all on function public.biz_profile(text,text) from public;
grant execute on function public.biz_profile(text,text) to anon, authenticated;

-- Levels for every business with points, for the lists (public)
create or replace function public.biz_levels() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind || ':' || target, pts), '{}') from (select kind, target, sum(amount)::int pts from public.biz_points group by kind, target) x $$;
revoke all on function public.biz_levels() from public;
grant execute on function public.biz_levels() to anon, authenticated;

-- ---------- Push notifications for the new kind ----------
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public._push_title(text)'::regprocedure);
  d := replace(d, $q$when 'bar_of_month' then 'Bar of the Month'$q$, $q$when 'bar_of_month' then 'Bar of the Month'
    when 'biz_achievement' then 'Business achievement'$q$);
  execute d;
  d := pg_get_functiondef('public._queue_push()'::regprocedure);
  d := replace(d, $q$when n.kind in ('review_reply','weekly_summary') and n.venue_id is not null$q$, $q$when n.kind in ('review_reply','weekly_summary','biz_achievement') and n.venue_id is not null$q$);
  d := replace(d, $q$when n.kind in ('review_reply','weekly_summary') and n.act_id is not null$q$, $q$when n.kind in ('review_reply','weekly_summary','biz_achievement') and n.act_id is not null$q$);
  execute d;
  if position('biz_achievement' in pg_get_functiondef('public._push_title(text)'::regprocedure)) = 0
     or position('biz_achievement' in pg_get_functiondef('public._queue_push()'::regprocedure)) = 0 then raise exception 'push edits did not apply'; end if;
end $mig$;

-- ---------- Backfill from what already happened (quietly: no notifications for the past) ----------
do $bf$
declare r record; a text;
begin
  perform set_config('cn.biz_quiet', 'on', true);
  for r in select ra.review_id, ra.user_id, rv.kind, rv.target_id, rv.visit_date from public.review_authors ra join public.reviews rv on rv.id = ra.review_id loop
    perform public._biz_give(r.kind, r.target_id, 5, 'review', r.review_id::text, r.visit_date, null, r.user_id);
  end loop;
  for r in select * from public.follows where kind in ('venue','act') loop
    perform public._biz_give(r.kind, r.target_id, 1, 'follow', r.user_id::text, null, null, r.user_id);
  end loop;
  for r in select g.user_id, e.id, e.venue_id, e.act_ids, e.event_date from public.going g join public.events e on e.id = g.event_id loop
    perform public._biz_give('venue', r.venue_id, 1, 'going', r.user_id || ':' || r.id, r.event_date, r.id, r.user_id);
    foreach a in array coalesce(r.act_ids, '{}') loop
      perform public._biz_give('act', a, 1, 'going', r.user_id || ':' || r.id, r.event_date, r.id, r.user_id);
    end loop;
  end loop;
  for r in select * from public.stamps loop
    perform public._biz_give('venue', r.venue_id, 1, 'checkin', r.user_id || ':' || r.night, r.night, null, r.user_id);
    perform public._biz_give('venue', r.venue_id, 2, 'visit', r.user_id || ':' || r.night, r.night, null, r.user_id);
  end loop;
  perform set_config('cn.biz_quiet', 'off', true);
end $bf$;
