-- 153: The passport counts votes used per district for each board: bars, and "food:" + district for Restaurant of the Month (17 Dec 2026).
-- Applied as migration 'passport_votes_by_board'. Saved afterwards from the database's migration history; the text below is exactly what ran.
do $do$ declare d text := pg_get_functiondef('public.my_passport'::regproc); n text;
begin
  n := replace(d, $a$'votes_by', coalesce((select jsonb_object_agg(district, n) from (select district, count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() and not boost group by district) x), '{}'),$a$,
    $b$'votes_by', coalesce((select jsonb_object_agg(k, n) from (select case when public._bom_board(venue_id) = 'food' then 'food:' || district else district end k, count(*) n from public.bom_votes where user_id = uid and month = public._bom_month() and not boost group by 1) x), '{}'),$b$);
  if n = d then raise exception 'not patched'; end if;
  execute n;
end $do$;
