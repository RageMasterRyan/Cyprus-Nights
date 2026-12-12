-- 044: Every badge, for bars, acts and visitors, shows how many times it was earned and when last.
-- Repeatable goals count each time they happen again (another night with 50 check-ins, another night
-- out with 3 bars). Milestones count each multiple (every 100 check-ins, every 5 new bars, every 10 reviews).
-- Acts also get Busy Night / Packed House / Rammed, from verified visits at the bar on their show nights.

create or replace function public._biz_achv_list() returns table (kind text, code text, name text, tier text, goal int)
language sql immutable set search_path = '' as $$
  values
  ('venue','v_busy10','Busy Night','bronze',10), ('venue','v_busy25','Packed House','silver',25), ('venue','v_busy50','Rammed','gold',50),
  ('venue','v_ci100','Hundred Club','bronze',100), ('venue','v_ci250','Crowd Favourite','silver',250), ('venue','v_ci1000','Thousand Nights','gold',1000), ('venue','v_ci2500','Cyprus Classic','legend',2500),
  ('venue','v_rev10','Talked About','bronze',10), ('venue','v_rev50','Word of Mouth','silver',50),
  ('venue','v_fol25','Fan Club','bronze',25), ('venue','v_fol100','Big Following','silver',100),
  ('venue','v_bom','Bar of the Month','gold',1), ('venue','v_bom3','Hall of Fame','legend',3),
  ('act','a_busy10','Busy Night','bronze',10), ('act','a_busy25','Packed House','silver',25), ('act','a_busy50','Rammed','gold',50),
  ('act','a_show10','Full Room','bronze',10), ('act','a_show25','Packed Out','silver',25), ('act','a_show50','Headliner','gold',50),
  ('act','a_week25','Busy Week','bronze',25), ('act','a_week75','Week to Remember','silver',75),
  ('act','a_month100','Month of Gigs','silver',100), ('act','a_month250','On Tour','gold',250),
  ('act','a_att50','Crowd Pleaser','silver',50), ('act','a_att500','Island Famous','legend',500),
  ('act','a_rev10','Talked About','bronze',10), ('act','a_rev50','Word of Mouth','silver',50),
  ('act','a_fol25','Fan Club','bronze',25), ('act','a_fol100','Big Following','silver',100)
$$;

create or replace function public._biz_progress(p_kind text, p_target text) returns table (code text, cur int, goal int)
language plpgsql stable security definer set search_path = '' as $$
declare busy int; ci int; rev int; fol int; bom int; show1 int; wk int; mo int; att int; abusy int;
begin
  select coalesce(max(n),0) into busy from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' group by night) x;
  select count(*) into ci from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin';
  select count(*) into rev from public.biz_points where kind = p_kind and target = p_target and reason = 'review';
  select count(*) into fol from public.biz_points where kind = p_kind and target = p_target and reason = 'follow';
  select count(*) into bom from public.bom_winners where p_kind = 'venue' and venue_id = p_target;
  select coalesce(max(n),0) into show1 from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by event_id) x;
  select coalesce(max(n),0) into wk from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by date_trunc('week', night)) x;
  select coalesce(max(n),0) into mo from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by date_trunc('month', night)) x;
  select count(*) into att from public.biz_points where kind = p_kind and target = p_target and reason = 'attend';
  select coalesce(max(n),0) into abusy from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'attend' group by event_id) x;
  return query select l.code, (case
      when l.code like 'v_busy%' then busy when l.code like 'a_busy%' then abusy when l.code like 'v_ci%' then ci
      when l.code like '%_rev%' then rev when l.code like '%_fol%' then fol when l.code like 'v_bom%' then bom
      when l.code like 'a_show%' then show1 when l.code like 'a_week%' then wk when l.code like 'a_month%' then mo
      when l.code like 'a_att%' then att else 0 end)::int, l.goal
    from public._biz_achv_list() l where l.kind = p_kind;
end $$;
revoke all on function public._biz_progress(text,text) from public, anon, authenticated;

create or replace function public._biz_shop() returns table (kind text, item text, price int, needs_ach text, needs_item text)
language sql immutable set search_path = '' as $$
  values
  ('venue','slot:2',300,null,null), ('venue','slot:3',600,null,'slot:2'), ('venue','slot:4',1000,null,'slot:3'),
  ('act','slot:2',300,null,null), ('act','slot:3',600,null,'slot:2'), ('act','slot:4',1000,null,'slot:3'),
  ('venue','ban:flames',150,'v_busy10',null), ('venue','ban:party',300,'v_busy25',null), ('venue','ban:rammed',600,'v_busy50',null),
  ('venue','ban:hundred',200,'v_ci100',null), ('venue','ban:classic',800,'v_ci1000',null), ('venue','ban:talked',150,'v_rev10',null),
  ('venue','ban:fans',150,'v_fol25',null), ('venue','ban:bom',500,'v_bom',null), ('venue','ban:hall',1500,'v_bom3',null),
  ('act','ban:flames',150,'a_busy10',null), ('act','ban:party',300,'a_busy25',null), ('act','ban:rammed',600,'a_busy50',null),
  ('act','ban:spot',150,'a_show10',null), ('act','ban:head',600,'a_show50',null), ('act','ban:week',200,'a_week25',null),
  ('act','ban:tour',800,'a_month250',null), ('act','ban:crowd',300,'a_att50',null), ('act','ban:famous',1500,'a_att500',null),
  ('act','ban:talked',150,'a_rev10',null), ('act','ban:fans',150,'a_fol25',null)
$$;

-- Business repeats: {code: [times, last date]}
create or replace function public._biz_repeats(p_kind text, p_target text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with l as (select code, goal from public._biz_achv_list() where kind = p_kind),
  bp as (select reason, night, event_id, (created_at at time zone 'Asia/Nicosia')::date dy,
                row_number() over (partition by reason order by created_at, id) rn
         from public.biz_points where kind = p_kind and target = p_target and amount > 0),
  -- goals that can happen again: one row per night / show / week / month with its size
  occ as (
    select 'busy' g, night d, count(*) n from bp where reason = 'checkin' group by night
    union all select 'abusy', max(night), count(*) from bp where reason = 'attend' group by event_id
    union all select 'show', max(night), count(*) from bp where reason = 'going' group by event_id
    union all select 'week', date_trunc('week', night)::date, count(*) from bp where reason = 'going' group by date_trunc('week', night)
    union all select 'month', date_trunc('month', night)::date, count(*) from bp where reason = 'going' group by date_trunc('month', night)),
  rep as (
    select l.code, count(*)::int times, max(o.d) last from l join occ o
      on o.g = case when l.code like 'v_busy%' then 'busy' when l.code like 'a_busy%' then 'abusy' when l.code like 'a_show%' then 'show'
                    when l.code like 'a_week%' then 'week' when l.code like 'a_month%' then 'month' end
     and o.n >= l.goal group by l.code),
  -- milestones: every multiple counts; last = the day the latest multiple was reached
  mil as (
    select l.code, (c.n / l.goal)::int times,
           (select coalesce(b.night, b.dy) from bp b where b.reason = c.reason and b.rn = (c.n / l.goal) * l.goal) last
    from l join (select reason, count(*) n from bp group by reason) c
      on c.reason = case when l.code like 'v_ci%' then 'checkin' when l.code like '%_rev%' then 'review'
                         when l.code like '%_fol%' then 'follow' when l.code like 'a_att%' then 'attend' end
    where c.n >= l.goal),
  bom as (
    select l.code, (w.n / l.goal)::int times,
           (select month from (select month, row_number() over (order by month) r from public.bom_winners where venue_id = p_target) z where z.r = (w.n / l.goal) * l.goal) last
    from l join (select count(*) n from public.bom_winners where p_kind = 'venue' and venue_id = p_target) w on w.n >= l.goal
    where l.code like 'v_bom%')
  select coalesce(jsonb_object_agg(code, jsonb_build_array(times, last)), '{}')
  from (select * from rep union all select * from mil union all select * from bom) x where times > 0 $$;
revoke all on function public._biz_repeats(text,text) from public, anon, authenticated;

-- Visitor repeats: {code: [times, last date]}
create or replace function public._achv_repeats(p_uid uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  with s as (select st.*, v.district from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  firsts as (select venue_id, district, min(night) f from s group by venue_id, district),
  fn as (select f, row_number() over (order by f, venue_id) rn from firsts),
  fd as (select district, f, row_number() over (partition by district order by f, venue_id) rn from firsts),
  nights as (select night, count(distinct venue_id) c from s group by night),
  rw as (select distinct date_trunc('week', night)::date w from s where extract(dow from night) in (5,6,0)),
  runs as (select g, count(*) c, max(w) last from (select w, w - (row_number() over (order by w))::int * 7 g from rw) x group by g),
  reg as (select venue_id, night, row_number() over (partition by venue_id order by night) rn, count(*) over (partition by venue_id) n from s),
  revs as (select (r.created_at at time zone 'Asia/Nicosia')::date d, row_number() over (order by r.created_at) rn
           from public.review_authors ra join public.reviews r on r.id = ra.review_id where ra.user_id = p_uid),
  nrev as (select count(*) n from revs),
  nbar as (select count(*) n from firsts),
  dist as (select count(distinct district) n from public.venues where not test_only and district is not null),
  dmin as (select case when (select count(distinct district) from firsts) >= (select n from dist)
                       then (select min(c) from (select count(*) c from firsts group by district) z) else 0 end k),
  yx as (select extract(year from night) y, max(night) last, count(distinct venue_id) c from s where extract(month from night) = 12 and extract(day from night) between 20 and 26 group by 1),
  ys as (select extract(year from night) y, max(night) last, count(distinct venue_id) c from s where extract(month from night) between 6 and 8 group by 1),
  r(code, times, last) as (
    select 'first_round', count(*)::int, max(night) from s
    union all select x.code, ((select n from nbar) / x.g)::int, (select f from fn where rn = ((select n from nbar) / x.g) * x.g)
      from (values ('bar_hopper',5),('connoisseur',15),('legend',30)) x(code, g)
    union all select x.code, count(*)::int, max(night) from (values ('triple',3),('marathon',5)) x(code, g) join nights on nights.c >= x.g group by x.code
    union all select x.code, coalesce(sum(runs.c / x.g), 0)::int, max(runs.last) filter (where runs.c >= x.g)
      from (values ('weekend_4',4),('weekend_8',8),('weekend_12',12)) x(code, g) left join runs on true group by x.code
    union all select 'local', coalesce(sum(c / 5), 0)::int, (select max(fd.f) from fd join (select district, count(*) c from firsts group by district) z using (district) where z.c >= 5 and fd.rn = (z.c / 5) * 5)
      from (select district, count(*) c from firsts group by district) z
    union all select 'island', (select k from dmin)::int, (select max(f) from fd where rn = (select k from dmin))
    union all select 'regular', coalesce(sum(n / 5) filter (where rn = 1), 0)::int, max(night) filter (where rn = (n / 5) * 5 and n >= 5) from reg
    union all select 'night_owl', count(*)::int, max(night) from s where hour between 1 and 4
    union all select 'sundowner', count(*)::int, max(night) from s where hour between 6 and 17
    union all select 'countdown', count(*)::int, max(night) from s where extract(month from night) = 12 and extract(day from night) = 31
    union all select 'halloween', count(*)::int, max(night) from s where extract(month from night) = 10 and extract(day from night) = 31
    union all select 'valentine', count(*)::int, max(night) from s where extract(month from night) = 2 and extract(day from night) = 14
    union all select 'xmas', count(*)::int, max(last) from yx where c >= 3
    union all select 'summer', count(*)::int, max(last) from ys where c >= 10
    union all select x.code, ((select n from nrev) / x.g)::int, (select d from revs where rn = ((select n from nrev) / x.g) * x.g)
      from (values ('first_verdict',1),('critic',10),('voice',25)) x(code, g))
  select coalesce(jsonb_object_agg(code, jsonb_build_array(times, last)), '{}') from r where times > 0 $$;
revoke all on function public._achv_repeats(uuid) from public, anon, authenticated;

-- Hand the visitor repeats to the passport, the leaderboard and reviews
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public.my_passport()'::regprocedure);
  d := replace(d, $q$'unlocked', coalesce($q$, $q$'repeats', public._achv_repeats(uid),
    'unlocked', coalesce($q$);
  execute d;
  d := pg_get_functiondef('public.leaderboard(text)'::regprocedure);
  d := replace(d, $q$'frame', case when exists$q$, $q$'reps', public._achv_repeats(r.user_id),
                         'frame', case when exists$q$);
  execute d;
  if position('_achv_repeats' in pg_get_functiondef('public.my_passport()'::regprocedure)) = 0
     or position('_achv_repeats' in pg_get_functiondef('public.leaderboard(text)'::regprocedure)) = 0 then raise exception 'edits did not apply'; end if;
end $mig$;

drop function if exists public.review_flair();
create or replace function public.review_flair() returns table (review_id uuid, badge text, badges text[], frame text, earned int, reps jsonb)
language sql stable security definer set search_path = '' as $$
  select r.id,
         case when exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = p.badge) then p.badge end,
         coalesce((select array_agg(b) from unnest(p.badges) b where exists (select 1 from public.achievements a where a.user_id = ra.user_id and a.code = b)), '{}'),
         case when exists (select 1 from public.owned_items o where o.user_id = ra.user_id and o.item = 'frame:' || p.frame) then p.frame end,
         coalesce((select sum(amount) from public.points_ledger l where l.user_id = ra.user_id and l.amount > 0), 0)::int,
         public._achv_repeats(ra.user_id)
  from public.reviews r
  join public.review_authors ra on ra.review_id = r.id
  join public.profiles p on p.id = ra.user_id
  where r.shown_as = 'name' and p.username is not null and (p.badge is not null or p.frame is not null or cardinality(p.badges) > 0);
$$;
revoke all on function public.review_flair() from public;
grant execute on function public.review_flair() to anon, authenticated;
