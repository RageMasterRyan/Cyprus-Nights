-- 260: the bar's own website wins, also over a show that a listing or Muse brought in under the same name. Such a show has a find of
-- its own (schedule_finds), and since 249 that find kept the website's version out: its time and link were never used, and nobody was
-- told when the website dropped the night. It showed at The Meeting Bar, with twelve nights in February 2027.
do $$
declare d text := pg_get_functiondef('public._sched_save(text,jsonb,boolean,text)'::regprocedure);
  was text := $q$where f.venue_id = p_venue and f.event_date = d and public._dup_same_show(d, f.title$q$;
  now_is text := $q$where f.venue_id = p_venue and f.event_date = d and (m.id is null or f.event_id is distinct from m.id) and public._dup_same_show(d, f.title$q$;
begin
  if position(now_is in d) = 0 then
    if position(was in d) = 0 then raise exception '_sched_save changed shape'; end if;
    execute replace(d, was, now_is);
  end if;
end $$;
