-- 053: Weekly missions and monthly collections only start once the starter quest is fully done.
create or replace function public._starter_done(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.points_ledger where user_id = p_uid and reason = 'starter' and ref = 'starter:all')
      or exists (select 1 from public.profiles p where p.id = p_uid and p.username is not null
                 and coalesce(cardinality(p.prefs),0) + coalesce(cardinality(p.needs),0) + coalesce(cardinality(p.dislikes),0)
                   + coalesce(cardinality(p.refuses),0) + coalesce(cardinality(p.like_districts),0) + coalesce(cardinality(p.dislike_districts),0) > 0
                 and exists (select 1 from public.follows f where f.user_id = p_uid and f.kind = 'venue')
                 and exists (select 1 from public.stamps s where s.user_id = p_uid)
                 and exists (select 1 from public.review_authors r where r.user_id = p_uid))
$$;
revoke all on function public._starter_done(uuid) from public, anon, authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.my_mission()'::regprocedure);
  f := replace(f, $a$  select * into m from public.missions where user_id = uid and week = wk;
  if not found then
    v := public._pick_mission(uid);$a$, $a$  select * into m from public.missions where user_id = uid and week = wk;
  if not found then
    if not public._starter_done(uid) then return jsonb_build_object('locked', true, 'ends', wk + 6); end if;
    v := public._pick_mission(uid);$a$);
  execute f;
  if position('_starter_done' in pg_get_functiondef('public.my_mission()'::regprocedure)) = 0 then raise exception 'my_mission edit did not apply'; end if;

  f := pg_get_functiondef('public.current_collection()'::regprocedure);
  f := replace(f, $a$'needed', 5,$a$, $a$'needed', 5, 'locked', uid is not null and not public._starter_done(uid),$a$);
  execute f;
  if position('_starter_done' in pg_get_functiondef('public.current_collection()'::regprocedure)) = 0 then raise exception 'current_collection edit did not apply'; end if;

  f := pg_get_functiondef('public._collection_stamp()'::regprocedure);
  f := replace(f, $a$  v := public._ensure_collection(mo);$a$, $a$  if not public._starter_done(new.user_id) then return null; end if;
  v := public._ensure_collection(mo);$a$);
  execute f;
  if position('_starter_done' in pg_get_functiondef('public._collection_stamp()'::regprocedure)) = 0 then raise exception '_collection_stamp edit did not apply'; end if;

  f := pg_get_functiondef('public._weekly_recaps()'::regprocedure);
  f := replace(f, $a$    if mv is null then
      mv := public._pick_mission(u.id);$a$, $a$    if mv is null and public._starter_done(u.id) then
      mv := public._pick_mission(u.id);$a$);
  execute f;
  if position('_starter_done' in pg_get_functiondef('public._weekly_recaps()'::regprocedure)) = 0 then raise exception '_weekly_recaps edit did not apply'; end if;
end $mig$;

-- This week's missions already handed out to people who haven't finished the starter quest, and not yet visited, are withdrawn.
delete from public.missions m where m.visited_at is null and not public._starter_done(m.user_id);
