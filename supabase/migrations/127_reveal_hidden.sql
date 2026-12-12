-- 127: reveal a hidden achievement's secret for half the points it's worth (rounded down). Kept as owned_items 'reveal:<code>',
-- so my_passport's "owned" list carries it and the app shows the name and how to unlock it. Refunded by a points reset (it's a purchase).
create or replace function public.reveal_hidden(p_code text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); cost int;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if p_code not in ('grand_tour','many_hats','groupie','trailblazer','mission_master','seven_nights','old_haunt','first_word') then raise exception 'not_hidden'; end if;
  if exists (select 1 from public.achievements where user_id = uid and code = p_code) then raise exception 'already_found'; end if;
  if exists (select 1 from public.owned_items where user_id = uid and item = 'reveal:' || p_code) then raise exception 'already_revealed'; end if;
  cost := public._achv_points(p_code) / 2;
  perform public._spend(uid, cost, 'reveal:' || p_code);
  insert into public.owned_items (user_id, item) values (uid, 'reveal:' || p_code);
  return cost;
end $$;
revoke all on function public.reveal_hidden(text) from public, anon;
grant execute on function public.reveal_hidden(text) to authenticated;
