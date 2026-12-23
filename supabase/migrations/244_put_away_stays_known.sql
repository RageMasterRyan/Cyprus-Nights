-- 244: Muse's import knows the acts and places that were taken off the list, so they don't come back as a second copy.
-- * All 52 acts that were put away (no shows yet) carry the ID of an older Muse list. Sent again under a new ID, the act was added
--   a second time instead of coming back with its show (242). Now it's recognised by its name.
-- * A place the team took off the map stays off when Muse finds it again at the same spot: the new ID leads to the old listing.
--   If it's put back in Admin, its shows are there. A removed place that never had a pin isn't matched: with a pin it's a new find.
-- * "not_same_as" in Muse's file (a branch, another business in the same building, an act with the same name) is respected here too.
do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure); o := d;

  d := replace(d, $a$      select * into ex from venues v where v.muse_id is null
$a$, $b$      select * into ex from venues v where v.muse_id is null and not (coalesce(r->'not_same_as', '[]'::jsonb) ? v.id)
$b$);
  if d = o then raise exception 'places: the name test changed shape'; end if; o := d;

  d := replace(d, $a$      if found then update venues set muse_id = r->>'muse_id' where id = ex.id; end if;
    end if;
$a$, $b$      if found then update venues set muse_id = r->>'muse_id' where id = ex.id; end if;
    end if;
    if ex.id is null then
      select v.* into ex from venues v where v.hidden and nullif(_sched_norm(v.name), '') = _sched_norm(r->>'name') and not (coalesce(r->'not_same_as', '[]'::jsonb) ? v.id)
        and abs(v.lat - (r->>'lat')::float) < 0.004 and abs(v.lng - (r->>'lng')::float) < 0.005 limit 1;
      if found then
        insert into venue_aliases (muse_id, venue_id) values (r->>'muse_id', ex.id) on conflict do nothing;
        c := jsonb_set(c, '{venues_kept_off}', to_jsonb(coalesce((c->>'venues_kept_off')::int,0) + 1));
        ex := null; continue;
      end if;
    end if;
$b$);
  if d = o then raise exception 'places: the end of the name test changed shape'; end if; o := d;

  d := replace(d, $a$from acts where muse_id is null and nullif(_sched_norm(name), '') = _sched_norm(r->>'name') limit 1;$a$,
    $b$from acts where (muse_id is null or hidden) and nullif(_sched_norm(name), '') = _sched_norm(r->>'name')
        and not (coalesce(r->'not_same_as', '[]'::jsonb) ? id) order by hidden limit 1;$b$);
  if d = o then raise exception 'acts: the name test changed shape'; end if;
  execute d;
end $do$;
