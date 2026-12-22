-- 221 (22 Dec 2026): award rules, agreed with the owner before the first awards on 1 January.
--
-- Why: tested against December's real data, one single vote made The Meeting Bar both Bar of the Month and Bar of the Year,
-- and 14 of the 15 places due leaderboard awards had points only because WE listed shows for them (one was a public square).
--
--   1. Bar/Restaurant of the Month and of the Year need votes from at least 3 different people.
--   2. The monthly points board for places and acts counts only what customers do (check-ins, visits, reviews, follows,
--      favourites, going, match fans). Points for achievements, such as listing 8 shows, still count for levels and for the
--      all-time board. The board and the awards use the same figure, so whoever is top on the last day is who wins.
--   3. A leaderboard award needs at least 3 different customers that month, for the same reason as the votes.
-- Members' own leaderboard awards are unchanged.

-- How many different people are behind a place's or an act's score in a period
create or replace function public._lb_people(p_kind text, p_metric text, p_from date, p_to date) returns table(id text, n integer)
language sql stable security definer set search_path to '' as $$
  select x.target, count(distinct x.who)::int from (
    select b.target, coalesce(ra.user_id::text, split_part(b.ref, ':', 1)) who
      from public.biz_points b left join public.review_authors ra on b.reason = 'review' and ra.review_id::text = b.ref
     where p_metric <> 'followers' and b.kind = p_kind and b.amount > 0 and b.reason not in ('achievement', 'adjust', 'grant', 'spend')
       and (p_metric = 'points' or b.reason = case p_metric when 'checkins' then 'checkin' when 'going' then 'going' end)
       and coalesce(b.night, (b.created_at at time zone 'Asia/Nicosia')::date) >= p_from
       and coalesce(b.night, (b.created_at at time zone 'Asia/Nicosia')::date) < p_to
    union all
    select f.target_id, f.user_id::text from public.follows f
     where p_metric = 'followers' and f.kind = p_kind
       and (f.created_at at time zone 'Asia/Nicosia')::date >= p_from and (f.created_at at time zone 'Asia/Nicosia')::date < p_to) x
  group by x.target
$$;
revoke all on function public._lb_people(text, text, date, date) from public, anon, authenticated;

-- Rule 2: the monthly points figure
do $mig$
declare d text := pg_get_functiondef('public._lb_scores_raw(text,text,date,date)'::regprocedure);
  a text := $a$from bp where p_metric = 'points' and dy >= p_from and dy < p_to group by target$a$;
begin
  if position('reason <> ''achievement''' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_lb_scores_raw changed shape'; end if;
  execute replace(d, a, $n$from bp where p_metric = 'points' and dy >= p_from and dy < p_to
      and (p_to - p_from >= 40 or reason <> 'achievement') group by target$n$);
end $mig$;

-- Rule 1: Bar of the Month and Bar of the Year
do $mig$
declare d text; a text;
begin
  d := pg_get_functiondef('public._crown_bar_of_month()'::regprocedure);
  a := $a$and not public._biz_held('venue', venue_id) group by venue_id, district) x where rk = 1;$a$;
  if position('count(distinct user_id) >= 3' in d) = 0 then
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_crown_bar_of_month changed shape'; end if;
    execute replace(d, a, $n$and not public._biz_held('venue', venue_id) group by venue_id, district
        having count(distinct user_id) >= 3) x where rk = 1;$n$);
  end if;
  d := pg_get_functiondef('public._crown_bar_of_year()'::regprocedure);
  a := $a$        group by venue_id, district) x where rk = 1;$a$;
  if position('count(distinct user_id) >= 3' in d) = 0 then
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_crown_bar_of_year changed shape'; end if;
    execute replace(d, a, $n$        group by venue_id, district having count(distinct user_id) >= 3) x where rk = 1;$n$);
  end if;
  -- The app says how many more people a place still needs ("p" = different people so far; never who)
  d := pg_get_functiondef('public.bom_standings()'::regprocedure);
  if position('''p'', p' in d) = 0 then
    a := $a$jsonb_build_object('v', venue_id, 'n', n, 'd', district, 'b', bd)$a$;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 2 then raise exception 'bom_standings changed shape'; end if;
    d := replace(d, a, $n$jsonb_build_object('v', venue_id, 'n', n, 'p', p, 'd', district, 'b', bd)$n$);
    a := $a$round(sum(weight), 1) n,$a$;
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 2 then raise exception 'bom_standings changed shape'; end if;
    execute replace(d, a, $n$round(sum(weight), 1) n, count(distinct user_id) p,$n$);
  end if;
end $mig$;

-- Rule 3: leaderboard awards (ranked among the places and acts that have at least 3 different customers that month)
create or replace function public._crown_leaderboards(p_force boolean default false) returns integer
language plpgsql security definer set search_path to '' as $$
declare lm date := (public._bom_month() - interval '1 month')::date; nx date := public._bom_month(); r record; n int := 0;
begin
  if not p_force and (extract(day from (now() at time zone 'Asia/Nicosia')) <> 1 or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9) then return 0; end if;
  if exists (select 1 from public.lb_awards where month = lm) then return 0; end if;
  insert into public.lb_awards (kind, target, month, code)
  select 'venue', id, lm, c from (
    select v.id, rank() over (partition by v.district order by s.n desc) rd, rank() over (order by s.n desc) ri
      from public._lb_scores('venue', 'points', lm, nx) s join public.venues v on v.id = s.id
      join public._lb_people('venue', 'points', lm, nx) p on p.id = s.id and p.n >= 3 where not v.test_only and s.n > 0) x,
    lateral (values ('d1', rd = 1), ('d1_p2', rd = 2), ('d1_p3', rd = 3), ('d3', rd <= 3), ('d10', rd <= 10), ('i10', ri <= 10), ('i1', ri = 1), ('i1_p2', ri = 2), ('i1_p3', ri = 3)) w(c, ok) where ok
  on conflict do nothing;
  insert into public.lb_awards (kind, target, month, code)
  select 'venue', v.id, lm, m.c || case v.rd when 1 then '' when 2 then '_p2' else '_p3' end from (values ('checkins','ci1'), ('followers','fol1')) m(metric, c),
    lateral (select s.id, rank() over (partition by vv.district order by s.n desc) rd from public._lb_scores('venue', m.metric, lm, nx) s
             join public.venues vv on vv.id = s.id join public._lb_people('venue', m.metric, lm, nx) p on p.id = s.id and p.n >= 3
             where not vv.test_only and s.n > 0) v where v.rd <= 3
  on conflict do nothing;
  insert into public.lb_awards (kind, target, month, code)
  select 'act', id, lm, c from (
    select a.id, rank() over (order by s.n desc) ri from public._lb_scores('act', 'points', lm, nx) s join public.acts a on a.id = s.id
      join public._lb_people('act', 'points', lm, nx) p on p.id = s.id and p.n >= 3
     where not coalesce(a.test_only, false) and s.n > 0) x,
    lateral (values ('i1', ri = 1), ('i1_p2', ri = 2), ('i1_p3', ri = 3), ('i3', ri <= 3), ('i10', ri <= 10)) w(c, ok) where ok
  on conflict do nothing;
  insert into public.lb_awards (kind, target, month, code)
  select 'act', id, lm, 'go1' || case ri when 1 then '' when 2 then '_p2' else '_p3' end from (select a.id, rank() over (order by s.n desc) ri from public._lb_scores('act', 'going', lm, nx) s
     join public.acts a on a.id = s.id join public._lb_people('act', 'going', lm, nx) p on p.id = s.id and p.n >= 3
     where not coalesce(a.test_only, false) and s.n > 0) x where ri <= 3
  on conflict do nothing;
  insert into public.lb_awards (kind, target, month, code)
  select 'member', uid::text, lm, c from (
    select l.user_id uid, rank() over (order by sum(l.amount) desc) rk from public.points_ledger l join public.profiles p on p.id = l.user_id
     where (((l.amount > 0 and l.reason <> 'grant') or l.reason = 'adjust')) and p.username is not null and p.on_leaderboard
       and l.created_at >= (lm::timestamp at time zone 'Asia/Nicosia') and l.created_at < (nx::timestamp at time zone 'Asia/Nicosia')
     group by l.user_id having sum(l.amount) > 0) x,
    lateral (values ('m1', rk = 1), ('m1_p2', rk = 2), ('m1_p3', rk = 3), ('m3', rk <= 3), ('m10', rk <= 10)) w(c, ok) where ok
  on conflict do nothing;
  perform public._podium_notify(lm);
  for r in select distinct kind, target from public.lb_awards where month = lm loop
    n := n + 1;
    if r.kind = 'member' then perform public._award(r.target::uuid);
    else perform public._biz_award(r.kind, r.target, public._biz_level(public._biz_total(r.kind, r.target), r.kind)); end if;
  end loop;
  return n;
end $$;
revoke all on function public._crown_leaderboards(boolean) from public, anon, authenticated;
