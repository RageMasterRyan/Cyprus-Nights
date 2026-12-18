-- 187: follow-ups to 186 for the new place kinds.
-- Monthly collections are "bars to collect", so they now pick bars (and hotel bars) that aren't hidden.
-- The Monday recap said "N bars" for every kind of place; it now says "N places".
do $m$ declare d text; begin
  d := pg_get_functiondef('public._ensure_collection(date,text)'::regprocedure);
  d := replace(d, 'where not test_only and coalesce(website,'''') <> ''''', 'where not test_only and not coalesce(hidden, false) and public._is_bar(kind, tags) and coalesce(website,'''') <> ''''');
  execute d;
  d := pg_get_functiondef('public._weekly_recaps()'::regprocedure);
  d := replace(d, '|| '' bar'' || case when nbars = 1', '|| '' place'' || case when nbars = 1');
  execute d;
end $m$;
