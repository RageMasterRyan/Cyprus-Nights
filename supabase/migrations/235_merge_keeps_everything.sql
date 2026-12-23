-- 235 (22 Dec 2026): merging two places kept shows, reviews and visits, but lost their closing dates, sports settings, saved listing names,
-- regulars' perks, old map pins and more (they pointed at a place that no longer existed, or were deleted with it).
-- It also deleted the dropped place's copy of a show, with the people going to it, instead of joining the two.

create or replace function public._join_links(a jsonb, b jsonb) returns jsonb language sql immutable set search_path to '' as $$
  -- the first list, plus what the second has on a site the first one has nothing on (so never two Facebook buttons)
  with x as (select l, o, regexp_replace(lower(l), '^https?://(www\.|m\.|web\.)?([^/]+).*$', '\2') h
               from jsonb_array_elements_text(case when jsonb_typeof(a) = 'array' then a else '[]'::jsonb end) with ordinality t(l, o)),
       y as (select l, 1000 + o o, regexp_replace(lower(l), '^https?://(www\.|m\.|web\.)?([^/]+).*$', '\2') h
               from jsonb_array_elements_text(case when jsonb_typeof(b) = 'array' then b else '[]'::jsonb end) with ordinality t(l, o))
  select coalesce(jsonb_agg(l order by o), '[]'::jsonb) from (select l, o from x union all select l, o from y where h not in (select h from x)) z
$$;
revoke all on function public._join_links(jsonb, jsonb) from public, anon, authenticated;

create or replace function public._merge_prep(p_keep text, p_drop text) returns void language plpgsql security definer set search_path to 'public' as $function$
declare kv venues; dv venues; d record; other uuid; t text[];
begin
  select * into kv from venues where id = p_keep; select * into dv from venues where id = p_drop;
  if kv.id is null or dv.id is null then return; end if;

  -- Whatever the dropped place was known by now leads to the kept one: Muse's ids, its name in event listings, its old map pin
  insert into venue_aliases (muse_id, venue_id) select dv.muse_id, p_keep where dv.muse_id is not null
    on conflict (muse_id) do update set venue_id = excluded.venue_id;
  update venue_aliases set venue_id = p_keep where venue_id = p_drop;
  update listing_place_answers set venue_id = p_keep where venue_id = p_drop;
  if length(_place_norm(dv.name)) >= 5 and _place_norm(dv.name) <> _place_norm(kv.name)
     and not exists (select 1 from venues v where v.id not in (p_keep, p_drop) 
       and (lower(v.name) = lower(dv.name) or v.name_core_full = dv.name_core_full or v.name_core = dv.name_core)) then
    insert into listing_place_answers (place_norm, venue_id, label, decided_by) values (_place_norm(dv.name), p_keep, dv.name, auth.uid())
      on conflict (place_norm) do update set venue_id = excluded.venue_id, label = excluded.label, reason = null, decided_at = now(), decided_by = excluded.decided_by
      where listing_place_answers.venue_id is null;
  end if;
  if dv.lat is not null and kv.lat is not null and (abs(dv.lat - kv.lat) > 0.0005 or abs(dv.lng - kv.lng) > 0.0006) then
    insert into venue_old_locations (venue_id, lat, lng, moved_by) values (p_keep, dv.lat, dv.lng, auth.uid());
  end if;

  -- The same show listed at both becomes one, with everything from both. The better source keeps its title and time.
  for d in select e.id, e.event_date, e.fixture_id, e.source, e.posted_by from events e where e.venue_id = p_drop and e.cancelled_at is null loop
    other := null;
    select k.id into other from events k cross join lateral _dup_show_pair(k.id, d.id) x
     where k.venue_id = p_keep and k.event_date = d.event_date and k.cancelled_at is null
       and (k.fixture_id = d.fixture_id or ((k.fixture_id is null or d.fixture_id is null) and (x.certain or x.score >= 0.6)))
     order by coalesce(k.fixture_id = d.fixture_id, false) desc, x.score desc limit 1;
    if other is null then continue; end if;
    if _show_src_rank(d.source, d.posted_by) < (select _show_src_rank(k.source, k.posted_by) from events k where k.id = other) then
      perform _merge_events(d.id, other);
    else
      perform _merge_events(other, d.id);
    end if;
  end loop;

  delete from closures c where c.kind = 'venue' and c.target = p_drop
    and exists (select 1 from closures k where k.kind = 'venue' and k.target = p_keep and k.from_date <= c.to_date and k.to_date >= c.from_date);
  foreach t slice 1 in array array[['closures','target'], ['gifts','target'], ['event_highlights','target'], ['owner_codes','target_id']] loop
    perform _merge_col(t[1], t[2], 'kind', 'venue', p_keep, p_drop);
  end loop;
  foreach t slice 1 in array array[['showing_rules','venue_id'], ['showing_rule_skips','venue_id'], ['showing_rule_made','venue_id'], ['venue_old_locations','venue_id'],
      ['regular_perks','venue_id'], ['hours_alerts','venue_id'], ['admin_reminders','venue_id'], ['site_status','venue_id'], ['listing_finds','venue_id'],
      ['removed_shows','venue_id'], ['muse_learn','venue_id'], ['muse_venue_checks','venue_id'], ['deal_source_blocks','venue_id'], ['deal_redemptions','venue_id'],
      ['plan_stop_bonuses','venue_id'], ['ban_ties','venue_id'], ['fb_imports','venue_id'], ['fb_post_finds','venue_id']] loop
    perform _merge_col(t[1], t[2], null, null, p_keep, p_drop);
  end loop;
  update missions set options = (select array_agg(distinct x) from unnest(array_replace(options, p_drop, p_keep)) x) where p_drop = any(options);
  update muse_holds set target = p_keep, item = case when item->>'venue_id' = p_drop then jsonb_set(item, '{venue_id}', to_jsonb(p_keep)) else item end
   where target = p_drop and status = 'pending';
end $function$;

do $$
declare d text; o text;
begin
  -- the kept place takes what it doesn't have yet: links, map pin, address, and a real type when it was only known as a place with shows
  d := pg_get_functiondef('public.admin_merge(text,text,text)'::regprocedure); o := d;
  d := replace(d, 'links = coalesce(v.links, d.links), osm_ref', $x$links = public._join_links(v.links, d.links),
      lat = coalesce(v.lat, d.lat), lng = coalesce(v.lng, d.lng), area = coalesce(nullif(v.area, ''), d.area),
      kind = case when v.kind = 'event_venue' and d.kind is not null then d.kind else v.kind end,
      level = case when v.hours is null or v.hours in ('{}'::jsonb, '[]'::jsonb, 'null'::jsonb) then d.level else v.level end, osm_ref$x$);
  if d = o then raise exception 'admin_merge: places changed shape'; end if; o := d;
  d := replace(d, 'links = coalesce(a.links, d.links)', 'links = public._join_links(a.links, d.links)');
  if d = o then raise exception 'admin_merge: acts changed shape'; end if;
  execute d;
  -- joining two shows keeps the link to the listing
  d := pg_get_functiondef('public._merge_events(uuid,uuid)'::regprocedure); o := d;
  d := replace(d, 'pic_url = coalesce(k.pic_url, d.pic_url),', 'pic_url = coalesce(k.pic_url, d.pic_url), source_url = coalesce(k.source_url, d.source_url),');
  if d = o then raise exception '_merge_events changed shape'; end if;
  execute d;
  -- a file from Muse can still use the id of a place that was merged since
  d := pg_get_functiondef('public._muse_apply_item(jsonb,boolean)'::regprocedure); o := d;
  d := replace(d, $x$select * into v from public.venues where id = it->>'venue_id';$x$,
    $x$select * into v from public.venues where id = coalesce((select m.new_id from public.moved_profiles m where m.kind = 'venue' and m.old_id = it->>'venue_id'), it->>'venue_id');$x$);
  if d = o then raise exception '_muse_apply_item changed shape'; end if;
  execute d;
end $$;
