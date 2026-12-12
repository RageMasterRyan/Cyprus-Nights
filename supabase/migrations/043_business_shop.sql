-- 043: A points shop for bars and acts. Prices are much higher than the visitor shop, because a bar
-- earns from every check-in. Spending never lowers a level: levels follow points earned.
-- Items: extra featured-award slots (shown on the profile and in the Bars/Acts lists) and
-- achievement banners (a ribbon on the profile and list card), each banner needing its achievement first.

alter table public.biz_points drop constraint if exists biz_points_reason_check;
alter table public.biz_points add constraint biz_points_reason_check check (reason in ('checkin','visit','review','going','attend','follow','achievement','spend'));

-- Levels and achievement notices use points earned (spending is negative and doesn't count)
create or replace function public._biz_total(p_kind text, p_target text) returns int language sql stable set search_path = '' as $$
  select coalesce(sum(amount) filter (where amount > 0), 0)::int from public.biz_points where kind = p_kind and target = p_target $$;
create or replace function public._biz_balance(p_kind text, p_target text) returns int language sql stable set search_path = '' as $$
  select coalesce(sum(amount), 0)::int from public.biz_points where kind = p_kind and target = p_target $$;
revoke all on function public._biz_balance(text,text) from public, anon, authenticated;

create table if not exists public.biz_owned (
  kind text not null check (kind in ('venue','act')), target text not null, item text not null,
  bought_at timestamptz not null default now(), primary key (kind, target, item));
alter table public.biz_owned enable row level security;
revoke all on public.biz_owned from anon, authenticated;

create table if not exists public.biz_flair (
  kind text not null check (kind in ('venue','act')), target text not null,
  featured text[] not null default '{}', banner text,
  primary key (kind, target));
alter table public.biz_flair enable row level security;
revoke all on public.biz_flair from anon, authenticated;

-- The shop: kind, item, price, achievement needed first (banners), item needed first (slots)
create or replace function public._biz_shop() returns table (kind text, item text, price int, needs_ach text, needs_item text)
language sql immutable set search_path = '' as $$
  values
  ('venue','slot:2',300,null,null), ('venue','slot:3',600,null,'slot:2'), ('venue','slot:4',1000,null,'slot:3'),
  ('act','slot:2',300,null,null), ('act','slot:3',600,null,'slot:2'), ('act','slot:4',1000,null,'slot:3'),
  ('venue','ban:flames',150,'v_busy10',null), ('venue','ban:party',300,'v_busy25',null), ('venue','ban:hundred',200,'v_ci100',null),
  ('venue','ban:classic',800,'v_ci1000',null), ('venue','ban:talked',150,'v_rev10',null), ('venue','ban:fans',150,'v_fol25',null),
  ('venue','ban:bom',500,'v_bom',null), ('venue','ban:hall',1500,'v_bom3',null),
  ('act','ban:spot',150,'a_show10',null), ('act','ban:head',600,'a_show50',null), ('act','ban:week',200,'a_week25',null),
  ('act','ban:tour',800,'a_month250',null), ('act','ban:crowd',300,'a_att50',null), ('act','ban:famous',1500,'a_att500',null),
  ('act','ban:talked',150,'a_rev10',null), ('act','ban:fans',150,'a_fol25',null)
$$;

create or replace function public._biz_owner_ok(p_kind text, p_target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    (p_kind = 'venue' and exists (select 1 from public.venues where id = p_target and claimed_by = (select auth.uid())))
    or (p_kind = 'act' and exists (select 1 from public.acts where id = p_target and claimed_by = (select auth.uid())))) $$;
revoke all on function public._biz_owner_ok(text,text) from public, anon, authenticated;

create or replace function public.biz_buy(p_kind text, p_target text, p_item text) returns int
language plpgsql security definer set search_path = '' as $$
declare it record; bal int;
begin
  if not public._biz_owner_ok(p_kind, p_target) then raise exception 'not_owner'; end if;
  select * into it from public._biz_shop() s where s.kind = p_kind and s.item = p_item;
  if not found then raise exception 'unknown_item'; end if;
  perform pg_advisory_xact_lock(hashtext('biz:' || p_kind || ':' || p_target));
  if exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = p_item) then raise exception 'already_owned'; end if;
  if it.needs_item is not null and not exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = it.needs_item) then raise exception 'needs_previous_slot'; end if;
  if it.needs_ach is not null and not exists (select 1 from public.biz_achievements where kind = p_kind and target = p_target and code = it.needs_ach) then raise exception 'needs_achievement'; end if;
  bal := public._biz_balance(p_kind, p_target);
  if bal < it.price then raise exception 'not_enough_points'; end if;
  insert into public.biz_points (kind, target, amount, reason, ref) values (p_kind, p_target, -it.price, 'spend', p_item || ':' || extract(epoch from clock_timestamp())::bigint);
  insert into public.biz_owned (kind, target, item) values (p_kind, p_target, p_item);
  if p_item like 'ban:%' then
    insert into public.biz_flair (kind, target, banner) values (p_kind, p_target, substr(p_item, 5))
    on conflict (kind, target) do update set banner = excluded.banner;
  end if;
  return bal - it.price;
end $$;
revoke all on function public.biz_buy(text,text,text) from public, anon;
grant execute on function public.biz_buy(text,text,text) to authenticated;

-- Choose which awards to feature (1 free slot, more with slots) and which owned banner to show
create or replace function public.biz_set_flair(p_kind text, p_target text, p_featured text[], p_banner text) returns void
language plpgsql security definer set search_path = '' as $$
declare slots int; f text[];
begin
  if not public._biz_owner_ok(p_kind, p_target) then raise exception 'not_owner'; end if;
  select array_agg(distinct x) into f from unnest(coalesce(p_featured, '{}')) x where x is not null and x <> '';
  f := coalesce(f, '{}');
  slots := 1 + (select count(*) from public.biz_owned where kind = p_kind and target = p_target and item like 'slot:%');
  if cardinality(f) > slots then raise exception 'not_enough_slots'; end if;
  if exists (select 1 from unnest(f) x where not exists (select 1 from public.biz_achievements a where a.kind = p_kind and a.target = p_target and a.code = x)) then raise exception 'not_unlocked'; end if;
  if p_banner is not null and not exists (select 1 from public.biz_owned where kind = p_kind and target = p_target and item = 'ban:' || p_banner) then raise exception 'banner_not_owned'; end if;
  insert into public.biz_flair (kind, target, featured, banner) values (p_kind, p_target, f, p_banner)
  on conflict (kind, target) do update set featured = excluded.featured, banner = excluded.banner;
end $$;
revoke all on function public.biz_set_flair(text,text,text[],text) from public, anon;
grant execute on function public.biz_set_flair(text,text,text[],text) to authenticated;

-- Featured awards: the owner's choice, or else the hardest one won (the free slot fills itself)
create or replace function public._biz_featured(p_kind text, p_target text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select array_agg(x) from public.biz_flair fl, unnest(fl.featured) x
      where fl.kind = p_kind and fl.target = p_target and exists (select 1 from public.biz_achievements a where a.kind = p_kind and a.target = p_target and a.code = x)),
    (select array[a.code] from public.biz_achievements a join public._biz_achv_list() l on l.kind = a.kind and l.code = a.code
      where a.kind = p_kind and a.target = p_target
      order by case l.tier when 'legend' then 4 when 'gold' then 3 when 'silver' then 2 else 1 end desc, a.unlocked_at desc limit 1),
    '{}') $$;
revoke all on function public._biz_featured(text,text) from public, anon, authenticated;

create or replace function public.biz_profile(p_kind text, p_target text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mine boolean; pts int;
begin
  if p_kind not in ('venue','act') then return null; end if;
  mine := uid is not null and (public.is_admin() or public._biz_owner_ok(p_kind, p_target));
  pts := public._biz_total(p_kind, p_target);
  return jsonb_build_object('points', pts, 'level', public._biz_level(pts),
    'unlocked', coalesce((select jsonb_object_agg(code, unlocked_at) from public.biz_achievements where kind = p_kind and target = p_target), '{}'),
    'featured', to_jsonb(public._biz_featured(p_kind, p_target)),
    'banner', (select banner from public.biz_flair where kind = p_kind and target = p_target and exists (select 1 from public.biz_owned o where o.kind = p_kind and o.target = p_target and o.item = 'ban:' || biz_flair.banner)))
    || case when mine then jsonb_build_object(
      'progress', coalesce((select jsonb_object_agg(code, jsonb_build_array(cur, goal)) from public._biz_progress(p_kind, p_target)), '{}'),
      'by', coalesce((select jsonb_object_agg(reason, jsonb_build_array(n, s)) from (select reason, count(*) n, sum(amount) s from public.biz_points where kind = p_kind and target = p_target and amount > 0 group by reason) x), '{}'),
      'week', (select coalesce(sum(amount),0) from public.biz_points where kind = p_kind and target = p_target and amount > 0 and created_at > now() - interval '7 days'),
      'balance', public._biz_balance(p_kind, p_target),
      'owned', coalesce((select jsonb_agg(item) from public.biz_owned where kind = p_kind and target = p_target), '[]'),
      'chosen', coalesce((select to_jsonb(featured) from public.biz_flair where kind = p_kind and target = p_target), '[]'),
      'can_buy', public._biz_owner_ok(p_kind, p_target))
    else '{}'::jsonb end;
end $$;

-- For the Bars and Acts lists: level, featured awards and banner of every business with points
drop function if exists public.biz_levels();
create or replace function public.biz_flair_all() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(kind || ':' || target, jsonb_build_object('p', pts, 'f', to_jsonb(public._biz_featured(kind, target)),
    'b', (select fl.banner from public.biz_flair fl where fl.kind = x.kind and fl.target = x.target
          and exists (select 1 from public.biz_owned o where o.kind = x.kind and o.target = x.target and o.item = 'ban:' || fl.banner)))), '{}')
  from (select kind, target, sum(amount) filter (where amount > 0)::int pts from public.biz_points group by kind, target) x $$;
revoke all on function public.biz_flair_all() from public;
grant execute on function public.biz_flair_all() to anon, authenticated;
