-- 062: Each month has six collections: one per district (visit 3 of its 5 featured bars, +15 points)
-- and one for the whole island (visit a featured bar in every district, +50 points).
alter table public.collections add column if not exists scope text not null default 'all';
alter table public.collections drop constraint if exists collections_pkey;
alter table public.collections add primary key (month, scope);
alter table public.collectibles add column if not exists scope text not null default 'all';
alter table public.collectibles drop constraint if exists collectibles_pkey;
alter table public.collectibles add primary key (user_id, month, scope);

drop function if exists public._ensure_collection(date);
create or replace function public._ensure_collection(p_month date, p_scope text default 'all') returns text[]
language plpgsql security definer set search_path = '' as $$
declare v text[];
begin
  select venues into v from public.collections where month = p_month and scope = p_scope;
  if found then return v; end if;
  if p_scope = 'all' then
    select array_agg(id) into v from (
      select id, row_number() over (partition by district order by random()) rn from public.venues
       where not test_only and coalesce(website,'') <> '' and district is not null) x where rn <= 2;
  else
    select array_agg(id) into v from (
      select id from public.venues where not test_only and coalesce(website,'') <> '' and district = p_scope
       order by random() limit 5) x;
  end if;
  insert into public.collections (month, scope, venues) values (p_month, p_scope, coalesce(v, '{}')) on conflict do nothing;
  select venues into v from public.collections where month = p_month and scope = p_scope;
  return v;
end $$;
revoke all on function public._ensure_collection(date, text) from public, anon, authenticated;

-- how many featured bars you've collected in one set this month (for the island set: how many districts)
create or replace function public._coll_count(p_uid uuid, p_month date, p_scope text) returns int
language sql stable security definer set search_path = '' as $$
  select case when p_scope = 'all' then count(distinct ve.district) else count(distinct s.venue_id) end::int
    from public.stamps s join public.collections c on c.month = p_month and c.scope = p_scope and s.venue_id = any(c.venues)
    join public.venues ve on ve.id = s.venue_id
   where s.user_id = p_uid and s.night >= p_month and s.night < (p_month + interval '1 month')::date
$$;
revoke all on function public._coll_count(uuid, date, text) from public, anon, authenticated;

create or replace function public._coll_needed(p_month date, p_scope text) returns int
language sql stable security definer set search_path = '' as $$
  select case when p_scope = 'all'
    then (select count(distinct ve.district)::int from public.collections c join public.venues ve on ve.id = any(c.venues) where c.month = p_month and c.scope = 'all')
    else least(3, coalesce((select cardinality(venues) from public.collections where month = p_month and scope = p_scope), 0)) end
$$;
revoke all on function public._coll_needed(date, text) from public, anon, authenticated;

create or replace function public._collection_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare mo date := public._cy_month(new.night); dist text; sc text; v text[]; reward int;
begin
  if not public._starter_done(new.user_id) then return null; end if;
  select district into dist from public.venues where id = new.venue_id;
  foreach sc in array array['all', dist] loop
    continue when sc is null;
    v := public._ensure_collection(mo, sc);
    continue when not (new.venue_id = any(v));
    if public._coll_count(new.user_id, mo, sc) >= public._coll_needed(mo, sc) and public._coll_needed(mo, sc) > 0 then
      insert into public.collectibles (user_id, month, scope) values (new.user_id, mo, sc) on conflict do nothing;
      if found then
        reward := case when sc = 'all' then 50 else 15 end;
        insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, reward, 'collection', sc || ':' || mo) on conflict do nothing;
        insert into public.notifications (user_id, kind, body) values (new.user_id, 'mission',
          case when sc = 'all'
            then '🏝️ Island collection complete! You visited a featured bar in every district and earned the ' || to_char(mo, 'FMMonth YYYY') || ' island collectible (+50 points).'
            else '🎟 ' || sc || ' collection complete! You visited 3 of its featured bars and earned the ' || sc || ' ' || to_char(mo, 'FMMonth YYYY') || ' collectible (+15 points).' end
          || ' It can never be earned again after this month.');
      end if;
    end if;
  end loop;
  return null;
end $$;

create or replace function public.current_collection() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare mo date := public._cy_month((now() at time zone 'Asia/Nicosia')::date); uid uuid := auth.uid(); sets jsonb := '[]'; sc text; v text[]; isle jsonb;
begin
  for sc in select 'all' union all select * from (select distinct district from public.venues where not test_only and district is not null order by 1) d loop
    v := public._ensure_collection(mo, sc);
    continue when coalesce(cardinality(v), 0) = 0;
    sets := sets || jsonb_build_object('scope', sc, 'venues', to_jsonb(v), 'needed', public._coll_needed(mo, sc),
      'reward', case when sc = 'all' then 50 else 15 end,
      'have', case when uid is null then 0 else public._coll_count(uid, mo, sc) end,
      'visited', case when uid is null then '[]'::jsonb else coalesce((select jsonb_agg(distinct venue_id) from public.stamps
                 where user_id = uid and venue_id = any(v) and night >= mo and night < (mo + interval '1 month')::date), '[]') end,
      'collected', uid is not null and exists (select 1 from public.collectibles where user_id = uid and month = mo and scope = sc));
  end loop;
  isle := (select x from jsonb_array_elements(sets) x where x->>'scope' = 'all');
  return jsonb_build_object('month', mo, 'ends', ((mo + interval '1 month')::date - 1), 'locked', uid is not null and not public._starter_done(uid), 'sets', sets,
    -- the island set again at the top level, for older copies of the app
    'venues', coalesce(isle->'venues', '[]'), 'needed', coalesce((isle->>'needed')::int, 5), 'visited', coalesce(isle->'visited', '[]'), 'collected', coalesce((isle->>'collected')::boolean, false),
    'mine', case when uid is null then '[]'::jsonb else coalesce((select jsonb_agg(month order by month desc) from public.collectibles where user_id = uid and scope = 'all'), '[]') end,
    'mine_all', case when uid is null then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('month', month, 'scope', scope) order by month desc, scope = 'all' desc, scope) from public.collectibles where user_id = uid), '[]') end);
end $$;
revoke all on function public.current_collection() from public;
grant execute on function public.current_collection() to anon, authenticated;

do $mig$
declare f text;
begin
  -- undoing a check-in takes back any collectible it no longer earns
  f := pg_get_functiondef('public._undo_visit(uuid)'::regprocedure);
  f := replace(f, $a$  if exists (select 1 from public.collectibles where user_id = u and month = mo)
     and (select count(distinct venue_id) from public.stamps s join public.collections co on co.month = mo
          where s.user_id = u and s.venue_id = any(co.venues) and s.night >= mo and s.night < (mo + interval '1 month')::date) < 5 then
    delete from public.collectibles where user_id = u and month = mo;
    with del as (delete from public.points_ledger where user_id = u and reason = 'collection' and ref = mo::text returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end if;$a$, $a$  for c in select cl.scope from public.collectibles cl where cl.user_id = u and cl.month = mo loop
    if public._coll_count(u, mo, c.scope) < public._coll_needed(mo, c.scope) then
      delete from public.collectibles where user_id = u and month = mo and scope = c.scope;
      with del as (delete from public.points_ledger where user_id = u and reason = 'collection' and ref = c.scope || ':' || mo returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
    end if;
  end loop;$a$);
  if position('_coll_count' in f) = 0 then raise exception '_undo_visit edit did not apply'; end if;
  execute f;
  -- trophy pages list each collectible with its district
  f := pg_get_functiondef('public.public_profile(text)'::regprocedure);
  f := replace(f, $a$(select jsonb_agg(c.month order by c.month desc) from public.collectibles c, p where c.user_id = p.id)$a$,
                  $a$(select jsonb_agg(jsonb_build_object('month', c.month, 'scope', c.scope) order by c.month desc, c.scope = 'all' desc, c.scope) from public.collectibles c, p where c.user_id = p.id)$a$);
  if position($a$'scope', c.scope$a$ in f) = 0 then raise exception 'public_profile edit did not apply'; end if;
  execute f;
end $mig$;
