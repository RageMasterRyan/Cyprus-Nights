-- 186: achievements know what kind of place a visit was (owner, 18 Dec 2026: "it doesn't make sense to get
-- Bar Hopper for eating out").
-- WHY each choice was made, so later sessions keep the same logic:
--  * A "bar" is kind 'bar' OR a hotel tagged 'hotel_bar' (hotel bars are listed under Bars too, see 01_map_data.js).
--  * Achievements whose name or text says "bar" (count different bars, bars in a night, bars in a district,
--    The Regular, Many Hats, Grand Tour, Island Hopper, Christmas Crawl, Summer Season) count bars only.
--  * Achievements about going out at all (verified stays, weekends, streaks, holidays, birthday, friends,
--    first-ever visit, Old Haunt, Trailblazer) count every kind of place: a night at a taverna is still a night out.
--  * Each other kind gets its own ladder: tavernas, restaurants, cafés, show venues (theatres, halls), hotels,
--    plus Mix It Up (4 kinds), Dinner and Drinks (eat then a bar the same night, repeatable) and two monthly ones.
--  * Points come from the tier as before (_achv_points), so no points table needs editing.
--  * Nothing already unlocked is taken away (at the time only one stamp existed, at a bar).

create or replace function public._is_bar(p_kind text, p_tags text[]) returns boolean
language sql immutable set search_path to '' as $$ select p_kind = 'bar' or 'hotel_bar' = any(coalesce(p_tags, '{}')) $$;

create or replace function public._achv_def()
 returns table(code text, name text, tier text, goal integer, period text, metric text)
 language sql immutable set search_path to ''
as $function$
  values
  ('triple','Triple Threat','silver',3,'night','bars_night'), ('marathon','Marathon Night','gold',5,'night','bars_night'),
  ('m_visits4','Out and About','bronze',4,'month','visits'), ('m_visits12','Big Month','silver',12,'month','visits'), ('m_visits20','Party Month','gold',20,'month','visits'),
  ('m_new3','Explorer','bronze',3,'month','newbars'), ('m_new8','Trailfinder','silver',8,'month','newbars'),
  ('m_weekends','Every Weekend','silver',4,'month','weekends'),
  ('m_shows3','Gig-goer','bronze',3,'month','shows'), ('m_shows8','Music Lover','silver',8,'month','shows'),
  ('m_rev3','Critic of the Month','bronze',3,'month','reviews'), ('m_rev10','Prolific Critic','silver',10,'month','reviews'),
  ('many_hats','Many Hats','gold',3,'month','hats'), ('grand_tour','Grand Tour','legend',5,'week','tour'),
  ('xmas','Christmas Crawl','silver',3,'year','xmas'), ('countdown','Countdown','gold',1,'year','nye'),
  ('valentine','Valentine’s Night','bronze',1,'year','valentine'), ('halloween','Halloween Haunt','bronze',1,'year','halloween'),
  ('summer','Summer Season','gold',10,'year','summer'), ('epiphany','Epiphany Night','silver',1,'year','epiphany'), ('birthday','Birthday Night','silver',1,'year','birthday'),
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
  ('stayed_while','Stayed a While','silver',1,'life','stay90'), ('l_stay90_10','In No Rush','gold',10,'life','stay90'),
  ('settled_in','Settled In','gold',1,'life','stay180'), ('l_stay180_10','Closing Time Crew','legend',10,'life','stay180'),
  ('m_stay90_3','Long Nights','silver',3,'month','stay90'),
  ('trailblazer','Trailblazer','silver',1,'life','trail'), ('mission_master','Mission Master','gold',4,'life','missions'), ('seven_nights','Seven Nights','silver',7,'life','dows'), ('old_haunt','Old Haunt','gold',1,'life','anniv'), ('first_word','First Word','silver',3,'life','firstword'), ('groupie','Groupie','gold',3,'month','groupie'),
  ('lb_m10','Top Ten','silver',1,'month','lb_m10'), ('lb_m3','On the Podium','gold',1,'month','lb_m3'), ('lb_m1','Number One','legend',1,'month','lb_m1'),
  ('first_friend','Plus One','bronze',1,'life','friends'), ('l_friends10','The Crew','silver',10,'life','friends'), ('l_friends25','Social Butterfly','gold',25,'life','friends'),
  ('with_friends','Out with Friends','bronze',1,'life','frnights'), ('l_frnights10','Squad Goals','silver',10,'life','frnights'), ('l_frnights50','Always In','gold',50,'life','frnights'),
  ('m_frnights4','Friends Month','silver',4,'month','frnights'),
  ('l_lb_m10','Leaderboard Regular','gold',6,'life','lb_m10'), ('l_lb_m1','Hall of Legends','legend',3,'life','lb_m1'), ('loyal_fan','Loyal Fan','silver',1,'life','fol1y'), ('ride_or_die','Ride or Die','gold',1,'life','fol3y'), ('kick_off','Kick-Off','bronze',1,'life','matches'), ('l_match10','Matchday Regular','silver',10,'life','matches'),
      ('l_match50','Terrace Legend','gold',50,'life','matches'), ('l_match150','Ultra','legend',150,'life','matches'),
      ('all_rounder','All-Rounder','silver',3,'life','match_sports'), ('true_colours','True Colours','gold',10,'life','team_loyal'),
      ('away_days','Away Days','silver',5,'life','match_bars'), ('fight_night','Fight Night','bronze',1,'life','fights'),
      ('oche','On the Oche','silver',3,'life','darts'), ('m_match4','Match Month','bronze',4,'month','matches'),
      ('m_match10','Can’t Miss a Game','silver',10,'month','matches'), ('hat_trick','Hat-Trick','gold',3,'night','match_night'),
      ('boxing_day','Boxing Day Football','silver',1,'year','boxing_day'),
  -- new in 186: one ladder per kind of place
  ('tav1','Meze Night','bronze',1,'life','tavernas'), ('tav10','Taverna Trail','silver',10,'life','tavernas'),
  ('tav25','Meze Master','gold',25,'life','tavernas'), ('tav50','Village Table','legend',50,'life','tavernas'),
  ('rest5','Foodie','bronze',5,'life','restaurants'), ('rest15','Taste Explorer','silver',15,'life','restaurants'),
  ('rest40','Gourmet','gold',40,'life','restaurants'), ('rest100','Island Palate','legend',100,'life','restaurants'),
  ('cafe3','Coffee Run','bronze',3,'life','cafes'), ('cafe10','Café Hopper','silver',10,'life','cafes'),
  ('cafe25','Frappé Fanatic','gold',25,'life','cafes'), ('cafe60','Bean Counter','legend',60,'life','cafes'),
  ('stage1','Opening Night','bronze',1,'life','stages'), ('stage5','Culture Vulture','silver',5,'life','stages'), ('stage15','Stage Door','gold',15,'life','stages'),
  ('hotel3','Resort Life','bronze',3,'life','hotels'),
  ('mix_it_up','Mix It Up','silver',4,'life','kinds'),
  ('dinner_drinks','Dinner and Drinks','bronze',1,'night','dinner_drinks'),
  ('m_eat4','Eating Out','bronze',4,'month','eats'), ('m_cafe4','Coffee Month','bronze',4,'month','cafe_visits')
$function$;

create or replace function public._achv_life(p_uid uuid)
 returns table(metric text, n integer)
 language sql stable security definer set search_path to ''
as $function$
  with s as (select st.*, v.district, v.kind, public._is_bar(v.kind, v.tags) is_bar from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  b as (select * from s where is_bar),
  realw as (select distinct date_trunc('week', night)::date w from s where extract(dow from night) in (5,6,0)),
  allw as (select w, true r from realw union select used_week, false from public.streak_freezes f
           where f.user_id = p_uid and f.used_week is not null and f.used_week not in (select w from realw)),
  runs as (select count(*) filter (where r) c from (select w, r, w - (row_number() over (order by w))::int * 7 g from allw) x group by g),
  sv as (select e.venue_id, e.event_date night, e.act_ids from public.visits v join public.events e on e.venue_id = v.venue_id
           and e.cancelled_at is null and cardinality(e.act_ids) > 0
           where v.user_id = p_uid and v.confirmed_at is not null and public._stay_covers_show(v, e)),
  sa as (select sv.night, a.act from sv cross join unnest(sv.act_ids) a(act))
  select 'visits', (select count(*) from s)::int
  union all select 'bars', (select count(distinct venue_id) from b)::int
  union all select 'local', coalesce((select max(c) from (select count(distinct venue_id) c from b group by district) x), 0)::int
  union all select 'districts', (select count(distinct district) from b)::int
  union all select 'regular', coalesce((select max(c) from (select count(distinct night) c from b group by venue_id) x), 0)::int
  union all select 'streak', coalesce((select max(c) from runs), 0)::int
  union all select 'shows', (select count(*) from (select distinct venue_id, night from sv) x)::int
  union all select 'superfan', coalesce((select max(c) from (select count(distinct night) c from sa group by act) x), 0)::int
  union all select 'genres', (select count(distinct t) from sa join public.acts ac on ac.id = sa.act cross join unnest(ac.tags) t
              where t in ('rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute'))::int
  union all select 'reviews', (select count(*) from public.review_authors ra where ra.user_id = p_uid)::int
  union all select 'stay90', (select count(*) from public.review_authors ra join public.reviews r on r.id = ra.review_id
              where ra.user_id = p_uid and r.visit_auto and r.visit_minutes >= 90)::int
  union all select 'stay180', (select count(*) from public.review_authors ra join public.reviews r on r.id = ra.review_id
              where ra.user_id = p_uid and r.visit_auto and r.visit_minutes >= 180)::int
  union all select 'trail', (select count(*) from s where not exists (select 1 from public.stamps o where o.venue_id = s.venue_id and o.created_at < s.created_at))::int
  union all select 'missions', (select count(*) from public.missions mi where mi.user_id = p_uid and mi.visited_at is not null and mi.reviewed_at is not null)::int
  union all select 'friends', (select count(*) from public.member_follows mf where mf.follower = p_uid)::int
  union all select 'frnights', (select count(distinct s.night) from s where exists (select 1 from public.stamps o join public.member_follows mf on mf.follower = p_uid and mf.followee = o.user_id
              where o.venue_id = s.venue_id and o.night = s.night))::int
  union all select 'dows', (select count(distinct extract(dow from night)) from s)::int
  union all select 'anniv', (select count(*) from (select venue_id from s group by venue_id having max(night) - min(night) >= 365) x)::int
  union all select 'firstword', (select count(*) from public.review_authors ra join public.reviews r on r.id = ra.review_id
              where ra.user_id = p_uid and not exists (select 1 from public.reviews o where o.kind = r.kind and o.target_id = r.target_id and o.created_at < r.created_at))::int
  union all select 'fol1y', (select count(*) from public.follows fo where fo.user_id = p_uid and fo.created_at <= now() - interval '365 days')::int
  union all select 'fol3y', (select count(*) from public.follows fo where fo.user_id = p_uid and fo.created_at <= now() - interval '1095 days')::int
  union all select 'tavernas', (select count(distinct venue_id) from s where kind = 'taverna')::int
  union all select 'restaurants', (select count(distinct venue_id) from s where kind = 'restaurant')::int
  union all select 'cafes', (select count(distinct venue_id) from s where kind = 'cafe')::int
  union all select 'stages', (select count(distinct venue_id) from s where kind = 'event_venue')::int
  union all select 'hotels', (select count(distinct venue_id) from s where kind = 'hotel')::int
  union all select 'kinds', (select count(distinct case when kind = 'hotel' and is_bar then 'bar' else kind end) from s)::int
  union all select 'lb_' || code, count(*)::int from public.lb_awards where kind = 'member' and target = p_uid::text group by code
  union all select m.metric, m.n from public._match_life(p_uid) m
$function$;

create or replace function public._achv_occ(p_uid uuid)
 returns table(metric text, d date, n integer)
 language sql stable security definer set search_path to ''
as $function$
  with s as (select st.*, v.district, v.kind, public._is_bar(v.kind, v.tags) is_bar from public.stamps st join public.venues v on v.id = st.venue_id where st.user_id = p_uid),
  b as (select * from s where is_bar),
  firsts as (select venue_id, min(night) f from b group by venue_id),
  vs as (select e.venue_id, e.event_date night, e.act_ids from public.visits v join public.events e on e.venue_id = v.venue_id
           and e.cancelled_at is null and cardinality(e.act_ids) > 0
           where v.user_id = p_uid and v.confirmed_at is not null and public._stay_covers_show(v, e)),
  sh as (select distinct venue_id, night from vs),
  rv as (select (r.created_at at time zone 'Asia/Nicosia')::date d from public.review_authors ra join public.reviews r on r.id = ra.review_id where ra.user_id = p_uid)
  select 'bars_night', night, count(distinct venue_id)::int from b group by night
  union all select 'early', night, count(*)::int from s where hour between 6 and 17 group by night
  union all select 'owl', night, count(*)::int from s where hour between 1 and 4 group by night
  union all select 'visits', date_trunc('month', night)::date, count(*)::int from s group by 2
  union all select 'newbars', date_trunc('month', f)::date, count(*)::int from firsts group by 2
  union all select 'weekends', date_trunc('month', night)::date, count(distinct date_trunc('week', night))::int from s where extract(dow from night) in (5,6,0) group by 2
  union all select 'shows', date_trunc('month', night)::date, count(*)::int from sh group by 2
  union all select 'reviews', date_trunc('month', d)::date, count(*)::int from rv group by 2
  union all select 'stay90', date_trunc('month', (r.created_at at time zone 'Asia/Nicosia'))::date, count(*)::int
    from public.review_authors ra join public.reviews r on r.id = ra.review_id
    where ra.user_id = p_uid and r.visit_auto and r.visit_minutes >= 90 group by 2
  union all select 'hats', mo, count(*)::int from (select venue_id, date_trunc('month', night)::date mo from b group by 1, 2 having count(distinct night) >= 3) x group by mo
  union all select 'tour', date_trunc('week', night)::date, count(distinct district)::int from b where extract(dow from night) in (5,6,0) group by 2
  union all select 'xmas', max(night), count(distinct venue_id)::int from b where extract(month from night) = 12 and extract(day from night) between 20 and 26 group by extract(year from night)
  union all select 'nye', max(night), count(*)::int from s where extract(month from night) = 12 and extract(day from night) = 31 group by extract(year from night)
  union all select 'valentine', max(night), count(*)::int from s where extract(month from night) = 2 and extract(day from night) = 14 group by extract(year from night)
  union all select 'halloween', max(night), count(*)::int from s where extract(month from night) = 10 and extract(day from night) = 31 group by extract(year from night)
  union all select 'epiphany', max(night), count(*)::int from s where extract(month from night) = 1 and extract(day from night) = 6 group by extract(year from night)
  union all select 'birthday', max(s.night), count(*)::int from s join public.demographics dm on dm.user_id = p_uid and dm.birth_date is not null
    where extract(month from s.night) = extract(month from dm.birth_date)
      and (extract(day from s.night) = extract(day from dm.birth_date)
        or (extract(month from dm.birth_date) = 2 and extract(day from dm.birth_date) = 29 and extract(day from s.night) = 28
            and extract(day from (date_trunc('year', s.night) + interval '1 month 28 days')) <> 29))
    group by extract(year from s.night)
  union all select 'summer', max(night), count(distinct venue_id)::int from b where extract(month from night) between 6 and 8 group by extract(year from night)
  union all select 'groupie', mo, max(c)::int from (select a.act, date_trunc('month', sv.night)::date mo, count(distinct sv.venue_id) c
      from vs sv cross join unnest(sv.act_ids) a(act) group by 1, 2) x group by mo
  union all select 'lb_' || code, month, 1 from public.lb_awards where kind = 'member' and target = p_uid::text
  union all select 'frnights', date_trunc('month', s.night)::date, count(distinct s.night)::int from s
    where exists (select 1 from public.stamps o join public.member_follows mf on mf.follower = p_uid and mf.followee = o.user_id where o.venue_id = s.venue_id and o.night = s.night)
    group by 2
  -- Dinner and Drinks: a restaurant or taverna, then a bar, the same night (the bar stamp at or after the meal)
  union all select 'dinner_drinks', e.night, 1 from s e where e.kind in ('restaurant','taverna')
    and exists (select 1 from b where b.night = e.night and b.created_at >= e.created_at) group by e.night
  union all select 'eats', date_trunc('month', night)::date, count(*)::int from s where kind in ('restaurant','taverna') group by 2
  union all select 'cafe_visits', date_trunc('month', night)::date, count(*)::int from s where kind = 'cafe' group by 2
  union all select m.metric, m.d, m.n from public._match_occ(p_uid) m
$function$;

-- Weekly missions say "a bar", so they now pick bars (and hotel bars) only.
create or replace function public._pick_mission(p_uid uuid, p_skip text default null::text)
 returns text language plpgsql security definer set search_path to ''
as $function$ declare likes text[]; dislikes text[]; refs text[]; v text; begin
  select coalesce(like_districts,'{}'), coalesce(dislike_districts,'{}'), coalesce(refuses,'{}') into likes, dislikes, refs from public.profiles where id = p_uid;
  likes := coalesce(likes,'{}'); dislikes := coalesce(dislikes,'{}'); refs := coalesce(refs,'{}');
  select x.id into v from public.venues x where not x.test_only and not coalesce(x.hidden, false) and public._is_bar(x.kind, x.tags)
    and coalesce(x.website,'') <> '' and x.claimed_by is distinct from p_uid and (p_skip is null or x.id <> p_skip)
    and not (x.district = any(dislikes)) and (cardinality(likes) = 0 or x.district = any(likes)) and not (coalesce(x.tags,'{}') && refs)
  order by (exists (select 1 from public.stamps st where st.user_id = p_uid and st.venue_id = x.id)), random() limit 1;
  return v; end $function$;

create or replace function public.mission_choices()
 returns jsonb language plpgsql security definer set search_path to ''
as $function$ declare uid uuid := (select auth.uid()); wk date := public._cy_week(); m public.missions; likes text[]; dislikes text[]; refs text[]; opts text[]; begin
  if uid is null then raise exception 'not_signed_in'; end if;
  perform 1 from public.profiles where id = uid for update;
  select * into m from public.missions where user_id = uid and week = wk for update;
  if not found then raise exception 'no_mission'; end if;
  if m.visited_at is not null then raise exception 'already_visited'; end if;
  select coalesce(like_districts,'{}'), coalesce(dislike_districts,'{}'), coalesce(refuses,'{}') into likes, dislikes, refs from public.profiles where id = uid;
  select array_agg(id) into opts from (select x.id from public.venues x where not x.test_only and not coalesce(x.hidden, false) and public._is_bar(x.kind, x.tags)
    and coalesce(x.website,'') <> '' and x.claimed_by is distinct from uid and x.id <> m.venue_id
    and not (x.district = any(dislikes)) and (cardinality(likes) = 0 or x.district = any(likes)) and not (coalesce(x.tags,'{}') && refs)
    order by (exists (select 1 from public.stamps st where st.user_id = uid and st.venue_id = x.id)), random() limit 3) c;
  if coalesce(cardinality(opts), 0) = 0 then raise exception 'nothing_else'; end if;
  perform public._spend(uid, 15, 'mission_pick:' || wk);
  update public.missions set options = opts where user_id = uid and week = wk returning * into m;
  return public._mission_json(m); end $function$;
