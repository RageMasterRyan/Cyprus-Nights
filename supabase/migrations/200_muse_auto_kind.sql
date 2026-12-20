-- 200: a show-only place (kind event_venue) that Muse finds is really a bar, restaurant, café or taverna changes type by
-- itself (owner's decision, 20 Dec 2026), when Muse is 75%+ sure (checked in tools/muse_auto.py) and the place has no owner
-- (checked in _muse_apply_item). Any other type change, renames and pin moves still wait for a person.
do $$ declare d text := pg_get_functiondef('public._muse_apply_item(jsonb,boolean)'::regprocedure); begin
  if position('event_venue' in d) = 0 then
    d := replace(d, $q$if not p_force and (s ? 'name' or s ? 'kind' or s ? 'lat') then$q$,
      $q$if not p_force and (s ? 'name' or s ? 'lat' or (s ? 'kind' and not (v.kind = 'event_venue' and s->>'kind' in ('bar', 'restaurant', 'cafe', 'taverna')))) then$q$);
    if position('event_venue' in d) = 0 then raise exception '_muse_apply_item changed shape'; end if;
    execute d;
  end if;
end $$;
