-- 147: The same for repeatable and monthly show achievements (_achv_occ): only verified stays that overlap the show's time count (17 Dec 2026).
-- Applied as migration 'achv_occ_shows_need_show_time'. Saved afterwards from the database's migration history; exactly what ran, less a read-only check query at the end.
do $m$
declare d text := pg_get_functiondef('public._achv_occ(uuid)'::regprocedure); n text;
begin
  n := replace(d,
$a$  sh as (select distinct sv.venue_id, sv.night from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night
           and e.cancelled_at is null and cardinality(e.act_ids) > 0),$a$,
$b$  vs as (select e.venue_id, e.event_date night, e.act_ids from public.visits v join public.events e on e.venue_id = v.venue_id
           and e.cancelled_at is null and cardinality(e.act_ids) > 0
           where v.user_id = p_uid and v.confirmed_at is not null and public._stay_covers_show(v, e)),
  sh as (select distinct venue_id, night from vs),$b$);
  n := replace(n,
$a$      from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night and e.cancelled_at is null
      cross join unnest(e.act_ids) a(act) group by 1, 2) x group by mo$a$,
$b$      from vs sv cross join unnest(sv.act_ids) a(act) group by 1, 2) x group by mo$b$);
  if n = d or position('vs as (' in n) = 0 or position('from vs sv cross join' in n) = 0 then raise exception 'pattern not found'; end if;
  execute n;
end $m$;
