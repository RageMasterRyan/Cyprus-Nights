-- 269: the daily check reads the Cyprus Symphony Orchestra's own website (cysoEvents in schedule-check/listings.js). It gets a short
-- name in the duplicate lists, and counts like the other listings the script reads (2), not like the ones only Muse can check (3).
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public._src_group(text)'::regprocedure);
  if position('symphony' in d) = 0 then
    if position('when s ilike ''%minthis%'' then ''Minthis''' in d) = 0 then raise exception '_src_group changed shape'; end if;
    execute replace(d, 'when s ilike ''%minthis%'' then ''Minthis''', 'when s ilike ''%minthis%'' then ''Minthis''
    when s ilike ''the cyprus symphony orchestra’s own website'' then ''Symphony Orchestra''');
  end if;
  d := pg_get_functiondef('public._show_src_rank(text,uuid)'::regprocedure);
  if position('Symphony' in d) = 0 then
    if position('''Lima Events'', ''LetsGo Cyprus'')' in d) = 0 then raise exception '_show_src_rank changed shape'; end if;
    execute replace(d, '''Lima Events'', ''LetsGo Cyprus'')', '''Lima Events'', ''LetsGo Cyprus'', ''Symphony Orchestra'')');
  end if;
end $mig$;
