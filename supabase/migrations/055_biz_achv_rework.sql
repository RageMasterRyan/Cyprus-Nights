-- 055: Business achievement rework.
-- Check-in milestones count check-ins within 30 days (best 30-day stretch), with new goals.
-- Only the top achievement in each group repeats, apart from busy nights (and an act's single-show crowds).
-- New Regulars group for bars: 10, 25, 50 and 100 Regulars in one month (only 100 repeats).
create or replace function public._biz_achv_list()
 returns table(kind text, code text, name text, tier text, goal integer)
 language sql immutable set search_path to '' as $function$
  values
  ('venue','v_busy10','Busy Night','bronze',10), ('venue','v_busy25','Packed House','silver',25), ('venue','v_busy50','Rammed','gold',50),
  ('venue','v_ci100','Hundred Club','bronze',100), ('venue','v_ci250','Crowd Favourite','silver',300), ('venue','v_ci1000','Thousand Nights','gold',1000), ('venue','v_ci2500','Cyprus Classic','legend',1500),
  ('venue','v_reg10','Local Crowd','bronze',10), ('venue','v_reg25','Familiar Faces','silver',25), ('venue','v_reg50','Home From Home','gold',50), ('venue','v_reg100','Local Institution','legend',100),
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
$function$;

-- Codes that can be earned again and again
create or replace function public._biz_repeatable(p_code text) returns boolean
 language sql immutable set search_path to '' as $$
  select p_code in ('v_busy10','v_busy25','v_busy50','v_ci2500','v_reg100','v_rev50','v_fol100','v_bom3',
                    'a_busy10','a_busy25','a_busy50','a_show10','a_show25','a_show50','a_week75','a_month250','a_att500','a_rev50','a_fol100') $$;

create or replace function public._biz_progress(p_kind text, p_target text)
 returns table(code text, cur integer, goal integer)
 language plpgsql stable security definer set search_path to '' as $function$
declare busy int; ci int; rev int; fol int; bom int; show1 int; wk int; mo int; att int; abusy int; reg int;
begin
  select coalesce(max(n),0) into busy from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin' group by night) x;
  -- best 30-day stretch of check-ins
  select coalesce(max(c),0) into ci from (
    select (select count(*) from public.biz_points b2 where b2.kind = p_kind and b2.target = p_target and b2.reason = 'checkin'
              and b2.night between d.night - 29 and d.night) c
    from (select distinct night from public.biz_points where kind = p_kind and target = p_target and reason = 'checkin') d) x;
  select count(*) into rev from public.biz_points where kind = p_kind and target = p_target and reason = 'review';
  select count(*) into fol from public.biz_points where kind = p_kind and target = p_target and reason = 'follow';
  select count(*) into bom from public.bom_winners where p_kind = 'venue' and venue_id = p_target;
  select coalesce(max(n),0) into reg from (select count(*) n from public.points_ledger
    where p_kind = 'venue' and reason = 'regular' and ref like p_target || ':____-__-__' group by ref) x;
  select coalesce(max(n),0) into show1 from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by event_id) x;
  select coalesce(max(n),0) into wk from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by date_trunc('week', night)) x;
  select coalesce(max(n),0) into mo from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'going' group by date_trunc('month', night)) x;
  select count(*) into att from public.biz_points where kind = p_kind and target = p_target and reason = 'attend';
  select coalesce(max(n),0) into abusy from (select count(*) n from public.biz_points where kind = p_kind and target = p_target and reason = 'attend' group by event_id) x;
  return query select l.code, (case
      when l.code like 'v_busy%' then busy when l.code like 'a_busy%' then abusy when l.code like 'v_ci%' then ci
      when l.code like 'v_reg%' then reg
      when l.code like '%_rev%' then rev when l.code like '%_fol%' then fol when l.code like 'v_bom%' then bom
      when l.code like 'a_show%' then show1 when l.code like 'a_week%' then wk when l.code like 'a_month%' then mo
      when l.code like 'a_att%' then att else 0 end)::int, l.goal
    from public._biz_achv_list() l where l.kind = p_kind;
end $function$;

create or replace function public._biz_repeats(p_kind text, p_target text)
 returns jsonb language sql stable security definer set search_path to '' as $function$
  with l as (select code, goal from public._biz_achv_list() where kind = p_kind and public._biz_repeatable(code)),
  bp as (select reason, night, event_id, (created_at at time zone 'Asia/Nicosia')::date dy,
                row_number() over (partition by reason order by created_at, id) rn
         from public.biz_points where kind = p_kind and target = p_target and amount > 0),
  f as (select min(night) f0 from bp where reason = 'checkin'),
  occ as (
    select 'busy' g, night d, count(*) n from bp where reason = 'checkin' group by night
    union all select 'ci30', max(night), count(*) from bp, f where reason = 'checkin' group by (night - f.f0) / 30
    union all select 'reg', to_date(right(ref, 10), 'YYYY-MM-DD'), count(*) from public.points_ledger
       where p_kind = 'venue' and reason = 'regular' and ref like p_target || ':____-__-__' group by ref
    union all select 'abusy', max(night), count(*) from bp where reason = 'attend' group by event_id
    union all select 'show', max(night), count(*) from bp where reason = 'going' group by event_id
    union all select 'week', date_trunc('week', night)::date, count(*) from bp where reason = 'going' group by date_trunc('week', night)
    union all select 'month', date_trunc('month', night)::date, count(*) from bp where reason = 'going' group by date_trunc('month', night)),
  rep as (
    select l.code, count(*)::int times, max(o.d) last from l join occ o
      on o.g = case when l.code like 'v_busy%' then 'busy' when l.code like 'a_busy%' then 'abusy' when l.code like 'a_show%' then 'show'
                    when l.code like 'a_week%' then 'week' when l.code like 'a_month%' then 'month'
                    when l.code like 'v_ci%' then 'ci30' when l.code like 'v_reg%' then 'reg' end
     and o.n >= l.goal group by l.code),
  mil as (
    select l.code, (c.n / l.goal)::int times,
           (select coalesce(b.night, b.dy) from bp b where b.reason = c.reason and b.rn = (c.n / l.goal) * l.goal) last
    from l join (select reason, count(*) n from bp group by reason) c
      on c.reason = case when l.code like '%_rev%' then 'review' when l.code like '%_fol%' then 'follow' when l.code like 'a_att%' then 'attend' end
    where c.n >= l.goal),
  bom as (
    select l.code, (w.n / l.goal)::int times,
           (select month from (select month, row_number() over (order by month) r from public.bom_winners where venue_id = p_target) z where z.r = (w.n / l.goal) * l.goal) last
    from l join (select count(*) n from public.bom_winners where p_kind = 'venue' and venue_id = p_target) w on w.n >= l.goal
    where l.code like 'v_bom%')
  select coalesce(jsonb_object_agg(code, jsonb_build_array(times, last)), '{}')
  from (select * from rep union all select * from mil union all select * from bom) x where times > 0 $function$;

-- A new Regular can unlock a Regulars achievement straight away
do $mig$
declare d text := pg_get_functiondef('public._regular_stamp()'::regprocedure);
begin
  d := replace(d, $a$        '👑 You’re a Regular at '$a$, $a$        '👑 You’re a Regular at '$a$);
  d := replace(d, $a$    end if;
  end if;
  return null;$a$, $a$      perform public._biz_award('venue', new.venue_id, public._biz_level(public._biz_total('venue', new.venue_id)));
    end if;
  end if;
  return null;$a$);
  if position('_biz_award' in d) = 0 then raise exception 'regular_stamp edit did not apply'; end if;
  execute d;
end $mig$;
