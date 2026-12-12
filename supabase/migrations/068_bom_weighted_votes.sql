-- 068: Bar of the Month votes in two layers.
--  Free votes: 3 per district per month, each counting 1 + 0.5 per 5 levels (level 10 = x2, level 20 = x3).
--  Boosts: optional extra votes paid with points, 10 x n^2 (10, 40, 90, 160, 250), at most 5 per district per month.
--  Points won from a bar's own challenges this month can't boost that bar. The winner is the most weighted votes.
alter table public.bom_votes add column if not exists weight numeric not null default 1;
alter table public.bom_votes add column if not exists boost boolean not null default false;
alter table public.bom_votes add column if not exists cost int not null default 0;

create or replace function public._member_level(p_earned int) returns int
language plpgsql immutable set search_path = '' as $$
declare l int := 1;
begin
  while l < 500 and round(325 * (power(1.2, l) - 1)) <= coalesce(p_earned, 0) loop l := l + 1; end loop;
  return l;
end $$;

create or replace function public._vote_weight(p_uid uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select 1 + 0.5 * floor(public._member_level(coalesce((select sum(amount) from public.points_ledger
           where user_id = p_uid and (amount > 0 or reason = 'adjust')), 0)::int) / 5)
$$;
revoke all on function public._vote_weight(uuid) from public, anon, authenticated;

create or replace function public.vote_bar(p_venue text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mo date := public._bom_month(); used int; dist text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select district into dist from public.venues where id = p_venue and not test_only;
  if not found or dist is null then raise exception 'unknown_bar'; end if;
  if public.owns_venue(p_venue) then raise exception 'own_bar'; end if;
  if not exists (select 1 from public.stamps where user_id = uid and venue_id = p_venue and night >= mo and night < (mo + interval '1 month')::date) then raise exception 'not_visited'; end if;
  perform 1 from public.profiles where id = uid for update;
  used := (select count(*) from public.bom_votes where user_id = uid and month = mo and district = dist and not boost);
  if used >= 3 then raise exception 'no_votes_left'; end if;
  insert into public.bom_votes (user_id, venue_id, month, district, weight, boost, cost)
    values (uid, p_venue, mo, dist, public._vote_weight(uid), false, 0);
  return 3 - used - 1;
end $$;

create or replace function public.boost_bar(p_venue text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mo date := public._bom_month(); n int; dist text; c int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select district into dist from public.venues where id = p_venue and not test_only;
  if not found or dist is null then raise exception 'unknown_bar'; end if;
  if public.owns_venue(p_venue) then raise exception 'own_bar'; end if;
  if not exists (select 1 from public.stamps where user_id = uid and venue_id = p_venue and night >= mo and night < (mo + interval '1 month')::date) then raise exception 'not_visited'; end if;
  if exists (select 1 from public.points_ledger l join public.biz_challenges b on l.ref = b.id::text
             where l.user_id = uid and l.reason = 'challenge' and b.venue_id = p_venue and l.amount > 0
               and l.created_at >= (mo::timestamp at time zone 'Asia/Nicosia')) then raise exception 'challenge_points'; end if;
  perform 1 from public.profiles where id = uid for update;
  n := (select count(*) from public.bom_votes where user_id = uid and month = mo and district = dist and boost);
  if n >= 5 then raise exception 'no_boosts_left'; end if;
  c := 10 * (n + 1) * (n + 1);
  perform public._spend(uid, c, 'boost:' || p_venue || ':' || mo);
  insert into public.bom_votes (user_id, venue_id, month, district, weight, boost, cost) values (uid, p_venue, mo, dist, 1, true, c);
  return 5 - n - 1;
end $$;
revoke all on function public.boost_bar(text) from public, anon;
grant execute on function public.boost_bar(text) to authenticated;

create or replace function public.bom_standings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'month', public._bom_month(),
    'top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n, 'd', district) order by district, n desc, venue_id) from (
              select venue_id, district, round(sum(weight), 1) n, row_number() over (partition by district order by sum(weight) desc, venue_id) rn
                from public.bom_votes where month = public._bom_month() group by venue_id, district) x where rn <= 10), '[]'),
    'winners', coalesce((select jsonb_agg(jsonb_build_object('m', month, 'v', venue_id, 'n', votes, 'd', district) order by month desc, district, venue_id)
              from public.bom_winners), '[]'))
$$;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._crown_bar_of_month()'::regprocedure);
  f := replace(f, 'count(*)::int n, rank() over (partition by district order by count(*) desc) rk',
                  'round(sum(weight))::int n, rank() over (partition by district order by sum(weight) desc) rk');
  if position('sum(weight) desc) rk' in f) = 0 then raise exception 'crown edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._lb_scores'::regproc);
  f := replace(f, 'count(*)::numeric from public.bom_votes v', 'sum(v.weight) from public.bom_votes v');
  if position('sum(v.weight) from public.bom_votes v' in f) = 0 then raise exception 'lb edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.my_passport()'::regprocedure);
  f := replace(f, '(select count(*) from public.bom_votes where user_id = uid and month = public._bom_month())',
                  '(select count(*) from public.bom_votes where user_id = uid and month = public._bom_month() and not boost)');
  f := replace(f, 'count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() group by district) x',
                  'count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() and not boost group by district) x');
  f := replace(f, '''my_votes'', coalesce((select jsonb_object_agg(venue_id, n',
                  '''vote_weight'', public._vote_weight(uid),
    ''boosts_by'', coalesce((select jsonb_object_agg(district, n) from (select district, count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() and boost group by district) x), ''{}''),
    ''my_votes'', coalesce((select jsonb_object_agg(venue_id, n');
  f := replace(f, 'select venue_id, count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() group by venue_id',
                  'select venue_id, round(sum(weight), 1) n from public.bom_votes where user_id = uid and month = public._bom_month() group by venue_id');
  if position('boosts_by' in f) = 0 or position('and not boost group by district' in f) = 0 or position('round(sum(weight), 1) n from public.bom_votes where user_id' in f) = 0
    then raise exception 'passport edit did not apply'; end if;
  execute f;
end $mig$;
