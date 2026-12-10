-- 040: Changing a display name after the first one costs 5 points (the first use of points).
-- Choosing the first name is free; changing only the capitals is free. The 30-day wait is replaced by the cost.
create or replace function public.set_username(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); nm text := btrim(p_name); prob text; cur public.profiles; bal int; cost int := 0;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into cur from public.profiles where id = uid for update;  -- one change at a time per account
  if not found then raise exception 'no_profile'; end if;
  if cur.username = nm then return nm; end if;
  prob := public._username_problem(nm, uid);
  if prob is not null then raise exception '%', prob; end if;
  if cur.username is not null and lower(cur.username) <> lower(nm) then
    cost := 5;
    select coalesce(sum(amount), 0) into bal from public.points_ledger where user_id = uid;
    if bal < cost then raise exception 'not_enough_points'; end if;
    insert into public.points_ledger (user_id, amount, reason, ref) values (uid, -cost, 'spend', 'username:' || cur.username || '>' || nm || ':' || extract(epoch from clock_timestamp()));
  end if;
  perform set_config('cn.username_ok', 'on', true);
  update public.profiles set username = nm, username_changed_at = now() where id = uid;
  perform set_config('cn.username_ok', 'off', true);
  return nm;
end $$;
revoke all on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;
