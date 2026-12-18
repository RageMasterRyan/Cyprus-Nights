-- 146: Show achievements (lifetime) only count a verified stay that overlaps the show's time, not any stay on a show night (17 Dec 2026).
-- Applied as migration 'achv_shows_need_show_time'. Saved afterwards from the database's migration history; the text below is exactly what ran.
do $m$
declare d text := pg_get_functiondef('public._achv_life(uuid)'::regprocedure); n text;
begin
  n := replace(d,
$a$  sa as (select sv.night, a.act from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night
           and e.cancelled_at is null cross join unnest(e.act_ids) a(act))$a$,
$b$  sv as (select e.venue_id, e.event_date night, e.act_ids from public.visits v join public.events e on e.venue_id = v.venue_id
           and e.cancelled_at is null and cardinality(e.act_ids) > 0
           where v.user_id = p_uid and v.confirmed_at is not null and public._stay_covers_show(v, e)),
  sa as (select sv.night, a.act from sv cross join unnest(sv.act_ids) a(act))$b$);
  n := replace(n,
$a$(select count(*) from (select distinct venue_id, night from s sv where exists (select 1 from public.events e where e.venue_id = sv.venue_id
              and e.event_date = sv.night and e.cancelled_at is null and cardinality(e.act_ids) > 0)) x)::int$a$,
$b$(select count(*) from (select distinct venue_id, night from sv) x)::int$b$);
  if n = d or position('sv as (' in n) = 0 or position('from sv) x' in n) = 0 then raise exception 'pattern not found'; end if;
  execute n;
end $m$;
