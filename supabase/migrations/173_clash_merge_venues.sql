-- "Act in two places" (19 Dec 2026, owner's ask): often the two places are really one venue listed twice.
-- admin_dup_decide(id, 'merge_venues', <show id whose venue to keep>) merges the other show's venue into it
-- (admin_merge moves every show, review, follow and so on), then re-runs the show duplicate check so the
-- now-identical shows are merged or listed as usual.
create or replace function public.admin_dup_decide(p_id bigint, p_action text, p_keep text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare c public.dup_checks; other text; lbl text; kv text; dv text; kname text; scan jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.dup_checks where id = p_id for update;
  if not found or c.status <> 'pending' then raise exception 'already_decided'; end if;
  if p_action = 'not_dup' then
    update public.dup_checks set status = 'not_dup', decided_at = now(), decided_by = auth.uid() where id = p_id;
    perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action),
      'Not a duplicate: ' || coalesce(public._dup_side(c.kind, c.a_id)->>'name', '?') || ' / ' || coalesce(public._dup_side(c.kind, c.b_id)->>'name', '?'));
    return jsonb_build_object('ok', true);
  elsif p_action = 'merge_venues' then
    if c.kind <> 'act_clash' then raise exception 'bad_action'; end if;
    if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception 'pick_keep'; end if;
    other := case when p_keep = c.a_id then c.b_id else c.a_id end;
    select venue_id into kv from public.events where id::text = p_keep;
    select venue_id into dv from public.events where id::text = other;
    if kv is null or dv is null then raise exception 'no_such_profile'; end if;
    if kv = dv then raise exception 'same_profile'; end if;
    select name into kname from public.venues where id = kv;
    select name into lbl from public.venues where id = dv;
    perform public.admin_merge('venue', kv, dv);
    update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid() where id = p_id;
    perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
      'Act in two places was one venue: ' || coalesce(lbl, '?') || ' merged into ' || coalesce(kname, '?'));
    scan := public._dup_scan_shows(false);
    return jsonb_build_object('ok', true, 'venue', kname, 'dropped', lbl, 'scan', scan);
  elsif p_action <> 'merge' then raise exception 'bad_action'; end if;
  if c.kind = 'act_clash' then raise exception 'cannot_merge'; end if;
  if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception 'pick_keep'; end if;
  other := case when p_keep = c.a_id then c.b_id else c.a_id end;
  lbl := public._dup_side(c.kind, other)->>'name';
  if c.kind in ('show', 'overlap') then perform public._merge_events(p_keep::uuid, other::uuid);
  else perform public.admin_merge(c.kind, p_keep, other); end if;
  update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid() where id = p_id;
  perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
    'Merged duplicate ' || c.kind || ': ' || coalesce(lbl, '?') || ' into ' || coalesce(public._dup_side(c.kind, p_keep)->>'name', '?'));
  return jsonb_build_object('ok', true);
end $function$;
