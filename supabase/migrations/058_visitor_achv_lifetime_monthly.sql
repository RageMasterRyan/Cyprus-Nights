-- 058: Visitor achievements in two kinds, like bars and acts: Monthly ones (per night, per month, or per year for
-- seasonal ones) can be earned again and again; Lifetime ones are earned once. A "show" needs an act on it.
-- Acts also get fan achievements: people who came back to their shows.
create or replace function public._achv_def()
 returns table(code text, name text, tier text, goal integer, period text, metric text)
 language sql immutable set search_path to '' as $function$
  values
  ('triple','Triple Threat','silver',3,'night','bars_night'), ('marathon','Marathon Night','gold',5,'night','bars_night'),
  ('sundowner','Sundowner','bronze',1,'night','early'), ('night_owl','Night Owl','bronze',1,'night','owl'),
  ('m_visits4','Out and About','bronze',4,'month','visits'), ('m_visits12','Big Month','silver',12,'month','visits'), ('m_visits20','Party Month','gold',20,'month','visits'),
  ('m_new3','Explorer','bronze',3,'month','newbars'), ('m_new8','Trailfinder','silver',8,'month','newbars'),
  ('m_weekends','Every Weekend','silver',4,'month','weekends'),
  ('m_shows3','Gig-goer','bronze',3,'month','shows'), ('m_shows8','Music Lover','silver',8,'month','shows'),
  ('m_rev3','Critic of the Month','bronze',3,'month','reviews'), ('m_rev10','Prolific Critic','silver',10,'month','reviews'),
  ('many_hats','Many Hats','gold',3,'month','hats'), ('grand_tour','Grand Tour','legend',5,'week','tour'),
  ('xmas','Christmas Crawl','silver',3,'year','xmas'), ('countdown','Countdown','gold',1,'year','nye'),
  ('valentine','Valentine’s Night','bronze',1,'year','valentine'), ('halloween','Halloween Haunt','bronze',1,'year','halloween'),
  ('summer','Summer Season','gold',10,'year','summer'),
  ('first_round','First Round','bronze',1,'life','visits'), ('l_visits25','Familiar Face','silver',25,'life','visits'),
  ('l_visits100','Night Life','gold',100,'life','visits'), ('l_visits500','Living the Dream','legend',500,'life','visits'),
  ('bar_hopper','Bar Hopper','bronze',10,'life','bars'), ('connoisseur','Connoisseur','silver',25,'life','bars'),
  ('legend','Legend of the Night','gold',50,'life','bars'), ('l_bars100','Been Everywhere','legend',100,'life','bars'),
  ('local','Local Hero','silver',10,'life','local'), ('l_local25','District Royalty','gold',25,'life','local'), ('island','Island Hopper','legend',5,'life','districts'),
  ('regular','The Regular','silver',10,'life','regular'), ('l_regular50','Part of the Furniture','gold',50,'life','regular'),
  ('weekend_4','Weekend Warrior','silver',4,'life','streak'), ('weekend_12','Season Ticket','gold',12,'life','streak'), ('weekend_26','Half a Year of Weekends','legend',26,'life','streak'),
  ('l_shows10','Live Music Fan','bronze',10,'life','shows'), ('l_shows50','Front Row','silver',50,'life','shows'), ('l_shows200','Gig Legend','gold',200,'life','shows'),
  ('superfan','Superfan','gold',5,'life','superfan'), ('l_superfan20','Ultimate Fan','legend',20,'life','superfan'),
  ('genre_explorer','Genre Explorer','silver',5,'life','genres'), ('l_genres10','Eclectic Ears','gold',10,'life','genres'),
  ('first_verdict','First Verdict','bronze',1,'life','reviews'), ('critic','Trusted Critic','silver',10,'life','reviews'),
  ('voice','Voice of the Night','gold',25,'life','reviews'), ('l_rev100','Island Critic','legend',100,'life','reviews'),
  ('trailblazer','Trailblazer','silver',1,'life','trail'), ('mission_master','Mission Master','gold',4,'life','missions')
$function$;

create or replace function public._achv_points(p_code text) returns integer
 language sql immutable set search_path to '' as $$
  select coalesce((select case tier when 'bronze' then 10 when 'silver' then 25 when 'gold' then 50 when 'legend' then 100 end
                   from public._achv_def() where code = p_code), 0) $$;

-- Every occasion a repeatable goal is counted on (a night, a weekend, a month or a year)
create or replace function public._achv_occ(p_uid uuid)
 returns table(metric text, d date, n integer)
 language sql stable security definer set search_path to '' as $function$
  with s as (select st.*, v.district from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  firsts as (select venue_id, min(night) f from s group by venue_id),
  sh as (select distinct sv.venue_id, sv.night from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night
           and e.cancelled_at is null and cardinality(e.act_ids) > 0),
  rv as (select (r.created_at at time zone 'Asia/Nicosia')::date d from public.review_authors ra join public.reviews r on r.id = ra.review_id where ra.user_id = p_uid)
  select 'bars_night', night, count(distinct venue_id)::int from s group by night
  union all select 'early', night, count(*)::int from s where hour between 6 and 17 group by night
  union all select 'owl', night, count(*)::int from s where hour between 1 and 4 group by night
  union all select 'visits', date_trunc('month', night)::date, count(*)::int from s group by 2
  union all select 'newbars', date_trunc('month', f)::date, count(*)::int from firsts group by 2
  union all select 'weekends', date_trunc('month', night)::date, count(distinct date_trunc('week', night))::int from s where extract(dow from night) in (5,6,0) group by 2
  union all select 'shows', date_trunc('month', night)::date, count(*)::int from sh group by 2
  union all select 'reviews', date_trunc('month', d)::date, count(*)::int from rv group by 2
  union all select 'hats', mo, count(*)::int from (select venue_id, date_trunc('month', night)::date mo from s group by 1, 2 having count(distinct night) >= 3) x group by mo
  union all select 'tour', date_trunc('week', night)::date, count(distinct district)::int from s where extract(dow from night) in (5,6,0) group by 2
  union all select 'xmas', max(night), count(distinct venue_id)::int from s where extract(month from night) = 12 and extract(day from night) between 20 and 26 group by extract(year from night)
  union all select 'nye', max(night), count(*)::int from s where extract(month from night) = 12 and extract(day from night) = 31 group by extract(year from night)
  union all select 'valentine', max(night), count(*)::int from s where extract(month from night) = 2 and extract(day from night) = 14 group by extract(year from night)
  union all select 'halloween', max(night), count(*)::int from s where extract(month from night) = 10 and extract(day from night) = 31 group by extract(year from night)
  union all select 'summer', max(night), count(distinct venue_id)::int from s where extract(month from night) between 6 and 8 group by extract(year from night)
$function$;

-- Lifetime totals
create or replace function public._achv_life(p_uid uuid)
 returns table(metric text, n integer)
 language sql stable security definer set search_path to '' as $function$
  with s as (select st.*, v.district from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  realw as (select distinct date_trunc('week', night)::date w from s where extract(dow from night) in (5,6,0)),
  allw as (select w, true r from realw union select used_week, false from public.streak_freezes f
           where f.user_id = p_uid and f.used_week is not null and f.used_week not in (select w from realw)),
  runs as (select count(*) filter (where r) c from (select w, r, w - (row_number() over (order by w))::int * 7 g from allw) x group by g),
  sa as (select sv.night, a.act from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night
           and e.cancelled_at is null cross join unnest(e.act_ids) a(act))
  select 'visits', (select count(*) from s)::int
  union all select 'bars', (select count(distinct venue_id) from s)::int
  union all select 'local', coalesce((select max(c) from (select count(distinct venue_id) c from s group by district) x), 0)::int
  union all select 'districts', (select count(distinct district) from s)::int
  union all select 'regular', coalesce((select max(c) from (select count(distinct night) c from s group by venue_id) x), 0)::int
  union all select 'streak', coalesce((select max(c) from runs), 0)::int
  union all select 'shows', (select count(*) from (select distinct venue_id, night from s sv where exists (select 1 from public.events e where e.venue_id = sv.venue_id
              and e.event_date = sv.night and e.cancelled_at is null and cardinality(e.act_ids) > 0)) x)::int
  union all select 'superfan', coalesce((select max(c) from (select count(distinct night) c from sa group by act) x), 0)::int
  union all select 'genres', (select count(distinct t) from sa join public.acts ac on ac.id = sa.act cross join unnest(ac.tags) t
              where t in ('rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute'))::int
  union all select 'reviews', (select count(*) from public.review_authors ra where ra.user_id = p_uid)::int
  union all select 'trail', (select count(*) from s where not exists (select 1 from public.stamps o where o.venue_id = s.venue_id and o.created_at < s.created_at))::int
  union all select 'missions', (select count(*) from public.missions mi where mi.user_id = p_uid and mi.visited_at is not null and mi.reviewed_at is not null)::int
$function$;

create or replace function public._achv_progress(p_uid uuid)
 returns table(code text, name text, cur integer, target integer)
 language sql stable security definer set search_path to '' as $function$
  with o as (select metric, max(n) n from public._achv_occ(p_uid) group by metric),
       li as (select metric, n from public._achv_life(p_uid))
  select l.code, l.name, least(coalesce(case when l.period = 'life' then li.n else o.n end, 0), l.goal)::int, l.goal
  from public._achv_def() l left join o on o.metric = l.metric left join li on li.metric = l.metric $function$;

create or replace function public._achv_repeats(p_uid uuid)
 returns jsonb language sql stable security definer set search_path to '' as $function$
  select coalesce(jsonb_object_agg(code, jsonb_build_array(times, last)), '{}') from (
    select l.code, count(*)::int times, max(o.d) last
    from public._achv_def() l join public._achv_occ(p_uid) o on o.metric = l.metric and o.n >= l.goal
    where l.period <> 'life' group by l.code) x $function$;

revoke all on function public._achv_occ(uuid) from public, anon, authenticated;
revoke all on function public._achv_life(uuid) from public, anon, authenticated;
revoke all on function public._achv_progress(uuid) from public, anon, authenticated;
revoke all on function public._achv_repeats(uuid) from public, anon, authenticated;

-- Acts: fans who come back. Monthly: people who saw 2+ of your shows that month. Lifetime: superfans (5+ show nights).
do $mig$
declare d text := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
begin
  d := replace(d, $a$  ('act','am_gig4'$a$, $a$  ('act','am_fans5','Repeat Crowd','bronze',5,'month','fans'), ('act','am_fans20','Loyal Crowd','silver',20,'month','fans'),
  ('act','am_gig4'$a$);
  d := replace(d, $a$  ('act','al_gig10'$a$, $a$  ('act','al_super10','Fan Base','silver',10,'life','superfans'), ('act','al_super50','Cult Following','gold',50,'life','superfans'), ('act','al_super250','Island Phenomenon','legend',250,'life','superfans'),
  ('act','al_gig10'$a$);
  if position('am_fans5' in d) = 0 or position('al_super10' in d) = 0 then raise exception 'def edit did not apply'; end if;
  execute d;
  d := pg_get_functiondef('public._biz_occ(text,text)'::regprocedure);
  d := replace(d, $a$  union all select 'bom', month$a$, $a$  union all select 'fans', mo, count(*)::int from (select split_part(b.ref, ':', 1) u, date_trunc('month', b.night)::date mo
       from public.biz_points b where p_kind = 'act' and b.kind = 'act' and b.target = p_target and b.reason = 'attend'
       group by 1, 2 having count(distinct b.event_id) >= 2) x group by mo
  union all select 'bom', month$a$);
  if position('''fans''' in d) = 0 then raise exception 'occ edit did not apply'; end if;
  execute d;
  d := pg_get_functiondef('public._biz_life(text,text)'::regprocedure);
  d := replace(d, $a$  union all select 'bom', count(*)$a$, $a$  union all select 'superfans', count(*)::int from (select split_part(b.ref, ':', 1) u from public.biz_points b
       where p_kind = 'act' and b.kind = 'act' and b.target = p_target and b.reason = 'attend' group by 1 having count(distinct b.event_id) >= 5) x
  union all select 'bom', count(*)$a$);
  if position('superfans' in d) = 0 then raise exception 'life edit did not apply'; end if;
  execute d;
end $mig$;

-- Friday streak reminders name the new streak goals (4, 12, 26 weekends)
do $mig$
declare d text := pg_get_functiondef('public._streak_reminders()'::regprocedure);
begin
  d := replace(d, $a$(values (4,'weekend_4','Weekend Warrior'), (8,'weekend_8','Never Miss a Weekend'), (12,'weekend_12','Season Ticket'))$a$,
                  $a$(values (4,'weekend_4','Weekend Warrior'), (12,'weekend_12','Season Ticket'), (26,'weekend_26','Half a Year of Weekends'))$a$);
  if position('weekend_26' in d) = 0 then raise exception 'not applied'; end if;
  execute d;
end $mig$;
