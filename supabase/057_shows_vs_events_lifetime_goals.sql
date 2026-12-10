-- 057: A show needs an act on it; anything else (quiz, pool night...) is an event. Bars get a monthly "Full Calendar"
-- for 8 events of any kind. Lifetime goals raised: Regulars 100/500/1,000, followers up to 1,000, Bar of the Month
-- wins 3/10/25 (Hall of Fame is 10).
create or replace function public._biz_achv_def()
 returns table(kind text, code text, name text, tier text, goal integer, period text, metric text)
 language sql immutable set search_path to '' as $function$
  values
  ('venue','v_busy10','Busy Night','bronze',10,'night','night_ci'), ('venue','v_busy25','Packed House','silver',25,'night','night_ci'), ('venue','v_busy50','Rammed','gold',50,'night','night_ci'),
  ('venue','vm_ci100','Good Month','bronze',100,'month','ci'), ('venue','vm_ci300','Great Month','silver',300,'month','ci'), ('venue','vm_ci1000','Massive Month','gold',1000,'month','ci'), ('venue','vm_ci1500','Month of Legends','legend',1500,'month','ci'),
  ('venue','v_reg10','Local Crowd','bronze',10,'month','reg'), ('venue','v_reg25','Familiar Faces','silver',25,'month','reg'), ('venue','v_reg50','Home From Home','gold',50,'month','reg'), ('venue','v_reg100','Local Institution','legend',100,'month','reg'),
  ('venue','vm_rev5','Buzzing','bronze',5,'month','rev'), ('venue','vm_rev20','Talk of the Town','silver',20,'month','rev'),
  ('venue','vm_fol10','Rising Star','bronze',10,'month','fol'), ('venue','vm_fol50','Trending','silver',50,'month','fol'),
  ('venue','vm_host8','Full Calendar','bronze',8,'month','evt'), ('venue','vm_show8','Live Every Weekend','silver',8,'month','host'), ('venue','vm_host20','A Show Every Night','gold',20,'month','host'),
  ('venue','v_bom','Bar of the Month','gold',1,'month','bom'),
  ('venue','v_ci100','Hundred Club','bronze',100,'life','ci'), ('venue','v_ci1000','Thousand Nights','silver',1000,'life','ci'), ('venue','v_ci5000','Island Landmark','gold',5000,'life','ci'), ('venue','v_ci10000','Cyprus Classic','legend',10000,'life','ci'),
  ('venue','vl_reg100','Loyal Following','silver',100,'life','reg'), ('venue','vl_reg500','Community Hub','gold',500,'life','reg'), ('venue','vl_reg1000','Island Home','legend',1000,'life','reg'),
  ('venue','v_rev10','Talked About','bronze',10,'life','rev'), ('venue','v_rev50','Word of Mouth','silver',50,'life','rev'), ('venue','v_rev250','Much Loved','gold',250,'life','rev'),
  ('venue','v_fol25','Fan Club','bronze',25,'life','fol'), ('venue','v_fol100','Big Following','silver',100,'life','fol'), ('venue','v_fol500','Island Favourite','gold',500,'life','fol'), ('venue','v_fol1000','Island Icon','legend',1000,'life','fol'),
  ('venue','vl_host25','The Stage Is Set','bronze',25,'life','host'), ('venue','vl_host100','Live Music Venue','silver',100,'life','host'), ('venue','vl_host500','Island Stage','gold',500,'life','host'),
  ('venue','v_bom3','Repeat Winner','silver',3,'life','bom'), ('venue','v_bom10','Hall of Fame','gold',10,'life','bom'), ('venue','v_bom25','Island Royalty','legend',25,'life','bom'),
  ('act','a_busy10','Busy Night','bronze',10,'night','show_att'), ('act','a_busy25','Packed House','silver',25,'night','show_att'), ('act','a_busy50','Rammed','gold',50,'night','show_att'),
  ('act','a_show10','Full Room','bronze',10,'night','show_going'), ('act','a_show25','Packed Out','silver',25,'night','show_going'), ('act','a_show50','Headliner','gold',50,'night','show_going'),
  ('act','am_going25','Busy Month','bronze',25,'month','going'), ('act','a_month100','Month of Gigs','silver',100,'month','going'), ('act','a_month250','On Tour','gold',250,'month','going'),
  ('act','am_att50','Big Month','silver',50,'month','att'),
  ('act','am_rev5','Buzzing','bronze',5,'month','rev'), ('act','am_rev20','Talk of the Town','silver',20,'month','rev'),
  ('act','am_fol10','Rising Star','bronze',10,'month','fol'), ('act','am_fol50','Trending','silver',50,'month','fol'),
  ('act','am_gig4','Weekly Slot','bronze',4,'month','gig'), ('act','am_gig12','Gigging Machine','silver',12,'month','gig'),
  ('act','a_att50','Crowd Pleaser','bronze',100,'life','att'), ('act','a_att500','Island Famous','gold',500,'life','att'), ('act','a_att2000','Living Legend','legend',2000,'life','att'),
  ('act','a_rev10','Talked About','bronze',10,'life','rev'), ('act','a_rev50','Word of Mouth','silver',50,'life','rev'), ('act','a_rev250','Much Loved','gold',250,'life','rev'),
  ('act','a_fol25','Fan Club','bronze',25,'life','fol'), ('act','a_fol100','Big Following','silver',100,'life','fol'), ('act','a_fol500','Island Favourite','gold',500,'life','fol'), ('act','a_fol1000','Island Icon','legend',1000,'life','fol'),
  ('act','al_gig10','On the Circuit','bronze',10,'life','gig'), ('act','al_gig50','Seasoned Pro','silver',50,'life','gig'), ('act','al_gig200','Island Veteran','gold',200,'life','gig')
$function$;

create or replace function public._biz_occ(p_kind text, p_target text)
 returns table(metric text, d date, n integer)
 language sql stable security definer set search_path to '' as $function$
  with bp as (select reason, night, event_id, (created_at at time zone 'Asia/Nicosia')::date dy
              from public.biz_points where kind = p_kind and target = p_target and amount > 0),
  t as (select (now() at time zone 'Asia/Nicosia')::date today),
  ev as (select e.event_date, cardinality(e.act_ids) > 0 is_show from public.events e, t where e.cancelled_at is null and e.event_date < t.today
           and ((p_kind = 'venue' and e.venue_id = p_target) or (p_kind = 'act' and p_target = any(e.act_ids))))
  select 'night_ci', night, count(*)::int from bp where p_kind = 'venue' and reason = 'checkin' group by night
  union all select 'show_att', max(night), count(*)::int from bp where reason = 'attend' group by event_id
  union all select 'show_going', max(night), count(*)::int from bp where reason = 'going' group by event_id
  union all select 'ci', date_trunc('month', night)::date, count(*)::int from bp where reason = 'checkin' group by 2
  union all select 'going', date_trunc('month', night)::date, count(*)::int from bp where reason = 'going' group by 2
  union all select 'att', date_trunc('month', night)::date, count(*)::int from bp where reason = 'attend' group by 2
  union all select 'rev', date_trunc('month', dy)::date, count(*)::int from bp where reason = 'review' group by 2
  union all select 'fol', date_trunc('month', dy)::date, count(*)::int from bp where reason = 'follow' group by 2
  union all select 'reg', to_date(right(ref, 10), 'YYYY-MM-DD'), count(*)::int from public.points_ledger
     where p_kind = 'venue' and reason = 'regular' and ref like p_target || ':____-__-__' group by ref
  union all select case when p_kind = 'venue' then 'host' else 'gig' end, date_trunc('month', event_date)::date, count(*)::int from ev where is_show group by 2
  union all select 'evt', date_trunc('month', event_date)::date, count(*)::int from ev where p_kind = 'venue' group by 2
  union all select 'bom', month, 1 from public.bom_winners where p_kind = 'venue' and venue_id = p_target
$function$;

create or replace function public._biz_life(p_kind text, p_target text)
 returns table(metric text, n integer)
 language sql stable security definer set search_path to '' as $function$
  select 'ci', count(*)::int from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin'
  union all select 'att', count(*)::int from public.biz_points where kind = p_kind and target = p_target and reason = 'attend'
  union all select 'rev', count(*)::int from public.biz_points where kind = p_kind and target = p_target and reason = 'review'
  union all select 'fol', count(*)::int from public.biz_points where kind = p_kind and target = p_target and reason = 'follow'
  union all select 'reg', count(distinct user_id)::int from public.points_ledger where p_kind = 'venue' and reason = 'regular' and ref like p_target || ':____-__-__'
  union all select 'bom', count(*)::int from public.bom_winners where p_kind = 'venue' and venue_id = p_target
  union all select case when p_kind = 'venue' then 'host' else 'gig' end, count(*)::int from public.events e
     where e.cancelled_at is null and e.event_date < (now() at time zone 'Asia/Nicosia')::date and cardinality(e.act_ids) > 0
       and ((p_kind = 'venue' and e.venue_id = p_target) or (p_kind = 'act' and p_target = any(e.act_ids)))
$function$;

create or replace function public._biz_shop()
 returns table(kind text, item text, price integer, needs_ach text, needs_item text)
 language sql immutable set search_path to '' as $function$
  values
  ('venue','slot:2',300,null,null), ('venue','slot:3',600,null,'slot:2'), ('venue','slot:4',1000,null,'slot:3'),
  ('act','slot:2',300,null,null), ('act','slot:3',600,null,'slot:2'), ('act','slot:4',1000,null,'slot:3'),
  ('venue','ban:flames',150,'v_busy10',null), ('venue','ban:party',300,'v_busy25',null), ('venue','ban:rammed',600,'v_busy50',null),
  ('venue','ban:hundred',200,'v_ci100',null), ('venue','ban:classic',800,'v_ci1000',null), ('venue','ban:talked',150,'v_rev10',null),
  ('venue','ban:fans',150,'v_fol25',null), ('venue','ban:bom',500,'v_bom',null), ('venue','ban:hall',1500,'v_bom10',null),
  ('act','ban:flames',150,'a_busy10',null), ('act','ban:party',300,'a_busy25',null), ('act','ban:rammed',600,'a_busy50',null),
  ('act','ban:spot',150,'a_show10',null), ('act','ban:head',600,'a_show50',null), ('act','ban:week',200,'am_going25',null),
  ('act','ban:tour',800,'a_month250',null), ('act','ban:crowd',300,'a_att50',null), ('act','ban:famous',1500,'a_att500',null),
  ('act','ban:talked',150,'a_rev10',null), ('act','ban:fans',150,'a_fol25',null)
$function$;
revoke all on function public._biz_occ(text,text) from public, anon, authenticated;
revoke all on function public._biz_life(text,text) from public, anon, authenticated;
