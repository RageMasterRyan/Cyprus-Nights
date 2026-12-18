-- 176: Muse imports never undo a hotel (19 Dec 2026).
-- Hotels are set by the team (migration 174). A Muse re-run used to set kind from Muse's type, which
-- would turn a hotel back into a bar, and replaced tags, which would drop "hotel_bar". Now kind 'hotel'
-- is kept and the hotel_bar tag survives a tag update. Done by patching the function text so the rest
-- of _muse_upsert stays exactly as it was.
do $m$
declare d text := pg_get_functiondef('public._muse_upsert'::regproc); d0 text;
begin
  d0 := d;
  d := replace(d, $x$kind = case when kind = 'event_venue' or r->>'kind' <> 'event_venue' then r->>'kind' else kind end$x$,
                  $x$kind = case when kind = 'hotel' then kind when kind = 'event_venue' or r->>'kind' <> 'event_venue' then r->>'kind' else kind end$x$);
  if d = d0 then raise exception 'kind line not found'; end if;
  d0 := d;
  d := replace(d, $x$tags = case when jsonb_array_length(r->'tags') > 0 then array(select jsonb_array_elements_text(r->'tags')) else tags end,$x$,
                  $x$tags = case when jsonb_array_length(r->'tags') > 0 then array(select distinct t from unnest(array(select jsonb_array_elements_text(r->'tags')) || case when 'hotel_bar' = any(tags) then array['hotel_bar'] else '{}'::text[] end) t) else tags end,$x$);
  if d = d0 then raise exception 'tags line not found'; end if;
  execute d;
end $m$;
