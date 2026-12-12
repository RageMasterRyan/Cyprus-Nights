-- 063: Bar of the Month per district; leaderboards for bars and acts (every tracked stat, this month or all time,
-- filtered to the bars in the map's district or drawn area); leaderboard achievements for bars, acts and members.

-- A. Bar of the Month: one winner per district each month. Everyone gets 3 votes per district.
alter table public.bom_votes add column if not exists district text;
update public.bom_votes b set district = v.district from public.venues v where v.id = b.venue_id and b.district is null;
alter table public.bom_winners add column if not exists district text;
update public.bom_winners b set district = v.district from public.venues v where v.id = b.venue_id and b.district is null;

create or replace function public.vote_bar(p_venue text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); mo date := public._bom_month(); used int; dist text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select district into dist from public.venues where id = p_venue and not test_only;
  if not found or dist is null then raise exception 'unknown_bar'; end if;
  if public.owns_venue(p_venue) then raise exception 'own_bar'; end if;
  if not exists (select 1 from public.stamps where user_id = uid and venue_id = p_venue) then raise exception 'not_visited'; end if;
  perform 1 from public.profiles where id = uid for update;
  used := (select count(*) from public.bom_votes where user_id = uid and month = mo and district = dist);
  if used >= 3 then raise exception 'no_votes_left'; end if;
  perform public._spend(uid, 3, 'vote:' || p_venue);
  insert into public.bom_votes (user_id, venue_id, month, district) values (uid, p_venue, mo, dist);
  return 3 - used - 1;
end $$;

create or replace function public.bom_standings() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'month', public._bom_month(),
    'top', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', n, 'd', district) order by district, n desc, venue_id) from (
              select venue_id, district, count(*)::int n, row_number() over (partition by district order by count(*) desc, venue_id) rn
                from public.bom_votes where month = public._bom_month() group by venue_id, district) x where rn <= 10), '[]'),
    'winners', coalesce((select jsonb_agg(jsonb_build_object('m', month, 'v', venue_id, 'n', votes, 'd', district) order by month desc, district, venue_id)
              from public.bom_winners), '[]'))
$$;

create or replace function public._crown_bar_of_month() returns integer
language plpgsql security definer set search_path = '' as $$
declare lm date := (public._bom_month() - interval '1 month')::date; r record; dist text; nm text; crowned int := 0;
begin
  if extract(day from (now() at time zone 'Asia/Nicosia')) <> 1 or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9 then return 0; end if;
  if exists (select 1 from public.bom_winners where month = lm) then return 0; end if;
  insert into public.bom_winners (month, venue_id, votes, district)
    select lm, venue_id, n, district from (
      select venue_id, district, count(*)::int n, rank() over (partition by district order by count(*) desc) rk
        from public.bom_votes where month = lm and district is not null group by venue_id, district) x where rk = 1;
  for r in select w.venue_id, w.district, v.name, v.claimed_by from public.bom_winners w join public.venues v on v.id = w.venue_id where w.month = lm loop
    crowned := crowned + 1;
    if r.claimed_by is not null then
      insert into public.notifications (user_id, kind, venue_id, body) values (r.claimed_by, 'bar_of_month', r.venue_id,
        '🏆 ' || r.name || ' is Cyprus Nights Bar of the Month in ' || r.district || ' for ' || to_char(lm, 'FMMonth YYYY') || ', voted by people who go there. It now shows on your page.');
    end if;
  end loop;
  -- each voter hears about the districts they voted in
  for dist in select distinct district from public.bom_winners where month = lm loop
    select string_agg(v.name, ' and ' order by v.name) into nm from public.bom_winners w join public.venues v on v.id = w.venue_id where w.month = lm and w.district = dist;
    insert into public.notifications (user_id, kind, venue_id, body)
      select distinct on (b.user_id) b.user_id, 'bar_of_month', (select venue_id from public.bom_winners where month = lm and district = dist order by venue_id limit 1),
             '🏆 The votes are in: ' || nm || ' is Bar of the Month in ' || dist || ' for ' || to_char(lm, 'FMMonth YYYY') || '. Thanks for voting! You have 3 new votes for each district this month.'
      from public.bom_votes b where b.month = lm and b.district = dist
        and not exists (select 1 from public.venues v where v.claimed_by = b.user_id and v.id in (select venue_id from public.bom_winners where month = lm and district = dist));
  end loop;
  return crowned;
end $$;

-- B. Scores behind the bars and acts leaderboards. Dates are Cyprus dates; p_to is exclusive.
create or replace function public._lb_scores(p_kind text, p_metric text, p_from date, p_to date) returns table(id text, n numeric)
language sql stable security definer set search_path = '' as $$
  with bp as (select target, reason, amount, coalesce(night, (created_at at time zone 'Asia/Nicosia')::date) dy
                from public.biz_points where kind = p_kind and amount > 0),
  t as (select (now() at time zone 'Asia/Nicosia')::date today)
  select target, count(*)::numeric from bp where dy >= p_from and dy < p_to and reason = case p_metric
      when 'checkins' then 'checkin' when 'visits' then case when p_kind = 'venue' then 'visit' else 'attend' end
      when 'going' then 'going' when 'reviews' then 'review' end group by target
  union all select target, sum(amount)::numeric from bp where p_metric = 'points' and dy >= p_from and dy < p_to group by target
  union all select f.target_id, count(*)::numeric from public.follows f where p_metric = 'followers' and f.kind = p_kind
      and (f.created_at at time zone 'Asia/Nicosia')::date >= p_from and (f.created_at at time zone 'Asia/Nicosia')::date < p_to group by 1
  union all select f.target_id, count(*)::numeric from public.favourites f where p_metric = 'favourites' and f.kind = p_kind
      and (f.created_at at time zone 'Asia/Nicosia')::date >= p_from and (f.created_at at time zone 'Asia/Nicosia')::date < p_to group by 1
  union all select pv.target_id, sum(pv.n)::numeric from public.profile_views pv where p_metric = 'views' and pv.kind = p_kind and pv.day >= p_from and pv.day < p_to group by 1
  union all select r.target_id, round(avg(r.rating), 2) from public.reviews r where p_metric = 'rating' and r.kind = p_kind
      and (r.created_at at time zone 'Asia/Nicosia')::date >= p_from and (r.created_at at time zone 'Asia/Nicosia')::date < p_to group by 1 having count(*) >= 3
  union all select e.venue_id, count(*)::numeric from public.events e, t where p_metric = 'shows' and p_kind = 'venue' and e.cancelled_at is null
      and cardinality(e.act_ids) > 0 and e.event_date < t.today and e.event_date >= p_from and e.event_date < p_to group by 1
  union all select a, count(*)::numeric from public.events e cross join unnest(e.act_ids) a, t where p_metric = 'shows' and p_kind = 'act' and e.cancelled_at is null
      and e.event_date < t.today and e.event_date >= p_from and e.event_date < p_to group by 1
  union all select split_part(l.ref, ':', 1), count(distinct l.user_id)::numeric from public.points_ledger l where p_metric = 'regulars' and p_kind = 'venue'
      and l.reason = 'regular' and l.ref ~ ':\d{4}-\d{2}-\d{2}$' and to_date(right(l.ref, 10), 'YYYY-MM-DD') >= p_from and to_date(right(l.ref, 10), 'YYYY-MM-DD') < p_to group by 1
  union all select target, count(*)::numeric from (select b.target, split_part(b.ref, ':', 1) u from public.biz_points b
       where p_metric = 'fans' and p_kind = 'act' and b.kind = 'act' and b.reason = 'attend' and b.night >= p_from and b.night < p_to
       group by 1, 2 having count(distinct b.event_id) >= 2) x group by target
  union all select v.venue_id, count(*)::numeric from public.bom_votes v where p_metric = 'bom' and p_kind = 'venue' and p_to - p_from < 40
      and v.month >= p_from and v.month < p_to group by 1
  union all select w.venue_id, count(*)::numeric from public.bom_winners w where p_metric = 'bom' and p_kind = 'venue' and p_to - p_from >= 40
      and w.month >= p_from and w.month < p_to group by 1
$$;
revoke all on function public._lb_scores(text, text, date, date) from public, anon, authenticated;

-- ranked list for one stat; p_venues = the bars in the chosen district or drawn area (null for the whole island)
create or replace function public.biz_leaderboard(p_kind text, p_metric text, p_period text, p_venues text[] default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f date; t date; mo date := public._bom_month();
begin
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if p_metric not in ('points','checkins','visits','followers','favourites','views','reviews','rating','going','shows','regulars','fans','bom') then raise exception 'bad_metric'; end if;
  if p_period = 'month' then f := mo; t := (mo + interval '1 month')::date; else f := '2000-01-01'; t := '2100-01-01'; end if;
  return (with sc as (select s.id, sum(s.n) n from public._lb_scores(p_kind, p_metric, f, t) s group by s.id),
    ok as (select sc.* from sc where sc.n > 0 and (
             (p_kind = 'venue' and exists (select 1 from public.venues v where v.id = sc.id and not v.test_only and (p_venues is null or v.id = any(p_venues))))
          or (p_kind = 'act' and exists (select 1 from public.acts a where a.id = sc.id and not coalesce(a.test_only, false))
              and (p_venues is null or exists (select 1 from public.events e where sc.id = any(e.act_ids) and e.venue_id = any(p_venues)
                                                and e.cancelled_at is null and e.event_date >= f and e.event_date < t))))),
    rk as (select ok.*, rank() over (order by ok.n desc) r from ok)
    select jsonb_build_object('total', (select count(*) from rk),
      'rows', coalesce((select jsonb_agg(jsonb_build_object('id', rk.id, 'n', rk.n, 'rank', rk.r) order by rk.r, rk.id) from (select * from rk order by r, id limit 50) rk), '[]')));
end $$;
revoke all on function public.biz_leaderboard(text, text, text, text[]) from public;
grant execute on function public.biz_leaderboard(text, text, text, text[]) to anon, authenticated;

-- C. Leaderboard places, worked out on the 1st for the month before
create table if not exists public.lb_awards (
  kind text not null, target text not null, month date not null, code text not null,
  primary key (kind, target, month, code));
alter table public.lb_awards enable row level security;
drop policy if exists "lb awards public read" on public.lb_awards;
create policy "lb awards public read" on public.lb_awards for select to anon, authenticated using (kind <> 'member');
grant select on public.lb_awards to anon, authenticated;

create or replace function public._crown_leaderboards(p_force boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare lm date := (public._bom_month() - interval '1 month')::date; nx date := public._bom_month(); r record; n int := 0;
begin
  if not p_force and (extract(day from (now() at time zone 'Asia/Nicosia')) <> 1 or extract(hour from (now() at time zone 'Asia/Nicosia')) <> 9) then return 0; end if;
  if exists (select 1 from public.lb_awards where month = lm) then return 0; end if;
  -- bars: by district (points: #1 and top 3; check-ins #1; new followers #1) and the whole island (points #1)
  insert into public.lb_awards (kind, target, month, code)
  select 'venue', id, lm, c from (
    select v.id, rank() over (partition by v.district order by s.n desc) rd, rank() over (order by s.n desc) ri
      from public._lb_scores('venue', 'points', lm, nx) s join public.venues v on v.id = s.id where not v.test_only and s.n > 0) x,
    lateral (values ('d1', rd = 1), ('d3', rd <= 3), ('i1', ri = 1)) w(c, ok) where ok
  on conflict do nothing;
  insert into public.lb_awards (kind, target, month, code)
  select 'venue', v.id, lm, m.c from (values ('checkins','ci1'), ('followers','fol1')) m(metric, c),
    lateral (select s.id, rank() over (partition by vv.district order by s.n desc) rd from public._lb_scores('venue', m.metric, lm, nx) s
             join public.venues vv on vv.id = s.id where not vv.test_only and s.n > 0) v where v.rd = 1
  on conflict do nothing;
  -- acts: the whole island (points #1, top 3, top 10; people going #1)
  insert into public.lb_awards (kind, target, month, code)
  select 'act', id, lm, c from (
    select a.id, rank() over (order by s.n desc) ri from public._lb_scores('act', 'points', lm, nx) s join public.acts a on a.id = s.id
     where not coalesce(a.test_only, false) and s.n > 0) x,
    lateral (values ('i1', ri = 1), ('i3', ri <= 3), ('i10', ri <= 10)) w(c, ok) where ok
  on conflict do nothing;
  insert into public.lb_awards (kind, target, month, code)
  select 'act', id, lm, 'go1' from (select a.id, rank() over (order by s.n desc) ri from public._lb_scores('act', 'going', lm, nx) s
     join public.acts a on a.id = s.id where not coalesce(a.test_only, false) and s.n > 0) x where ri = 1
  on conflict do nothing;
  -- members: last month's points leaderboard (only people shown on it)
  insert into public.lb_awards (kind, target, month, code)
  select 'member', uid::text, lm, c from (
    select l.user_id uid, rank() over (order by sum(l.amount) desc) rk from public.points_ledger l join public.profiles p on p.id = l.user_id
     where (l.amount > 0 or l.reason = 'adjust') and p.username is not null and p.on_leaderboard
       and l.created_at >= (lm::timestamp at time zone 'Asia/Nicosia') and l.created_at < (nx::timestamp at time zone 'Asia/Nicosia')
     group by l.user_id having sum(l.amount) > 0) x,
    lateral (values ('m1', rk = 1), ('m3', rk <= 3), ('m10', rk <= 10)) w(c, ok) where ok
  on conflict do nothing;
  for r in select distinct kind, target from public.lb_awards where month = lm loop
    n := n + 1;
    if r.kind = 'member' then perform public._award(r.target::uuid);
    else perform public._biz_award(r.kind, r.target, public._biz_level(public._biz_total(r.kind, r.target))); end if;
  end loop;
  return n;
end $$;
revoke all on function public._crown_leaderboards(boolean) from public, anon, authenticated;

do $mig$
declare f text;
begin
  -- 3 votes per district: the passport says how many are left in each
  f := pg_get_functiondef('public.my_passport()'::regprocedure);
  f := replace(f, $a$'my_votes',$a$, $a$'votes_by', coalesce((select jsonb_object_agg(district, n) from (select district, count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() group by district) x), '{}'), 'my_votes',$a$);
  if position('votes_by' in f) = 0 then raise exception 'my_passport edit did not apply'; end if;
  execute f;
  -- achievement definitions
  f := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  f := replace(f, $a$('act','al_gig200','Island Veteran','gold',200,'life','gig')$a$, $a$('act','al_gig200','Island Veteran','gold',200,'life','gig'),
  ('venue','vlb_d3','District Podium','silver',1,'month','lb_d3'), ('venue','vlb_d1','District Champion','gold',1,'month','lb_d1'), ('venue','vlb_i1','Island Champion','legend',1,'month','lb_i1'),
  ('venue','vlb_ci1','Busiest in the District','silver',1,'month','lb_ci1'), ('venue','vlb_fol1','Most Followed This Month','silver',1,'month','lb_fol1'),
  ('venue','vl_lb3','Reigning Champion','gold',3,'life','lb_d1'), ('venue','vl_lb12','Dynasty','legend',12,'life','lb_d1'),
  ('act','alb_i10','Top Ten Act','bronze',1,'month','lb_i10'), ('act','alb_i3','Podium Act','silver',1,'month','lb_i3'), ('act','alb_i1','Act of the Month','gold',1,'month','lb_i1'),
  ('act','alb_go1','Biggest Crowds','silver',1,'month','lb_go1'), ('act','al_lb3','Chart Topper','gold',3,'life','lb_i1'), ('act','al_lb12','Island Headliner','legend',12,'life','lb_i1')$a$);
  if position('vlb_d1' in f) = 0 then raise exception '_biz_achv_def edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  f := replace(f, $a$('mission_master','Mission Master','gold',4,'life','missions')$a$, $a$('mission_master','Mission Master','gold',4,'life','missions'),
  ('lb_m10','Top Ten','silver',1,'month','lb_m10'), ('lb_m3','On the Podium','gold',1,'month','lb_m3'), ('lb_m1','Number One','legend',1,'month','lb_m1'),
  ('l_lb_m10','Leaderboard Regular','gold',6,'life','lb_m10'), ('l_lb_m1','Hall of Legends','legend',3,'life','lb_m1')$a$);
  if position('lb_m10' in f) = 0 then raise exception '_achv_def edit did not apply'; end if;
  execute f;
  -- where those achievements come from: the leaderboard places stored above
  f := pg_get_functiondef('public._biz_occ(text,text)'::regprocedure);
  f := replace(f, $a$  union all select 'bom', month, 1 from public.bom_winners where p_kind = 'venue' and venue_id = p_target$a$,
                  $a$  union all select 'bom', month, 1 from public.bom_winners where p_kind = 'venue' and venue_id = p_target
  union all select 'lb_' || code, month, 1 from public.lb_awards where kind = p_kind and target = p_target$a$);
  if position('lb_awards' in f) = 0 then raise exception '_biz_occ edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._biz_life(text,text)'::regprocedure);
  f := replace(f, $a$  union all select 'bom', count(*)::int from public.bom_winners where p_kind = 'venue' and venue_id = p_target$a$,
                  $a$  union all select 'bom', count(*)::int from public.bom_winners where p_kind = 'venue' and venue_id = p_target
  union all select 'lb_' || code, count(*)::int from public.lb_awards where kind = p_kind and target = p_target group by code$a$);
  if position('lb_awards' in f) = 0 then raise exception '_biz_life edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._achv_occ(uuid)'::regprocedure);
  f := replace(f, $a$group by extract(year from night)
$function$$a$, $a$group by extract(year from night)
  union all select 'lb_' || code, month, 1 from public.lb_awards where kind = 'member' and target = p_uid::text
$function$$a$);
  if position('lb_awards' in f) = 0 then raise exception '_achv_occ edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._achv_life(uuid)'::regprocedure);
  f := replace(f, $a$mi.reviewed_at is not null)::int
$function$$a$, $a$mi.reviewed_at is not null)::int
  union all select 'lb_' || code, count(*)::int from public.lb_awards where kind = 'member' and target = p_uid::text group by code
$function$$a$);
  if position('lb_awards' in f) = 0 then raise exception '_achv_life edit did not apply'; end if;
  execute f;
end $mig$;

select cron.schedule('leaderboard-awards', '25 * 1 * *', 'select public._crown_leaderboards()');
