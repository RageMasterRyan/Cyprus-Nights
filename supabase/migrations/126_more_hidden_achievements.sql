-- 126: four more hidden achievements (edits _achv_def, _achv_life and _achv_occ in place).
--   groupie     (month, gold)   Groupie: see the same act at 3 different bars in one month
--   seven_nights(life, silver)  Seven Nights: verified stays on every day of the week (not necessarily the same week)
--   old_haunt   (life, gold)    Old Haunt: back at a bar a year or more after your first verified stay there
--   first_word  (life, silver)  First Word: write the very first review of 3 bars or acts
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  f := replace(f, $a$('mission_master','Mission Master','gold',4,'life','missions'),$a$,
    $a$('mission_master','Mission Master','gold',4,'life','missions'), ('seven_nights','Seven Nights','silver',7,'life','dows'), ('old_haunt','Old Haunt','gold',1,'life','anniv'), ('first_word','First Word','silver',3,'life','firstword'), ('groupie','Groupie','gold',3,'month','groupie'),$a$);
  if position('groupie' in f) = 0 then raise exception '_achv_def edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._achv_life(uuid)'::regprocedure);
  f := replace(f, $a$  union all select 'lb_' || code, count(*)::int from public.lb_awards$a$,
    $a$  union all select 'dows', (select count(distinct extract(dow from night)) from s)::int
  union all select 'anniv', (select count(*) from (select venue_id from s group by venue_id having max(night) - min(night) >= 365) x)::int
  union all select 'firstword', (select count(*) from public.review_authors ra join public.reviews r on r.id = ra.review_id
              where ra.user_id = p_uid and not exists (select 1 from public.reviews o where o.kind = r.kind and o.target_id = r.target_id and o.created_at < r.created_at))::int
  union all select 'lb_' || code, count(*)::int from public.lb_awards$a$);
  if position('firstword' in f) = 0 then raise exception '_achv_life edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._achv_occ(uuid)'::regprocedure);
  f := replace(f, $a$  union all select 'lb_' || code, month, 1 from public.lb_awards$a$,
    $a$  union all select 'groupie', mo, max(c)::int from (select a.act, date_trunc('month', sv.night)::date mo, count(distinct sv.venue_id) c
      from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night and e.cancelled_at is null
      cross join unnest(e.act_ids) a(act) group by 1, 2) x group by mo
  union all select 'lb_' || code, month, 1 from public.lb_awards$a$);
  if position('groupie' in f) = 0 then raise exception '_achv_occ edit did not apply'; end if;
  execute f;
end $mig$;
