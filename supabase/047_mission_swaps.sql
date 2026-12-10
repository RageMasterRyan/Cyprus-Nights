-- 047: The first mission swap each week is free; each swap after that costs 5 points.
alter table public.missions add column if not exists swaps smallint not null default 0;
update public.missions set swaps = 1 where swapped and swaps = 0;

create or replace function public._mission_json(m public.missions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('week', m.week, 'ends', m.week + 6, 'venue_id', m.venue_id,
    'district', (select district from public.venues where id = m.venue_id),
    'swapped', m.swaps > 0, 'swaps', m.swaps, 'swap_cost', case when m.swaps = 0 then 0 else 5 end,
    'visited_at', m.visited_at, 'reviewed_at', m.reviewed_at,
    'bonus_visit', 15, 'bonus_review', 15,
    'points', (select coalesce(sum(amount), 0) from public.points_ledger where user_id = m.user_id),
    'likes', (select coalesce(like_districts,'{}') from public.profiles where id = m.user_id));
$$;

create or replace function public.swap_mission() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wk date := public._cy_week(); m public.missions; v text; cost int; bal int;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform 1 from public.profiles where id = uid for update;
  select * into m from public.missions where user_id = uid and week = wk for update;
  if not found then raise exception 'no_mission'; end if;
  if m.visited_at is not null then raise exception 'already_visited'; end if;
  v := public._pick_mission(uid, m.venue_id);
  if v is null then raise exception 'nothing_else'; end if;
  cost := case when m.swaps = 0 then 0 else 5 end;
  if cost > 0 then
    select coalesce(sum(amount), 0) into bal from public.points_ledger where user_id = uid;
    if bal < cost then raise exception 'not_enough_points'; end if;
    insert into public.points_ledger (user_id, amount, reason, ref)
    values (uid, -cost, 'spend', 'mission_swap:' || wk || ':' || (m.swaps + 1));
  end if;
  update public.missions set venue_id = v, swapped = true, swaps = swaps + 1
   where user_id = uid and week = wk returning * into m;
  return public._mission_json(m);
end $$;
revoke all on function public._mission_json(public.missions) from public, anon, authenticated;
revoke all on function public.swap_mission() from public, anon;
grant execute on function public.swap_mission() to authenticated;
