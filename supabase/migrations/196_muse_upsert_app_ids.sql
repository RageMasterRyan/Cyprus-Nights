-- Muse JSON files (brief v2) point at places and acts by the app's own IDs (venue_id, act_id),
-- not only by Muse IDs. Let _muse_upsert's show loop use them directly:
--   events[].venue_id  -> venues.id   (tried first; Muse IDs and name matching still work after it)
--   events[].act       -> acts.id or acts.muse_id
-- Done as a text edit of the live function (same way 195 spliced in the deals step).
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure);
  if position('r->>''venue_id''' in d) = 0 then
    d := regexp_replace(d,
      $a$vid := null;(\s+)if coalesce\(r->>'venue',''\) not like 'NOPIN-%' then$a$,
      $b$vid := null;\1select id into vid from venues where id = r->>'venue_id' and r->>'venue_id' is not null;\1if vid is null and coalesce(r->>'venue','') not like 'NOPIN-%' then$b$);
  end if;
  d := regexp_replace(d,
    $a$select id into aid from acts where muse_id = r->>'act' and r->>'act' is not null;$a$,
    $b$select id into aid from acts where (muse_id = r->>'act' or id = r->>'act') and r->>'act' is not null limit 1;$b$);
  if position('r->>''venue_id''' in d) = 0 or position('id = r->>''act''' in d) = 0 then
    raise exception 'could not patch _muse_upsert: the text it expects has changed';
  end if;
  execute d;
end $mig$;
