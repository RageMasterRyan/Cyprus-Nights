-- 073: Bars leaderboard: "Events hosted" counts every past event (with or without an act); "Shows hosted" stays act-only.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._lb_scores_raw(text,text,date,date)'::regprocedure);
  f := replace(f, $a$  union all select a, count(*)::numeric from public.events e cross join unnest(e.act_ids) a, t where p_metric = 'shows'$a$,
    $a$  union all select e.venue_id, count(*)::numeric from public.events e, t where p_metric = 'events' and p_kind = 'venue' and e.cancelled_at is null
      and e.event_date < t.today and e.event_date >= p_from and e.event_date < p_to group by 1
  union all select a, count(*)::numeric from public.events e cross join unnest(e.act_ids) a, t where p_metric = 'shows'$a$);
  if position('''events''' in f) = 0 then raise exception '_lb_scores_raw edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.biz_leaderboard(text,text,text,text[])'::regprocedure);
  f := replace(f, $a$'going','shows','regulars'$a$, $a$'going','shows','events','regulars'$a$);
  if position('''events''' in f) = 0 then raise exception 'biz_leaderboard edit did not apply'; end if;
  execute f;
end $mig$;
