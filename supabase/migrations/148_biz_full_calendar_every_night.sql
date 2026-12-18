-- 148: Business awards: the 8-shows-a-month award is now "Busy Month", and a new gold "Full Calendar" needs a show on every night of the month (17 Dec 2026).
-- Applied as migration 'biz_full_calendar_every_night'. Saved afterwards from the database's migration history; the text below is exactly what ran.
do $m$
declare d text; n text;
begin
  d := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  n := replace(d, $a$('venue','vm_host8','Full Calendar','bronze',8,'month','evt'),$a$,
    $b$('venue','vm_host8','Busy Month','bronze',8,'month','evt'), ('venue','vm_fullcal','Full Calendar','gold',1,'month','fullcal'),$b$);
  if n = d then raise exception 'def pattern'; end if; execute n;
  d := pg_get_functiondef('public._biz_occ(text,text)'::regprocedure);
  n := replace(d, $a$  union all select 'evt_other',$a$,
    $b$  union all select 'fullcal', mo, 1 from (select date_trunc('month', event_date)::date mo, count(distinct event_date) c from ev where p_kind = 'venue' group by 1) x
     where c = extract(day from (mo + interval '1 month - 1 day'))::int
  union all select 'evt_other',$b$);
  if n = d then raise exception 'occ pattern'; end if; execute n;
end $m$;
select count(*) from public._biz_occ('venue','meeting') where metric='fullcal';
