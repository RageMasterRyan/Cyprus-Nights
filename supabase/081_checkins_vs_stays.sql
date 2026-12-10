-- 081: Check-ins and verified stays (checked in, then confirmed 30+ minutes later) are counted separately.
-- Bars get their own verified-stay achievements; owner stats report both, plus the share of check-ins that stayed.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  f := replace(f, $a$('venue','v_reg10','Local Crowd'$a$,
    $a$('venue','vs_n10','Crowd That Stayed','bronze',10,'night','night_vs'), ('venue','vs_n25','Nobody Left Early','silver',25,'night','night_vs'), ('venue','vs_n50','Lock-In','gold',50,'night','night_vs'),
  ('venue','vsm_50','Staying Power','bronze',50,'month','vs'), ('venue','vsm_200','Hard to Leave','silver',200,'month','vs'), ('venue','vsm_750','Second Home','gold',750,'month','vs'),
  ('venue','v_reg10','Local Crowd'$a$);
  f := replace(f, $a$('venue','vl_reg100','Loyal Following'$a$,
    $a$('venue','vs_100','Worth Staying For','bronze',100,'life','vs'), ('venue','vs_1000','A Place to Stay','silver',1000,'life','vs'), ('venue','vs_5000','Island Hangout','gold',5000,'life','vs'),
  ('venue','vl_reg100','Loyal Following'$a$);
  if position('night_vs' in f) = 0 or position('vs_5000' in f) = 0 then raise exception '_biz_achv_def edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._biz_occ(text,text)'::regprocedure);
  f := replace(f, $a$  union all select 'show_att',$a$,
    $a$  union all select 'night_vs', night, count(*)::int from bp where p_kind = 'venue' and reason = 'visit' group by night
  union all select 'vs', date_trunc('month', night)::date, count(*)::int from bp where p_kind = 'venue' and reason = 'visit' group by 2
  union all select 'show_att',$a$);
  if position('night_vs' in f) = 0 then raise exception '_biz_occ edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.owner_stats(text,text,integer)'::regprocedure);
  f := replace(f, $a$  if p_kind = 'venue' then
    select district into dist$a$,
    $a$  if p_kind in ('venue','act') then
    res := res || jsonb_build_object(
      'checkins',      (select count(*) from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' and night >= s0),
      'checkins_prev', (select count(*) from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' and night >= p0 and night < s0),
      'stays',         (select count(*) from public.biz_points where kind = p_kind and target = p_target and reason = case when p_kind = 'venue' then 'visit' else 'attend' end and night >= s0),
      'stays_prev',    (select count(*) from public.biz_points where kind = p_kind and target = p_target and reason = case when p_kind = 'venue' then 'visit' else 'attend' end and night >= p0 and night < s0));
  end if;

  if p_kind = 'venue' then
    select district into dist$a$);
  if position('stays_prev' in f) = 0 then raise exception 'owner_stats edit did not apply'; end if;
  execute f;
end $mig$;
