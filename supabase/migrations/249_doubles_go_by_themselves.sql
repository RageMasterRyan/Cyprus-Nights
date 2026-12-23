-- 249: the app uses the rules of 248, so doubles go by themselves and nobody has to press anything for it.
--
--  1. The check for doubles merges by those rules, and asks about a pair of names at a place once instead of once for every date.
--  2. A listing that turns out to be a show we have fills in what ours is missing: start time, link, performers.
--  3. When a bar's own website moves a show to another time, our show moves along instead of a second one appearing.
--  4. The check also runs as soon as Muse's file has been imported.
--  5. Every merge of two shows can be undone in Admin for 30 days, and the app then remembers that they are two shows.
--  6. A show an owner cancelled no longer comes back because a listing still has it.

-- The same question for two shows in the app. Also used when two places are merged (_merge_prep).
create or replace function public._dup_show_pair(p_a uuid, p_b uuid, out score real, out certain boolean, out likely boolean, out reason text, out pair text)
language plpgsql stable set search_path to '' as $f$
declare a public.events; b public.events; m record;
begin
  score := 0; certain := false; likely := false;
  select * into a from public.events where id = p_a; select * into b from public.events where id = p_b;
  if a.id is null or b.id is null then return; end if;
  pair := public._src_pair(a.source, b.source);
  select * into m from public._show_match(a.venue_id, a.event_date, a.title, a.time_text, a.source, a.posted_by, a.fixture_id, a.act_ids, b.title, b.time_text, b.source, b.posted_by, b.fixture_id, b.act_ids);
  certain := m.verdict in ('same', 'slot'); likely := certain or (m.verdict = 'ask' and m.rel in ('same', 'alike', 'near')); reason := m.why;
  score := case when likely then m.score else 0 end;
end $f$;

-- ---------------------------------------------------------------- merging, with a way back

-- Folds one show into another and returns what "Undo" needs. p_how: hand (the admin chose), same, or slot (other name, same start).
create or replace function public._dup_fold(p_keep uuid, p_drop uuid, p_how text default 'hand') returns jsonb language plpgsql security definer set search_path to '' as $f$
declare k public.events; d public.events; nm text; rk int; named boolean;
begin
  select * into k from public.events where id = p_keep; select * into d from public.events where id = p_drop;
  if k.id is null or d.id is null then raise exception 'no_such_show'; end if;
  perform set_config('cn.admin_logged', '1', true);  -- one line in the activity log per merge (the caller's), not one per row touched
  if p_how <> 'hand' then
    select concat_ws(' ', v.name, v.area, v.district) into nm from public.venues v where v.id = k.venue_id;
    rk := public._show_src_rank(k.source, k.posted_by); named := cardinality(public._title_words(k.title, nm)) > 0;
    -- other names for one start time: the better source is believed, so the other one's performers only come along when ours names nobody
    if p_how = 'slot' and cardinality(coalesce(d.act_ids, '{}')) > 0 and (rk = 0 or named or cardinality(coalesce(k.act_ids, '{}')) > 0) then
      update public.events set act_ids = '{}' where id = p_drop;
    end if;
  end if;
  perform public._merge_events(p_keep, p_drop);
  -- "Posted in the app by the bar" and "the bar's own website" don't point at a listing site
  if p_how <> 'hand' and rk <= 1 then update public.events set source_url = k.source_url where id = p_keep and source_url is distinct from k.source_url; end if;
  if p_how <> 'hand' and rk >= 2 and not named and cardinality(public._title_words(d.title, nm)) > 0 then
    update public.events set title = d.title where id = p_keep;  -- "Live music" becomes "SO DRIVE: Live at The Rose Pub"
  end if;
  update public.listing_finds f set status = 'duplicate' where f.status = 'added' and f.venue_id = d.venue_id and f.event_date = d.event_date and f.url = d.source_url and k.source_url is distinct from d.source_url;
  return jsonb_build_object('drop', to_jsonb(d), 'keep', jsonb_build_object('title', k.title, 'time_text', k.time_text, 'descr', k.descr, 'pic_url', k.pic_url, 'source_url', k.source_url,
    'muse_id', k.muse_id, 'fixture_id', k.fixture_id, 'series_id', k.series_id, 'act_ids', to_jsonb(coalesce(k.act_ids, '{}'))));
end $f$;

create or replace function public.admin_dup_undo(p_id bigint) returns jsonb language plpgsql security definer set search_path to '' as $f$
declare c public.dup_checks; d public.events; k jsonb; e public.events; vname text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.dup_checks where id = p_id for update;
  if not found or c.undo is null or c.status not in ('merged', 'auto_merged') then raise exception 'cannot_undo'; end if;
  d := jsonb_populate_record(null::public.events, c.undo->'drop'); k := c.undo->'keep';
  if d.event_date < public.cy_night() then raise exception 'show_over'; end if;
  if not exists (select 1 from public.venues where id = d.venue_id) or exists (select 1 from public.events where id = d.id) then raise exception 'cannot_undo'; end if;
  select * into e from public.events where id::text = c.kept_id for update;
  if e.id is not null then
    -- the kept show gives back what came from the other one; anything changed since then stays
    update public.events x set
        title = case when x.title = d.title then k->>'title' else x.title end,
        time_text = case when x.time_text = d.time_text then k->>'time_text' else x.time_text end,
        descr = case when x.descr is not distinct from d.descr then k->>'descr' else x.descr end,
        pic_url = case when x.pic_url is not distinct from d.pic_url then k->>'pic_url' else x.pic_url end,
        source_url = case when x.source_url is not distinct from d.source_url then k->>'source_url' else x.source_url end,
        muse_id = case when x.muse_id is not distinct from d.muse_id then k->>'muse_id' else x.muse_id end,
        fixture_id = case when x.fixture_id is not distinct from d.fixture_id then (k->>'fixture_id')::uuid else x.fixture_id end,
        series_id = case when x.series_id is not distinct from d.series_id then k->>'series_id' else x.series_id end,
        act_ids = array(select y from unnest(x.act_ids) y where not (y = any (coalesce(d.act_ids, '{}'))) or k->'act_ids' ? y)
      where x.id = e.id;
  end if;
  delete from public.removed_shows r where r.event_id = d.id or (r.venue_id = d.venue_id and r.event_date = d.event_date and r.title_key = public._show_key(d.title));
  d.updated_at := now();
  perform set_config('cn.admin_logged', '1', true); perform set_config('cn.quiet_shows', '1', true);  -- followers heard about this show when it first came in
  insert into public.events select (d).*;
  if not exists (select 1 from public.events where id = d.id) then raise exception 'cannot_undo'; end if;
  update public.schedule_finds f set event_id = d.id where f.venue_id = d.venue_id and f.event_date = d.event_date and f.event_id = e.id and public._sched_norm(f.title) = public._sched_norm(d.title)
     and public._sched_norm(d.title) <> public._sched_norm(k->>'title');
  update public.listing_finds f set status = 'added' where f.status = 'duplicate' and f.venue_id = d.venue_id and f.event_date = d.event_date and f.url = d.source_url;
  update public.dup_checks set status = 'not_dup', undo = null, kept_id = null, decided_at = now(), decided_by = auth.uid(), venue_id = d.venue_id,
      title_key = public._dup_key(d.title, coalesce(k->>'title', e.title)), a_id = least(d.id::text, coalesce(e.id::text, c.kept_id)), b_id = greatest(d.id::text, coalesce(e.id::text, c.kept_id)) where id = p_id;
  select name into vname from public.venues where id = d.venue_id;
  perform public._admin_log('admin_dup_undo', jsonb_build_object('p_id', p_id), d.title || ' is its own show again, at ' || coalesce(vname, '?'));
  return jsonb_build_object('ok', true, 'title', d.title, 'date', d.event_date, 'venue', vname);
end $f$;

-- A show that is only put back (Undo) isn't news for followers.
do $do$
declare d text := pg_get_functiondef('public._notify_followers()'::regprocedure); a text := E'begin\n  insert into public.notifications';
begin
  if position('cn.quiet_shows' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_notify_followers changed shape'; end if;
  execute replace(d, a, E'begin\n  if current_setting(\'cn.quiet_shows\', true) = \'1\' then return null; end if;\n  insert into public.notifications');
end $do$;

-- ---------------------------------------------------------------- the check itself

-- Merges one pair the check is sure about and writes down what it did. The better source stays; between equals the one that lists the most.
create or replace function public._dup_settle(p_a uuid, p_b uuid, p_how text, p_score real, p_why text, p_dry boolean) returns jsonb language plpgsql security definer set search_path to '' as $f$
declare k public.events; d public.events; keep uuid; snap jsonb;
begin
  select e.id into keep from public.events e where e.id in (p_a, p_b)
    order by public._show_src_rank(e.source, e.posted_by),
             (select count(*) from public.events o where public._src_group(o.source) = public._src_group(e.source)) desc,
             (select count(*) from public.going g where g.event_id = e.id) desc, e.created_at limit 1;
  select * into k from public.events where id = keep; select * into d from public.events where id = case when keep = p_a then p_b else p_a end;
  if p_dry then
    return jsonb_build_object('drop', d.id, 'would', jsonb_build_array(jsonb_build_object('what', 'merge', 'venue', k.venue_id, 'date', k.event_date, 'keep', k.title || ' · ' || k.time_text, 'drop', d.title || ' · ' || d.time_text, 'why', p_why)));
  end if;
  snap := public._dup_fold(k.id, d.id, p_how);
  insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_a, src_b, src_pair, kept_id, dropped_label, decided_at, venue_id, title_key, undo)
    values ('show', p_a::text, p_b::text, p_score, p_why, true, 'auto_merged', case when p_a = k.id then k.source else d.source end, case when p_b = k.id then k.source else d.source end,
            public._src_pair(k.source, d.source), k.id::text, d.title || ' · ' || to_char(d.event_date, 'FMDD Mon') || ' · ' || coalesce(d.time_text, ''), now(), k.venue_id, public._dup_key(k.title, d.title), snap)
    on conflict (kind, a_id, b_id) do update set status = 'auto_merged', reason = excluded.reason, kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now(), certain = true,
            venue_id = excluded.venue_id, title_key = excluded.title_key, undo = excluded.undo;
  delete from public.dup_checks where kind = 'overlap' and a_id = p_a::text and b_id = p_b::text and status = 'pending';
  return jsonb_build_object('drop', d.id, 'would', '[]'::jsonb);
end $f$;

create or replace function public._dup_scan_shows(p_dry boolean default false) returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '60s' as $f$
declare r record; m record; k public.events; d public.events; snap jsonb; key text; knd text; today date := (now() at time zone 'Asia/Nicosia')::date;
        merged int := 0; flagged int := 0; checked int := 0; n_over int := 0; clashes int := 0; gone uuid[] := '{}'; would jsonb := '[]'; asked uuid[] := '{}';
        la uuid[] := '{}'; lb uuid[] := '{}'; ls real[] := '{}';
begin
  if not p_dry then
    update public.dup_checks c set status = 'gone', decided_at = now() where c.kind in ('show', 'overlap', 'act_clash') and c.status = 'pending'
      and (not exists (select 1 from public.events e where e.id::text = c.a_id and e.cancelled_at is null)
        or not exists (select 1 from public.events e where e.id::text = c.b_id and e.cancelled_at is null));
    update public.dup_checks set undo = null where undo is not null and decided_at < now() - interval '30 days';
  end if;
  -- First the pairs whose names match, then the ones that only start together. So "Boxing Day live music" at 14:00 goes to our Boxing Day
  -- show at 15:00 and not to the jam session at 14:00.
  for r in select a.id aid, b.id bid
             from public.events a join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date and a.id < b.id
            where a.event_date >= today and a.cancelled_at is null and b.cancelled_at is null
              and (a.fixture_id is null or b.fixture_id is null)  -- two matches are never one show
              and not exists (select 1 from public.dup_checks c where c.kind in ('show', 'overlap') and c.a_id = a.id::text and c.b_id = b.id::text and c.status <> 'pending')
            order by a.event_date, a.created_at, a.id, b.id loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    select * into k from public.events where id = r.aid; select * into d from public.events where id = r.bid;
    checked := checked + 1;
    select * into m from public._show_match(k.venue_id, k.event_date, k.title, k.time_text, k.source, k.posted_by, k.fixture_id, k.act_ids, d.title, d.time_text, d.source, d.posted_by, d.fixture_id, d.act_ids);
    if m.verdict = 'same' then
      snap := public._dup_settle(r.aid, r.bid, m.verdict, m.score, m.why, p_dry);
      gone := gone || (snap->>'drop')::uuid; merged := merged + 1; would := would || (snap->'would');
    elsif m.verdict in ('slot', 'ask') then la := la || r.aid; lb := lb || r.bid; ls := ls || m.score;
    elsif not p_dry then delete from public.dup_checks where kind in ('show', 'overlap') and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
    end if;
  end loop;
  for r in select u.aid, u.bid from unnest(la, lb, ls) with ordinality u(aid, bid, sc, n) order by u.sc desc, u.n loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    select * into k from public.events where id = r.aid; select * into d from public.events where id = r.bid;  -- as they are now, after the first round
    select * into m from public._show_match(k.venue_id, k.event_date, k.title, k.time_text, k.source, k.posted_by, k.fixture_id, k.act_ids, d.title, d.time_text, d.source, d.posted_by, d.fixture_id, d.act_ids);
    key := public._dup_key(k.title, d.title);
    if m.verdict in ('same', 'slot') then
      snap := public._dup_settle(r.aid, r.bid, m.verdict, m.score, m.why, p_dry);
      gone := gone || (snap->>'drop')::uuid; merged := merged + 1; would := would || (snap->'would');
    elsif m.verdict = 'ask' then
      knd := case when m.rel in ('same', 'alike', 'near') then 'show' else 'overlap' end;
      -- Each pair of names at a place is asked about once, not once for every date, and each show is in one question at a time:
      -- three listings of one evening are one question, not three. If there's still something to ask after the answer, that comes next.
      if exists (select 1 from public.dup_checks c where c.status = 'pending' and c.kind in ('show', 'overlap') and c.venue_id = k.venue_id and c.title_key = key and (c.a_id <> r.aid::text or c.b_id <> r.bid::text))
         or array[r.aid, r.bid] && asked then
        if not p_dry then delete from public.dup_checks where kind in ('show', 'overlap') and a_id = r.aid::text and b_id = r.bid::text and status = 'pending'; end if;
        continue;
      end if;
      asked := asked || r.aid || r.bid;
      if knd = 'show' then flagged := flagged + 1; else n_over := n_over + 1; end if;
      if p_dry then
        would := would || jsonb_build_object('what', 'ask', 'venue', k.venue_id, 'date', k.event_date, 'keep', k.title || ' · ' || k.time_text, 'drop', d.title || ' · ' || d.time_text, 'why', m.why); continue;
      end if;
      insert into public.dup_checks (kind, a_id, b_id, score, reason, src_a, src_b, src_pair, venue_id, title_key)
        values (knd, r.aid::text, r.bid::text, m.score, m.why, k.source, d.source, public._src_pair(k.source, d.source), k.venue_id, key)
        on conflict (kind, a_id, b_id) do update set score = excluded.score, reason = excluded.reason, venue_id = excluded.venue_id, title_key = excluded.title_key where public.dup_checks.status = 'pending';
      delete from public.dup_checks where kind in ('show', 'overlap') and kind <> knd and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
    elsif not p_dry then
      delete from public.dup_checks where kind in ('show', 'overlap') and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
    end if;
  end loop;
  for r in select a.id aid, b.id bid, a.source sa, b.source sb,
                  (select string_agg(x.name, ', ') from public.acts x where x.id = any(a.act_ids) and x.id = any(b.act_ids)) who
             from public.events a join public.events b on b.event_date = a.event_date and a.id < b.id and b.venue_id <> a.venue_id and a.act_ids && b.act_ids
            where a.event_date >= today and a.cancelled_at is null and b.cancelled_at is null
              and public._show_start(a.event_date, a.time_text) is not null and public._show_start(b.event_date, b.time_text) is not null
              and public._show_start(a.event_date, a.time_text) < coalesce(public._show_end(b.event_date, b.time_text), public._show_start(b.event_date, b.time_text) + interval '2 hours')
              and public._show_start(b.event_date, b.time_text) < coalesce(public._show_end(a.event_date, a.time_text), public._show_start(a.event_date, a.time_text) + interval '2 hours')
              and not exists (select 1 from public.dup_checks c where c.kind = 'act_clash' and c.a_id = a.id::text and c.b_id = b.id::text) loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    clashes := clashes + 1;
    if p_dry then continue; end if;
    insert into public.dup_checks (kind, a_id, b_id, reason, src_a, src_b, src_pair)
      values ('act_clash', r.aid::text, r.bid::text, coalesce(r.who, 'An act') || ' is listed at two places at the same time',
              public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text), public._src_pair(r.sa, r.sb));
  end loop;
  return jsonb_build_object('checked', checked, 'merged', merged, 'flagged', flagged, 'overlaps', n_over, 'clashes', clashes, 'dry', p_dry,
    'waiting', (select count(*) from public.dup_checks where kind in ('show', 'overlap', 'act_clash') and status = 'pending')) || case when p_dry then jsonb_build_object('would', would) else '{}'::jsonb end;
end $f$;

create or replace function public.admin_dup_decide(p_id bigint, p_action text, p_keep text default null) returns jsonb language plpgsql security definer set search_path to '' as $f$
declare c public.dup_checks; other text; lbl text; kv text; dv text; kname text; scan jsonb; snap jsonb;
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
  if c.kind in ('show', 'overlap') then snap := public._dup_fold(p_keep::uuid, other::uuid, 'hand');
  else perform public.admin_merge(c.kind, p_keep, other); end if;
  update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid(), undo = snap,
      venue_id = coalesce(venue_id, snap->'drop'->>'venue_id'), title_key = coalesce(title_key, public._dup_key(snap->'drop'->>'title', snap->'keep'->>'title')) where id = p_id;
  perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
    'Merged duplicate ' || c.kind || ': ' || coalesce(lbl, '?') || ' into ' || coalesce(public._dup_side(c.kind, p_keep)->>'name', '?'));
  -- the same two shows on other dates follow straight away
  if c.kind in ('show', 'overlap') and exists (select 1 from public.events a join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date and a.id < b.id
       where a.venue_id = snap->'drop'->>'venue_id' and a.event_date >= public.cy_night() and a.cancelled_at is null and b.cancelled_at is null
         and public._dup_key(a.title, b.title) = (select title_key from public.dup_checks where id = p_id)) then
    scan := public._dup_scan_shows(false);
  end if;
  return jsonb_build_object('ok', true) || case when scan is null then '{}'::jsonb else jsonb_build_object('scan', scan) end;
end $f$;

create or replace function public.admin_show_merge(p_keep uuid, p_drop uuid) returns jsonb language plpgsql security definer set search_path to '' as $f$
declare k record; d record; snap jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then raise exception 'same_show'; end if;
  select e.*, v.name vname into k from public.events e left join public.venues v on v.id = e.venue_id where e.id = p_keep;
  select e.*, v.name vname into d from public.events e left join public.venues v on v.id = e.venue_id where e.id = p_drop;
  if k.id is null or d.id is null then raise exception 'not_found'; end if;
  snap := public._dup_fold(p_keep, p_drop, 'hand');
  insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_a, src_b, src_pair, kept_id, dropped_label, found_at, decided_at, decided_by, venue_id, title_key, undo)
  values ('show', least(p_keep::text, p_drop::text), greatest(p_keep::text, p_drop::text), 1, 'Merged by hand from the show page or merge tool', true, 'merged',
    case when p_keep < p_drop then k.source else d.source end, case when p_keep < p_drop then d.source else k.source end, public._src_pair(k.source, d.source), p_keep::text,
    left(d.title || ' · ' || coalesce(d.vname, '') || ' · ' || d.event_date, 200), now(), now(), auth.uid(),
    case when k.venue_id = d.venue_id then k.venue_id end, case when k.venue_id = d.venue_id then public._dup_key(k.title, d.title) end, snap)
  on conflict (kind, a_id, b_id) do update set status = 'merged', kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now(), decided_by = auth.uid(),
    venue_id = excluded.venue_id, title_key = excluded.title_key, undo = excluded.undo;
  perform public._admin_log('admin_show_merge', jsonb_build_object('keep', p_keep, 'drop', p_drop, 'dropped', d.title), k.title);
  return jsonb_build_object('kept', k.title, 'date', k.event_date, 'venue', k.vname);
end $f$;

create or replace function public.admin_dup_list(p_what text) returns jsonb language plpgsql security definer set search_path to '' as $f$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'score', round(c.score::numeric, 2), 'reason', c.reason, 'pair', c.src_pair,
        'a', public._dup_side(c.kind, c.a_id), 'b', public._dup_side(c.kind, c.b_id)) order by c.score desc, c.id), '[]')
      from (select * from public.dup_checks where status = 'pending' and ((p_what = 'shows' and kind in ('show', 'overlap', 'act_clash')) or (p_what = 'places' and kind in ('venue', 'act')))
            order by score desc limit 80) c),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'status', c.status, 'reason', c.reason, 'pair', c.src_pair, 'dropped', c.dropped_label,
        'was', c.undo->'keep'->>'title', 'kept', public._dup_side(c.kind, c.kept_id), 'at', c.decided_at, 'undo', c.undo is not null and (c.undo->'drop'->>'event_date')::date >= public.cy_night(),
        'place', (select v.name from public.venues v where v.id = c.venue_id),
        'names', case when c.status = 'not_dup' then jsonb_build_array(public._dup_side(c.kind, c.a_id)->>'name', public._dup_side(c.kind, c.b_id)->>'name') end) order by c.decided_at desc), '[]')
      from (select * from public.dup_checks where status in ('merged', 'auto_merged', 'not_dup') and ((p_what = 'shows' and kind in ('show', 'overlap', 'act_clash')) or (p_what = 'places' and kind in ('venue', 'act')))
            order by decided_at desc limit 40) c),
    'stats', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'pair', src_pair, 'merged', m, 'auto', au, 'not_dup', nd, 'waiting', w, 'weight', public._dup_weight(kind, src_pair))
        order by m + au + nd + w desc), '[]')
      from (select kind, src_pair, count(*) filter (where status = 'merged') m, count(*) filter (where status = 'auto_merged') au,
                   count(*) filter (where status = 'not_dup') nd, count(*) filter (where status = 'pending') w
              from public.dup_checks where (p_what = 'shows' and kind in ('show', 'overlap', 'act_clash')) or (p_what = 'places' and kind in ('venue', 'act')) group by 1, 2) s));
end $f$;

-- ---------------------------------------------------------------- new listings

-- A listing for a show we have: ours gets what it is missing. What an owner or act wrote stays as they wrote it.
create or replace function public._show_fill(p_event uuid, p_time text, p_link text, p_acts jsonb default '[]') returns void language plpgsql security definer set search_path to '' as $f$
declare e public.events; ids text[] := '{}'; nm text; r record; newtime boolean;
begin
  select * into e from public.events where id = p_event;
  if e.id is null or public._show_src_rank(e.source, e.posted_by) = 0 then return; end if;
  if cardinality(coalesce(e.act_ids, '{}')) = 0 and e.fixture_id is null then
    for nm in select btrim(value) from jsonb_array_elements_text(coalesce(p_acts, '[]'::jsonb)) loop
      if nm = '' then continue; end if;
      r := public._act_resolve(nm);
      if r.verdict = 'link' and r.act_id <> all (ids) then ids := ids || r.act_id; end if;
    end loop;
  end if;
  newtime := public._show_start(e.event_date, e.time_text) is null and public._show_start(e.event_date, p_time) is not null;
  if public._show_src_rank(e.source, e.posted_by) = 1 then p_link := null; end if;  -- the bar's own website keeps its own link
  if newtime or (e.source_url is null and p_link is not null) or cardinality(ids) > 0 then
    update public.events x set time_text = case when newtime then left(p_time, 40) else x.time_text end, source_url = coalesce(x.source_url, p_link),
           act_ids = case when cardinality(ids) > 0 then ids else x.act_ids end where x.id = p_event;
  end if;
end $f$;

create or replace function public._sched_save(p_venue text, p_items jsonb, p_partial boolean default false, p_source text default 'venue website') returns integer language plpgsql security definer set search_path to '' as $f$
declare it jsonb; d date; t text; nt text; tm text; st timestamptz; lnk text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
  nm text; r record; m record; acts text[]; asks text[][]; eid uuid; maxd date; ev record; owner uuid; vname text; x text[]; added uuid[] := '{}';
  src text := coalesce(p_source, 'venue website'); rk int := public._show_src_rank(coalesce(p_source, 'venue website'), null);
begin
  select name, claimed_by into vname, owner from public.venues where id = p_venue;
  if not found then return 0; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    t := left(btrim(coalesce(it->>'title','')), 140);
    if d is null or d < today or d > today + 120 or t = '' then continue; end if;
    nt := public._sched_norm(t);
    if nt = '' then continue; end if;
    tm := nullif(left(btrim(coalesce(it->>'time','')), 40), ''); st := public._show_start(d, tm);
    lnk := case when it->>'url' ~ '^https?://\S+$' then it->>'url' end;

    -- The bar's own website has moved a show we took from it to another time: ours moves along.
    if rk = 1 and not p_partial and st is not null then
      select e.id, e.time_text, public._show_start(d, e.time_text) was into ev from public.events e
       where e.venue_id = p_venue and e.event_date = d and e.cancelled_at is null and e.posted_by is null and public._src_group(e.source) = public._src_group(src)
         and public._sched_norm(e.title) = nt and public._show_start(d, e.time_text) is distinct from st
         and not exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = it->>'date' and public._sched_norm(left(btrim(coalesce(i.value->>'title','')), 140)) = nt
               and public._show_start(d, i.value->>'time') is not distinct from public._show_start(d, e.time_text))
         and not exists (select 1 from public.events o where o.venue_id = p_venue and o.event_date = d and o.cancelled_at is null and o.id <> e.id
               and public._sched_norm(o.title) = nt and public._show_start(d, o.time_text) = st)
       limit 1;
      if found then
        update public.events e set time_text = tm,
               update_msg = case when ev.was is null then e.update_msg else left('The bar’s website now says ' || tm || ' (it was ' || e.time_text || ').', 140) end,
               update_at = case when ev.was is null then e.update_at else now() end where e.id = ev.id;
        update public.schedule_finds f set time_text = tm where f.event_id = ev.id;
        continue;
      end if;
    end if;

    -- A show we have. A better source (the bar's own website) is added all the same: the check for doubles then folds ours into it.
    m := null;
    select e.id, e.cancelled_at, public._show_src_rank(e.source, e.posted_by) erk, q.verdict, q.gap into m
      from public.events e cross join lateral public._show_match(p_venue, d, e.title, e.time_text, e.source, e.posted_by, e.fixture_id, e.act_ids, t, tm, src, null, null, '{}') q
     where e.venue_id = p_venue and e.event_date = d and q.verdict = 'same'
     order by (e.cancelled_at is null) desc, q.gap nulls last limit 1;
    if m.id is not null and (m.cancelled_at is not null or rk > 1 or m.erk <= rk) then
      if m.cancelled_at is null then perform public._show_fill(m.id, tm, lnk, it->'acts'); end if;
      continue;
    end if;
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and public._dup_same_show(d, f.title, f.time_text, t, it->>'time')) then continue; end if;

    acts := '{}'; asks := '{}';
    for nm in select btrim(value) from jsonb_array_elements_text(coalesce(it->'acts','[]'::jsonb)) loop
      if nm = '' then continue; end if;
      r := public._act_resolve(nm);
      if r.verdict = 'link' and not r.act_id = any(acts) then acts := acts || r.act_id;
      elsif r.verdict in ('ask','new') then asks := asks || array[[left(nm,80), coalesce(r.suggest,'')]]; end if;
    end loop;
    eid := null;
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by)
      values (p_venue, acts, t, d, coalesce(tm, 'time not published'), src, null)
      returning id into eid;
    insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
      values (p_venue, d, t, tm, nullif(it->>'url',''), 'added', now(), eid)
      on conflict do nothing;
    if eid is null then continue; end if;  -- the team took this show off before (removed_shows)
    made := made + 1; added := added || eid;
    if cardinality(asks) > 0 then
      foreach x slice 1 in array asks loop
        insert into public.act_queue (name, name_norm, suggest_act, venue_id, event_ids)
          values (x[1], public._sched_norm(x[1]), nullif(x[2],''), p_venue, array[eid])
          on conflict (name_norm) where status = 'pending' do update set event_ids = public.act_queue.event_ids || eid;
      end loop;
    end if;
  end loop;

  select max((value->>'date')::date) into maxd from jsonb_array_elements(coalesce(p_items,'[]'::jsonb))
    where (value->>'date') ~ '^\d{4}-\d\d-\d\d$';
  if not p_partial and maxd is not null and maxd >= today then
    delete from public.schedule_gone g using public.events e where g.event_id = e.id and g.status = 'pending' and g.venue_id = p_venue
      and exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = e.event_date::text and public._sched_same(e.title, i.value->>'title'));
    for ev in select e.* from public.events e where e.venue_id = p_venue and e.source = 'venue website' and e.cancelled_at is null
        and exists (select 1 from public.schedule_finds sf where sf.event_id = e.id)
        and e.event_date between today and maxd
        and (e.event_date > today or public._show_start(e.event_date, e.time_text) > now())  -- some sites drop a show once it has started
        and not exists (select 1 from public.schedule_gone g where g.event_id = e.id)
        and not exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = e.event_date::text and public._sched_same(e.title, i.value->>'title')) loop
      insert into public.schedule_gone (event_id, venue_id) values (ev.id, p_venue);
      if owner is not null then
        insert into public.notifications (user_id, kind, body, venue_id, event_id) values (owner, 'sched_removed',
          '“' || ev.title || '” on ' || trim(to_char(ev.event_date, 'Dy FMDD Mon')) || ' is no longer on ' || vname
          || '’s website. If it’s been cancelled, cancel it in the app too, so nobody turns up for it.', p_venue, ev.id);
      end if;
    end loop;
  end if;
  perform public._sched_tell(added, true);
  return made;
end $f$;

-- ---------------------------------------------------------------- Muse's file: look for doubles as soon as it is in

create or replace function public._muse_run(p jsonb) returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '60s' as $f$
declare run text := p->>'run_id'; rep jsonb; adm uuid; dup jsonb;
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
  select user_id into adm from public.admins order by user_id limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', adm::text, true);
  rep := public._muse_exec(p, run);
  begin dup := public._dup_scan_shows(false); exception when others then dup := jsonb_build_object('error', left(sqlerrm, 300)); end;
  rep := rep || jsonb_build_object('duplicates', dup);
  insert into public.muse_runs (run_id, kind, status, plan, report) values (run, p->>'kind', 'applied', p, rep);
  insert into public.admin_log (admin_id, action, label, args)
    values (adm, 'muse_import', 'Muse file ' || run || ' imported: ' || jsonb_array_length(rep->'items') || ' changes looked at, ' || (rep->>'held_for_admin') || ' held for you'
              || case when coalesce((dup->>'merged')::int, 0) > 0 then ', ' || (dup->>'merged') || ' shows we already had merged' else '' end,
            jsonb_build_object('run_id', run));
  return rep;
end $f$;

-- A row from Muse that is a show we have: by the same rules. Until now a half-similar title was enough, so "Ayia Napa Marina Christmas
-- Market" counted as "Ayia Napa Marina Santa Run". Ours also gets the start time and link it lacks.
do $do$
declare d text := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure);
  a text := $a$      select * into ex from events e where e.venue_id = vid and e.event_date = (r->>'date')::date and e.muse_id is null
        and similarity(lower(e.title), lower(r->>'title')) >= 0.4 limit 1;
      if found then
        update events set muse_id = r->>'muse_id' where id = ex.id;$a$;
  b text := $b$      select e.* into ex from events e cross join lateral _show_match(vid, e.event_date, e.title, e.time_text, e.source, e.posted_by, e.fixture_id, e.act_ids,
          r->>'title', r->>'time', 'a public listing (' || (r->>'source') || ')', null, null, case when aid is not null then array[aid] else '{}' end) q
        where e.venue_id = vid and e.event_date = (r->>'date')::date and e.muse_id is null and q.verdict = 'same' order by (e.cancelled_at is null) desc, q.gap nulls last limit 1;
      if found then
        update events set muse_id = r->>'muse_id' where id = ex.id;
        if ex.cancelled_at is null then perform _show_fill(ex.id, r->>'time', case when r->>'source_url' ~ '^https?://\S+$' then r->>'source_url' end); end if;$b$;
begin
  if position('_show_match' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_muse_upsert changed shape'; end if;
  execute replace(d, a, b);
end $do$;

-- When two places are merged, what the owner said about their shows moves along.
do $do$
declare d text := pg_get_functiondef('public._merge_prep(text,text)'::regprocedure); a text := '[''site_status'',''venue_id''], ';
begin
  if position('dup_checks' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_merge_prep changed shape'; end if;
  execute replace(d, a, a || '[''dup_checks'',''venue_id''], ');
end $do$;

-- ---------------------------------------------------------------- who may call what

revoke all on function public._dup_fold(uuid, uuid, text), public._dup_settle(uuid, uuid, text, real, text, boolean), public._show_fill(uuid, text, text, jsonb), public.admin_dup_undo(bigint) from public, anon, authenticated;
grant execute on function public._dup_fold(uuid, uuid, text), public._dup_settle(uuid, uuid, text, real, text, boolean), public._show_fill(uuid, text, text, jsonb), public.admin_dup_undo(bigint) to service_role;
grant execute on function public.admin_dup_undo(bigint) to authenticated;

-- ---------------------------------------------------------------- one wrong merge put right

-- 30 December at Ayia Napa Marina: the old rule folded the Christmas Market into the Santa Run, because both titles start with the marina's name.
do $do$
declare run public.events;
begin
  select * into run from public.events where venue_id = 'ayia-napa-marina' and event_date = '2026-12-30' and title = 'Ayia Napa Marina Santa Run' and cancelled_at is null;
  if run.id is null or exists (select 1 from public.events where venue_id = 'ayia-napa-marina' and event_date = '2026-12-30' and title = 'Ayia Napa Marina Christmas Market') then return; end if;
  update public.events set muse_id = null where id = run.id;
  insert into public.events (venue_id, title, event_date, time_text, source, source_url, muse_id, created_at)
    select venue_id, title, '2026-12-30', time_text, source, source_url, run.muse_id, created_at from public.events
     where venue_id = 'ayia-napa-marina' and event_date = '2026-12-29' and title = 'Ayia Napa Marina Christmas Market' and cancelled_at is null limit 1;
  update public.dup_checks set status = 'not_dup', reason = 'Two different events: the Christmas Market was put back', kept_id = null, decided_at = now()
   where kind = 'show' and status = 'auto_merged' and dropped_label like 'Ayia Napa Marina Christmas Market · 30 Dec%';
end $do$;
