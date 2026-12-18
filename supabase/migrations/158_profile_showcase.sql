-- 158: collectibles and points history on profiles (dev notes 2 and 11, 18 Dec 2026).
-- Members choose who sees each (everyone / friends / just me), like the journey. Businesses' points history is public.
-- Never returns refs (they hold places and other members' ids): only the kind of points, the amount and when.
alter table public.profiles add column if not exists collect_vis text not null default 'public',
  add column if not exists points_vis text not null default 'friends';
do $$ begin
  alter table public.profiles add constraint profiles_collect_vis_check check (collect_vis in ('public','friends','private'));
  alter table public.profiles add constraint profiles_points_vis_check check (points_vis in ('public','friends','private'));
exception when duplicate_object then null; end $$;

create or replace function public._can_see(p_owner uuid, p_vis text) returns boolean
language sql stable security definer set search_path to '' as $$
  select p_owner = (select auth.uid()) or p_vis = 'public'
    or (p_vis = 'friends' and (select auth.uid()) is not null and public._is_friend((select auth.uid()), p_owner)) $$;
revoke execute on function public._can_see(uuid, text) from public, anon, authenticated;

create or replace function public.set_profile_vis(p_what text, p_vis text) returns text
language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_vis not in ('public','friends','private') then raise exception 'bad_value'; end if;
  if p_what = 'collect' then update public.profiles set collect_vis = p_vis where id = uid;
  elsif p_what = 'points' then update public.profiles set points_vis = p_vis where id = uid;
  elsif p_what = 'journey' then update public.profiles set journey_vis = p_vis where id = uid;
  else raise exception 'bad_value'; end if;
  return p_vis;
end $$;
revoke execute on function public.set_profile_vis(text, text) from public, anon;
grant execute on function public.set_profile_vis(text, text) to authenticated;

-- A member's collectibles and points history, each only if their setting lets the caller see it
create or replace function public.member_showcase(p_name text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare p public.profiles; me boolean;
begin
  select * into p from public.profiles where lower(username) = lower(btrim(p_name)) limit 1;
  if not found then return jsonb_build_object('missing', true); end if;
  me := p.id = (select auth.uid());
  return jsonb_build_object('me', me, 'collect_vis', p.collect_vis, 'points_vis', p.points_vis,
    'collect', case when public._can_see(p.id, p.collect_vis) then jsonb_build_object(
      'monthly', coalesce((select jsonb_agg(jsonb_build_object('month', c.month, 'scope', c.scope, 'at', c.earned_at) order by c.month desc, c.scope = 'all' desc, c.scope)
                  from public.collectibles c where c.user_id = p.id), '[]'),
      'limited', coalesce((select jsonb_agg(jsonb_build_object('item', o.item, 'at', o.bought_at) order by o.bought_at)
                  from public.owned_items o where o.user_id = p.id and o.item in ('founder')), '[]'),
      'gifts', coalesce((select jsonb_agg(jsonb_build_object('occasion', g.occasion, 'year', g.year, 'at', g.created_at) order by g.created_at desc)
                  from public.gifts g where g.kind = 'member' and g.target = p.id::text), '[]')) end,
    'points', case when public._can_see(p.id, p.points_vis) then jsonb_build_object(
      'earned', (select coalesce(sum(amount), 0) from public.points_ledger l where l.user_id = p.id and ((l.amount > 0 and l.reason <> 'grant') or l.reason = 'adjust')),
      'by', coalesce((select jsonb_agg(jsonb_build_object('reason', x.reason, 'pts', x.pts, 'n', x.n) order by x.pts desc)
              from (select reason, sum(amount) pts, count(*) n from public.points_ledger where user_id = p.id and amount > 0 group by reason) x), '[]'),
      'recent', coalesce((select jsonb_agg(jsonb_build_object('reason', y.reason, 'pts', y.amount, 'at', y.created_at) order by y.created_at desc)
              from (select reason, amount, created_at from public.points_ledger where user_id = p.id and amount > 0 order by created_at desc limit 60) y), '[]')) end);
end $$;
revoke execute on function public.member_showcase(text) from public;
grant execute on function public.member_showcase(text) to anon, authenticated;

-- A bar's or act's points history (public, like their level)
create or replace function public.biz_points_history(p_kind text, p_id text) returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'by', coalesce((select jsonb_agg(jsonb_build_object('reason', x.reason, 'pts', x.pts, 'n', x.n) order by x.pts desc)
            from (select reason, sum(amount) pts, count(*) n from public.biz_points where kind = p_kind and target = p_id and amount > 0 group by reason) x), '[]'),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('reason', y.reason, 'pts', y.amount, 'at', y.created_at) order by y.created_at desc)
            from (select reason, amount, created_at from public.biz_points where kind = p_kind and target = p_id and amount > 0 order by created_at desc limit 60) y), '[]')) $$;
revoke execute on function public.biz_points_history(text, text) from public;
grant execute on function public.biz_points_history(text, text) to anon, authenticated;

-- The trophy page's collectibles line follows the new setting too
do $$ declare f text := pg_get_functiondef('public.public_profile(text)'::regprocedure); g text;
begin
  g := replace(f, $a$'collectibles', coalesce((select jsonb_agg($a$, $a$'collectibles', case when public._can_see((select id from p), (select collect_vis from p)) then coalesce((select jsonb_agg($a$);
  g := replace(g, $a$from public.collectibles c, p where c.user_id = p.id), '[]'),$a$, $a$from public.collectibles c, p where c.user_id = p.id), '[]') else '[]'::jsonb end,$a$);
  if g = f and f not like '%collect_vis%' then raise exception 'edit did not apply'; end if;
  if g <> f then execute g; end if;
end $$;
