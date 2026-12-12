-- 082: "What's on this month" gets an achievement for events that aren't shows (no act on them: quiz, pool, parties...).
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._biz_occ'::regproc);
  f := replace(f, $a$  union all select 'evt', date_trunc('month', event_date)::date, count(*)::int from ev where p_kind = 'venue' group by 2$a$,
    $a$  union all select 'evt', date_trunc('month', event_date)::date, count(*)::int from ev where p_kind = 'venue' group by 2
  union all select 'evt_other', date_trunc('month', event_date)::date, count(*)::int from ev where p_kind = 'venue' and not is_show group by 2$a$);
  if position('evt_other' in f) = 0 then raise exception '_biz_occ edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  f := replace(f, $a$('venue','vm_show8','Live Every Weekend','silver',8,'month','host'),$a$,
    $a$('venue','vm_show8','Live Every Weekend','silver',8,'month','host'), ('venue','vm_other8','Always Something On','silver',8,'month','evt_other'),$a$);
  if position('vm_other8' in f) = 0 then raise exception '_biz_achv_def edit did not apply'; end if;
  execute f;
end $mig$;
