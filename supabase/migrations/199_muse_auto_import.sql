-- 199: Muse's files are imported automatically (tools/muse_auto.py, run by .github/workflows/muse-import.yml).
--
-- How it fits together:
--   1. Muse uploads a file to the muse-data branch. The GitHub Action runs the same checker Claude used by hand.
--   2. tools/muse_auto.py turns the checked file into a "plan": the adds that _muse_upsert already handles, plus
--      "items" (one change each: a venue's hours, a merge, a closure, a show change or cancel, a showing...).
--      Each item says whether the brief lets it go in by itself ("auto") or needs a person ("hold", with a reason).
--   3. The Action calls public._muse_run(plan) over the database connection (the SUPABASE_DB_URL secret).
--      Nothing here can be called from the app: these functions are revoked from anon and authenticated.
--   4. Auto items are checked again here (owner-managed places, owner-posted shows, duplicate rules) and applied.
--      Anything that fails a check, or was marked hold, goes into muse_holds: Admin → Muse shows it, with a count.
--   5. A file bigger than the safety limits (set in muse_auto.py) is stored whole as a held run; nothing in it
--      goes in until an admin approves it in Admin → Muse.
--
-- Why the rules are what they are (so a later session doesn't loosen them by accident):
--   * Owner-managed places and shows an owner posted are never changed by Muse: the owner's word wins.
--   * Name, type and pin changes always go to a person (brief section 5): pins are where people check in.
--   * Merges go in by themselves only when the app's own duplicate rule agrees (_muse_same_place below):
--     same district, the names match, within 150 m when both have pins, and the copy being dropped has no owner.
--   * A show Muse reports as cancelled is cancelled without blaming the bar or the act (cancelled_as stays null),
--     because a listing going away isn't proof either of them cancelled. People who said they're going are told.
--   * Admin approval re-runs the same item with force = true: the admin's decision replaces the judgement checks,
--     but not the hard ones (the place or show must still exist).

alter table public.removed_profiles drop constraint if exists removed_profiles_reason_check;
alter table public.removed_profiles add constraint removed_profiles_reason_check
  check (reason in ('manual', 'auto_no_hours', 'auto_no_shows', 'auto_closed'));

create table if not exists public.muse_runs (
  run_id text primary key,
  kind text not null check (kind in ('daily', 'health')),
  status text not null check (status in ('applied', 'held', 'rejected')),
  plan jsonb not null,
  report jsonb,
  held_reason text,
  received_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);
alter table public.muse_runs enable row level security;

create table if not exists public.muse_holds (
  id bigint generated always as identity primary key,
  run_id text not null,
  kind text not null,
  target text,
  label text not null,
  reason text not null,
  item jsonb not null,
  status text not null default 'pending' check (status in ('pending', 'applied', 'rejected', 'failed')),
  outcome text,
  note text,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);
create index if not exists muse_holds_pending on public.muse_holds (created_at) where status = 'pending';
alter table public.muse_holds enable row level security;

-- One row per venue per health run: what Muse said. Used for "3 cannot_verify weeks in a row".
create table if not exists public.muse_venue_checks (
  venue_id text not null,
  run_id text not null,
  checked date not null,
  status text not null,
  confidence int,
  primary key (venue_id, run_id)
);
alter table public.muse_venue_checks enable row level security;

-- The app's duplicate-place rule (brief section 7), used before any automatic merge.
create or replace function public._muse_same_place(p_keep text, p_drop text) returns text
language plpgsql stable security definer set search_path = '' as $$
declare k public.venues; d public.venues; m float; kc text; dc text;
begin
  select * into k from public.venues where id = p_keep;
  select * into d from public.venues where id = p_drop;
  if k.id is null or d.id is null then return 'one of the two places is no longer in the app'; end if;
  if d.claimed_by is not null then return 'the copy to be removed has an owner'; end if;
  if k.test_only <> d.test_only then return 'one is a test place'; end if;
  if coalesce(k.district, '') <> coalesce(d.district, '') then return 'they are in different districts'; end if;
  kc := ' ' || coalesce(nullif(k.name_core, ''), lower(k.name)) || ' ';
  dc := ' ' || coalesce(nullif(d.name_core, ''), lower(d.name)) || ' ';
  if not (kc = dc or position(dc in kc) > 0 or position(kc in dc) > 0) then return 'the names don''t match closely enough'; end if;
  if k.lat is not null and d.lat is not null then
    m := 111000 * sqrt(power(k.lat - d.lat, 2) + power((k.lng - d.lng) * cos(radians(k.lat)), 2));
    if m > 150 then return 'the pins are ' || round(m::numeric) || ' m apart'; end if;
  end if;
  return null; -- same place
end $$;
revoke all on function public._muse_same_place(text, text) from public, anon, authenticated;

-- Apply one item. Returns 'done: …', 'skip: …' (nothing to do) or 'hold: …' (needs a person).
create or replace function public._muse_apply_item(it jsonb, p_force boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare k text := it->>'kind'; v public.venues; e public.events; s jsonb := coalesce(it->'set', '{}'::jsonb);
  why text; fid uuid; eid uuid; n int; nm text;
begin
  if k in ('venue_set', 'venue_close', 'venue_remove', 'venue_feed', 'showing_add', 'showing_cancel') then
    select * into v from public.venues where id = it->>'venue_id';
    if v.id is null then return 'skip: the place is no longer in the app'; end if;
    if v.claimed_by is not null and not p_force then return 'hold: the owner manages this place in the app'; end if;
  end if;

  if k = 'venue_set' then
    if not p_force and (s ? 'name' or s ? 'kind' or s ? 'lat') then return 'hold: name, type and pin changes are checked by a person'; end if;
    update public.venues x set
      name = case when s ? 'name' then s->>'name' else x.name end,
      kind = case when s ? 'kind' then s->>'kind' else x.kind end,
      lat = case when s ? 'lat' then (s->>'lat')::float else x.lat end,
      lng = case when s ? 'lng' then (s->>'lng')::float else x.lng end,
      hours = case when s ? 'hours' then s->'hours' else x.hours end,
      hours_lines = case when s ? 'hours' then array(select jsonb_array_elements_text(s->'hours_lines')) else x.hours_lines end,
      hours_changed_at = case when s ? 'hours' then now() else x.hours_changed_at end,
      phone = case when s ? 'phone' then nullif(s->>'phone', '') else x.phone end,
      website = case when s ? 'website' then nullif(s->>'website', '') else x.website end,
      links = case when s ? 'add_links' or s ? 'remove_links' then
        coalesce((select jsonb_agg(distinct l) from (
          select jsonb_array_elements_text(coalesce(x.links, '[]'::jsonb)) l union select jsonb_array_elements_text(coalesce(s->'add_links', '[]'::jsonb))) u
          where l not in (select jsonb_array_elements_text(coalesce(s->'remove_links', '[]'::jsonb)))), '[]'::jsonb) else x.links end,
      tags = case when s ? 'add_tags' or s ? 'remove_tags' then
        coalesce((select array_agg(distinct t) from unnest(coalesce(x.tags, '{}') || array(select jsonb_array_elements_text(coalesce(s->'add_tags', '[]'::jsonb)))) t
          where t not in (select jsonb_array_elements_text(coalesce(s->'remove_tags', '[]'::jsonb)))), '{}') else x.tags end
    where x.id = v.id;
    return 'done: ' || (select string_agg(key, ', ') from jsonb_object_keys(s) key where key not in ('hours_lines', 'lng'));

  elsif k = 'venue_feed' then
    perform public.admin_feed_add(v.id, it->>'url');
    return 'done: calendar feed added (it is tested before it is switched on)';

  elsif k = 'venue_close' then
    update public.closures set to_date = greatest(to_date, (it->>'to')::date), note = it->>'note'
      where kind = 'venue' and target = v.id and to_date >= (it->>'from')::date;
    get diagnostics n = row_count;
    if n = 0 then
      insert into public.closures (kind, target, from_date, to_date, note) values ('venue', v.id, (it->>'from')::date, (it->>'to')::date, it->>'note');
    end if;
    return 'done: closed until ' || (it->>'to');

  elsif k = 'venue_remove' then
    update public.venues set hidden = true where id = v.id;
    if not exists (select 1 from public.removed_profiles where kind = 'venue' and target_id = v.id and restored_at is null) then
      insert into public.removed_profiles (kind, target_id, name, district, reason, note)
      values ('venue', v.id, v.name, v.district, 'auto_closed', left(coalesce(it->>'note', 'Closed for good (Muse health check)'), 300));
    end if;
    return 'done: taken off the map (kept in Admin → Removed, so it can be brought back)';

  elsif k = 'venue_merge' then
    why := public._muse_same_place(it->>'keep', it->>'drop');
    if why is not null and (not p_force or why like 'one of the two%') then
      return case when why like 'one of the two%' then 'skip: ' else 'hold: ' end || why;
    end if;
    perform public.admin_merge('venue', it->>'keep', it->>'drop');
    return 'done: merged into ' || (it->>'keep');

  elsif k in ('event_change', 'event_cancel') then
    select * into e from public.events where id = (it->>'event_id')::uuid;
    if e.id is null then return 'skip: the show is no longer in the app'; end if;
    if e.cancelled_at is not null then return 'skip: the show is already cancelled'; end if;
    if not p_force then
      if e.posted_by is not null then return 'hold: the bar or act posted this show themselves'; end if;
      if exists (select 1 from public.venues where id in (e.venue_id, s->>'venue_id') and claimed_by is not null) then
        return 'hold: the owner manages this place in the app'; end if;
    end if;
    if k = 'event_cancel' then
      update public.events set cancelled_at = now(), cancel_reason = left(coalesce(nullif(it->>'reason', ''), 'The listing for this show says it is cancelled.'), 300)
        where id = e.id;
      return 'done: cancelled (people going are told; it doesn''t count against the bar or the act)';
    end if;
    if not exists (select 1 from public.venues where id = coalesce(s->>'venue_id', e.venue_id)) then return 'skip: the new place isn''t in the app'; end if;
    if not p_force and exists (select 1 from public.events o where o.id <> e.id and o.cancelled_at is null
        and o.venue_id = coalesce(s->>'venue_id', e.venue_id) and o.event_date = coalesce((s->>'date')::date, e.event_date)
        and public._show_key(o.title) = public._show_key(coalesce(s->>'title', e.title))) then
      return 'hold: after the change it would be the same as another show at that place';
    end if;
    update public.events x set
      venue_id = coalesce(s->>'venue_id', x.venue_id), title = coalesce(s->>'title', x.title),
      event_date = coalesce((s->>'date')::date, x.event_date), time_text = coalesce(s->>'time', x.time_text),
      descr = case when s ? 'descr' then nullif(s->>'descr', '') else x.descr end,
      source = coalesce(s->>'source', x.source), source_url = coalesce(s->>'source_url', x.source_url),
      act_ids = case when s ? 'act_ids' then array(select jsonb_array_elements_text(s->'act_ids')) else x.act_ids end,
      update_msg = 'Details updated from the listing', update_at = now()
    where x.id = e.id;
    return 'done: show updated';

  elsif k in ('showing_add', 'showing_cancel') then
    select id into fid from public.fixtures where id::text = it->>'fixture' or muse_ref = it->>'fixture' limit 1;
    if fid is null then return 'skip: the match isn''t in the app (yet)'; end if;
    if k = 'showing_add' then
      eid := public._showing_add(v.id, fid, nullif(it->>'note', ''), null);
      update public.events set source = left(coalesce(it->>'source', source), 80), source_url = coalesce(it->>'source_url', source_url) where id = eid and posted_by is null;
      return 'done: showing added';
    end if;
    select * into e from public.events where venue_id = v.id and fixture_id = fid and cancelled_at is null;
    if e.id is null then return 'skip: the app doesn''t list this showing'; end if;
    if e.posted_by is not null and not p_force then return 'hold: the bar added this showing themselves'; end if;
    update public.events set cancelled_at = now(), cancel_reason = 'The bar is no longer showing this match.' where id = e.id;
    return 'done: showing cancelled';

  elsif k = 'fixture_status' then
    update public.fixtures set status = it->>'status' where muse_ref = it->>'ref' and created_by is null and feed_ref is null;
    get diagnostics n = row_count;
    if n = 0 then return 'skip: the match comes from the league''s own site, or isn''t in the app'; end if;
    if it->>'status' = 'cancelled' then
      update public.events set cancelled_at = now(), cancel_reason = 'This match has been called off.'
        where fixture_id in (select id from public.fixtures where muse_ref = it->>'ref') and cancelled_at is null;
    end if;
    return 'done: match marked ' || (it->>'status');

  elsif k = 'deal_end' then
    update public.deals set to_date = public.cy_today() where id = (it->>'deal_id')::uuid and created_by is null and (to_date is null or to_date > public.cy_today());
    get diagnostics n = row_count;
    return case when n = 0 then 'skip: the deal is already over, or the bar posted it' else 'done: deal ended' end;

  elsif k = 'note' then
    return 'hold: ' || coalesce(it->>'why', 'for a person to look at');
  end if;
  return 'skip: unknown item kind ' || coalesce(k, '?');
end $$;
revoke all on function public._muse_apply_item(jsonb, boolean) from public, anon, authenticated;

-- Run a plan. Called once per Muse file by the GitHub Action (and again by an admin approving a held run).
create or replace function public._muse_exec(p jsonb, p_run text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare it jsonb; r text; up jsonb := null; done jsonb := '[]'::jsonb; holds int := 0; c record;
begin
  if jsonb_array_length(coalesce(p->'payload'->'venues', '[]')) + jsonb_array_length(coalesce(p->'payload'->'acts', '[]'))
     + jsonb_array_length(coalesce(p->'payload'->'events', '[]')) + jsonb_array_length(coalesce(p->'payload'->'deals', '[]'))
     + jsonb_array_length(coalesce(p->'payload'->'fixtures', '[]')) + jsonb_array_length(coalesce(p->'payload'->'showing_rules', '[]')) > 0 then
    up := public._muse_upsert(p->'payload');
  end if;
  for c in select x.value v from jsonb_array_elements(coalesce(p->'checks', '[]'::jsonb)) x loop
    insert into public.muse_venue_checks (venue_id, run_id, checked, status, confidence)
    values (c.v->>'venue_id', p_run, (c.v->>'checked')::date, c.v->>'status', (c.v->>'confidence')::int)
    on conflict (venue_id, run_id) do nothing;
  end loop;
  for it in select * from jsonb_array_elements(coalesce(p->'items', '[]'::jsonb)) loop
    if it->>'decision' = 'hold' then r := 'hold: ' || coalesce(it->>'reason', 'for a person to look at');
    else
      begin r := public._muse_apply_item(it, false);
      exception when others then r := 'hold: it failed (' || left(sqlerrm, 200) || ')';
      end;
    end if;
    if r like 'hold: %' then
      insert into public.muse_holds (run_id, kind, target, label, reason, item)
      values (p_run, it->>'kind', coalesce(it->>'venue_id', it->>'event_id', it->>'drop', it->>'ref'), coalesce(it->>'label', it->>'kind'), substr(r, 7), it);
      holds := holds + 1;
    end if;
    done := done || jsonb_build_object('key', it->>'key', 'label', it->>'label', 'outcome', r);
  end loop;
  -- Three cannot_verify answers in a row for one place: ask the admin whether to take it off.
  for c in select mc.venue_id, v.name from public.muse_venue_checks mc join public.venues v on v.id = mc.venue_id
           where mc.run_id = p_run and mc.status = 'cannot_verify' and not v.hidden loop
    if (select count(*) = 3 and bool_and(status = 'cannot_verify') from (select status from public.muse_venue_checks
          where venue_id = c.venue_id order by checked desc, run_id desc limit 3) t)
       and not exists (select 1 from public.muse_holds where kind = 'venue_remove' and target = c.venue_id and status = 'pending') then
      insert into public.muse_holds (run_id, kind, target, label, reason, item)
      values (p_run, 'venue_remove', c.venue_id, 'Take ' || c.name || ' off the map?', 'Muse couldn''t find any sign of it three checks in a row',
              jsonb_build_object('kind', 'venue_remove', 'venue_id', c.venue_id, 'note', 'No sign of it in three Muse checks in a row'));
      holds := holds + 1;
    end if;
  end loop;
  return jsonb_build_object('imported', up, 'items', done, 'held_for_admin', holds);
end $$;
revoke all on function public._muse_exec(jsonb, text) from public, anon, authenticated;

create or replace function public._muse_run(p jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare run text := p->>'run_id'; rep jsonb; adm uuid;
begin
  if run is null or p->>'kind' not in ('daily', 'health') then raise exception 'bad_plan'; end if;
  if exists (select 1 from public.muse_runs where run_id = run) then
    return jsonb_build_object('already', true, 'status', (select status from public.muse_runs where run_id = run),
                              'report', (select report from public.muse_runs where run_id = run));
  end if;
  if nullif(p->>'over_limit', '') is not null then
    insert into public.muse_runs (run_id, kind, status, plan, held_reason) values (run, p->>'kind', 'held', p, p->>'over_limit');
    return jsonb_build_object('held', true, 'why', p->>'over_limit');
  end if;
  -- admin_merge and admin_feed_add check is_admin(): run them as the first admin, for this transaction only.
  select user_id into adm from public.admins order by user_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  rep := public._muse_exec(p, run);
  insert into public.muse_runs (run_id, kind, status, plan, report) values (run, p->>'kind', 'applied', p, rep);
  insert into public.admin_log (admin_id, action, label, args)
    values (adm, 'muse_import', 'Muse file ' || run || ' imported: ' || jsonb_array_length(rep->'items') || ' changes looked at, ' || (rep->>'held_for_admin') || ' held for you',
            jsonb_build_object('run_id', run));
  return rep;
end $$;
revoke all on function public._muse_run(jsonb) from public, anon, authenticated;

-- ===== Admin → Muse =====
create or replace function public.admin_muse_queue() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'holds', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'run_id', h.run_id, 'kind', h.kind, 'target', h.target, 'label', h.label,
        'reason', h.reason, 'item', h.item, 'at', h.created_at,
        'place', (select name from public.venues where id = coalesce(h.item->>'venue_id', h.item->>'keep')),
        'drop_name', (select name from public.venues where id = h.item->>'drop'),
        'show', (select title || ' · ' || to_char(event_date, 'DD Mon') from public.events where id::text = h.item->>'event_id'))
        order by h.created_at) from public.muse_holds h where h.status = 'pending'), '[]'::jsonb),
    'runs', coalesce((select jsonb_agg(jsonb_build_object('run_id', r.run_id, 'kind', r.kind, 'why', r.held_reason, 'at', r.received_at,
        'items', jsonb_array_length(coalesce(r.plan->'items', '[]')),
        'adds', (select coalesce(sum(jsonb_array_length(value)), 0) from jsonb_each(coalesce(r.plan->'payload', '{}')) where jsonb_typeof(value) = 'array'))
        order by r.received_at) from public.muse_runs r where r.status = 'held'), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(x order by x->>'at' desc) from (select jsonb_build_object('run_id', run_id, 'status', status, 'at', received_at,
        'held', (report->>'held_for_admin')::int) x from public.muse_runs order by received_at desc limit 10) y), '[]'::jsonb));
end $$;
revoke all on function public.admin_muse_queue() from public, anon;
grant execute on function public.admin_muse_queue() to authenticated;

create or replace function public.admin_muse_decide(p_id bigint, p_ok boolean, p_note text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h public.muse_holds; r text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into h from public.muse_holds where id = p_id and status = 'pending' for update;
  if h.id is null then raise exception 'not_found'; end if;
  if p_ok then
    begin r := public._muse_apply_item(h.item, true);
    exception when others then r := 'failed: ' || left(sqlerrm, 200);
    end;
  else r := 'rejected'; end if;
  update public.muse_holds set status = case when not p_ok then 'rejected' when r like 'done:%' or r like 'skip:%' then 'applied' else 'failed' end,
    outcome = r, note = nullif(btrim(left(coalesce(p_note, ''), 300)), ''), decided_at = now(), decided_by = auth.uid() where id = h.id;
  perform public._admin_log('admin_muse_decide', jsonb_build_object('id', p_id, 'ok', p_ok), (case when p_ok then 'Approved' else 'Turned down' end) || ' Muse: ' || h.label);
  return jsonb_build_object('outcome', r);
end $$;
revoke all on function public.admin_muse_decide(bigint, boolean, text) from public, anon;
grant execute on function public.admin_muse_decide(bigint, boolean, text) to authenticated;

create or replace function public.admin_muse_run_decide(p_run text, p_ok boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.muse_runs; rep jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into r from public.muse_runs where run_id = p_run and status = 'held' for update;
  if r.run_id is null then raise exception 'not_found'; end if;
  if p_ok then rep := public._muse_exec(r.plan, r.run_id); end if;
  update public.muse_runs set status = case when p_ok then 'applied' else 'rejected' end, report = rep, decided_at = now(), decided_by = auth.uid() where run_id = p_run;
  perform public._admin_log('admin_muse_run_decide', jsonb_build_object('run', p_run, 'ok', p_ok), (case when p_ok then 'Let in' else 'Turned down' end) || ' the whole Muse file ' || p_run);
  return coalesce(rep, '{}'::jsonb);
end $$;
revoke all on function public.admin_muse_run_decide(text, boolean) from public, anon;
grant execute on function public.admin_muse_run_decide(text, boolean) to authenticated;

-- What Muse should learn from: admin decisions on its held rows (read by tools/muse_export.py with the database URL).
create or replace function public._muse_decisions(p_days int default 30) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('run_id', run_id, 'kind', kind, 'target', target, 'label', label, 'held_because', reason,
    'decision', case status when 'rejected' then 'turned down' else 'approved' end, 'admin_note', note, 'decided', decided_at::date) order by decided_at desc), '[]'::jsonb)
  from public.muse_holds where status in ('applied', 'rejected', 'failed') and decided_at > now() - make_interval(days => p_days);
$$;
revoke all on function public._muse_decisions(int) from public, anon, authenticated;

-- The Admin tab count.
do $$ declare d text := pg_get_functiondef('public.admin_waiting_counts()'::regprocedure); begin
  if position('''muse''' in d) = 0 then
    d := replace(d, '''merge'', (select count(*) from public.dup_checks where status = ''pending''),',
      '''merge'', (select count(*) from public.dup_checks where status = ''pending''),
    ''muse'', (select count(*) from public.muse_holds where status = ''pending'') + (select count(*) from public.muse_runs where status = ''held''),');
    if position('''muse''' in d) = 0 then raise exception 'admin_waiting_counts changed shape'; end if;
    execute d;
  end if;
end $$;

-- Items can point at a place, show act or match by Muse's own ID (CNV-/CNA-/CNF-) when it's new in the same file:
-- the adds run first, then each item's IDs are swapped for the app's IDs here.
create or replace function public._muse_resolve(it jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f text; x text;
begin
  foreach f in array array['venue_id', 'keep', 'drop'] loop
    if it ? f then select id into x from public.venues where id = it->>f or muse_id = it->>f order by (id = it->>f) desc limit 1;
      if x is not null then it := jsonb_set(it, array[f], to_jsonb(x)); end if; x := null; end if;
  end loop;
  if it->'set' ? 'venue_id' then select id into x from public.venues where id = it->'set'->>'venue_id' or muse_id = it->'set'->>'venue_id' order by (id = it->'set'->>'venue_id') desc limit 1;
    if x is not null then it := jsonb_set(it, '{set,venue_id}', to_jsonb(x)); end if; end if;
  if it->'set' ? 'act_ids' then
    it := jsonb_set(it, '{set,act_ids}', coalesce((select jsonb_agg(coalesce((select a.id from public.acts a where a.id = j or a.muse_id = j limit 1), j))
      from jsonb_array_elements_text(it->'set'->'act_ids') j), '[]'::jsonb));
  end if;
  return it;
end $$;
revoke all on function public._muse_resolve(jsonb) from public, anon, authenticated;

do $$ declare d text := pg_get_functiondef('public._muse_exec(jsonb,text)'::regprocedure); begin
  if position('_muse_resolve' in d) = 0 then
    d := replace(d, 'for it in select * from jsonb_array_elements(coalesce(p->''items'', ''[]''::jsonb)) loop',
                    'for it in select public._muse_resolve(x) from jsonb_array_elements(coalesce(p->''items'', ''[]''::jsonb)) x loop');
    if position('_muse_resolve' in d) = 0 then raise exception '_muse_exec changed shape'; end if;
    execute d;
  end if;
end $$;
