-- Public listings: no more one-by-one confirming. A show the matcher is not sure about is
-- rejected and kept (status 'rejected'). When one place has been rejected 20+ times it is
-- flagged for the admin, who can: link it to a place we have (merge), add it as a new place
-- (with map coordinates), or reject it with a private reason. Every answer is remembered in
-- listing_place_answers, so future listings at that place go straight in or are skipped.
-- Statuses in listing_finds: added, duplicate, rejected (auto, not sure), dismissed (place rejected by the admin).

alter table public.listing_place_answers add column if not exists reason text, add column if not exists label text;

alter table public.listing_finds drop constraint if exists listing_finds_status_check;
alter table public.listing_finds add constraint listing_finds_status_check check (status in ('waiting', 'added', 'dismissed', 'duplicate', 'rejected'));
update public.listing_finds set status = 'rejected' where status = 'waiting';

create or replace function public._listing_save(p_source text, p_items jsonb)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare it jsonb; d date; m record; n_new int := 0; n_rej int := 0; today date := (now() at time zone 'Asia/Nicosia')::date; got int; st text;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    if d is null or d < today or d > today + 120 or coalesce(it->>'title','') = '' or coalesce(it->>'ref','') = '' then continue; end if;
    if exists (select 1 from public.listing_finds where source = p_source and ref = it->>'ref') then continue; end if;
    m := public._venue_for_listing(it->>'place', (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'district');
    got := 0;
    if m.sure then
      got := public._sched_save(m.venue, jsonb_build_array(it), true, p_source);
      st := case when got > 0 then 'added' else 'duplicate' end; n_new := n_new + got;
    elsif exists (select 1 from public.listing_place_answers a where a.place_norm = public._place_norm(it->>'place') and a.venue_id is null) then
      st := 'dismissed';
    else st := 'rejected'; n_rej := n_rej + 1; end if;
    insert into public.listing_finds (source, ref, title, event_date, time_text, place, district, lat, lng, url, acts, venue_id, score, status, decided_at)
    values (p_source, it->>'ref', left(it->>'title', 140), d, nullif(left(coalesce(it->>'time',''), 40), ''), left(it->>'place', 200), it->>'district',
            (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', coalesce(it->'acts', '[]'), m.venue, m.score, st, now())
    on conflict do nothing;
  end loop;
  return jsonb_build_object('new', n_new, 'rejected', n_rej);
end $$;

-- Re-run the matcher over rejected upcoming shows (after new places or answers).
create or replace function public._listing_rematch()
returns jsonb language plpgsql security definer set search_path to '' as $$
declare f public.listing_finds; m record; got int; n_add int := 0; n_gone int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  for f in select * from public.listing_finds where status in ('waiting', 'rejected') and event_date >= today loop
    m := public._venue_for_listing(f.place, f.lat, f.lng, f.district);
    if m.sure then
      got := public._sched_save(m.venue, jsonb_build_array(jsonb_build_object('date', f.event_date, 'title', f.title,
               'time', f.time_text, 'url', f.url, 'acts', f.acts)), true, f.source);
      update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = m.venue, score = m.score, decided_at = now() where id = f.id;
      n_add := n_add + 1;
    elsif exists (select 1 from public.listing_place_answers a where a.place_norm = public._place_norm(f.place) and a.venue_id is null) then
      update public.listing_finds set status = 'dismissed', decided_at = now() where id = f.id; n_gone := n_gone + 1;
    elsif m.venue is distinct from f.venue_id then
      update public.listing_finds set venue_id = m.venue, score = m.score where id = f.id;
    end if;
  end loop;
  return jsonb_build_object('matched', n_add, 'dismissed', n_gone);
end $$;

-- Places to review (20+ rejected shows, no answer yet), every other auto-rejected place, and the places the admin rejected.
create or replace function public.admin_listing_places()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return (with r as (
      select public._place_norm(f.place) pn, f.* from public.listing_finds f where f.status = 'rejected'),
    g as (
      select pn, count(*) n, count(*) filter (where event_date >= today) upcoming,
        mode() within group (order by place) label, mode() within group (order by district) district,
        avg(lat) lat, avg(lng) lng, mode() within group (order by venue_id) hint,
        (array_agg(title || ' · ' || to_char(event_date, 'DD Mon') order by event_date desc))[1:4] titles,
        (array_agg(distinct source))[1:4] sources, max(url) url
      from r where pn <> '' and not exists (select 1 from public.listing_place_answers a where a.place_norm = r.pn)
      group by pn)
    select jsonb_build_object(
      'review', coalesce((select jsonb_agg(jsonb_build_object('key', g.pn, 'place', g.label, 'district', g.district, 'n', g.n, 'upcoming', g.upcoming,
          'lat', g.lat, 'lng', g.lng, 'hint', g.hint, 'hint_name', v.name, 'titles', g.titles, 'sources', g.sources, 'url', g.url) order by g.n desc)
        from g left join public.venues v on v.id = g.hint where g.n >= 20), '[]'::jsonb),
      'auto', coalesce((select jsonb_agg(jsonb_build_object('key', g.pn, 'place', g.label, 'district', g.district, 'n', g.n, 'upcoming', g.upcoming,
          'lat', g.lat, 'lng', g.lng, 'hint', g.hint, 'hint_name', v.name, 'titles', g.titles, 'sources', g.sources, 'url', g.url) order by g.n desc, g.label)
        from (select * from g where g.n < 20 order by n desc limit 300) g left join public.venues v on v.id = g.hint), '[]'::jsonb),
      'rejected', coalesce((select jsonb_agg(jsonb_build_object('key', a.place_norm, 'place', coalesce(a.label, a.place_norm), 'reason', a.reason, 'at', a.decided_at,
          'n', (select count(*) from public.listing_finds f where f.status = 'dismissed' and public._place_norm(f.place) = a.place_norm)) order by a.decided_at desc)
        from public.listing_place_answers a where a.venue_id is null), '[]'::jsonb)));
end $$;

-- p_action: merge (p_venue), new (p_name, p_district, p_lat, p_lng, p_kind), reject (p_reason), undo (forget the answer).
create or replace function public.admin_listing_place_decide(p_key text, p_action text, p_venue text default null, p_name text default null,
  p_district text default null, p_lat double precision default null, p_lng double precision default null, p_kind text default 'bar', p_reason text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare vid text := p_venue; lbl text; o public.listing_finds; got int; total int := 0; n int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if coalesce(btrim(p_key), '') = '' then raise exception 'not_found'; end if;
  select mode() within group (order by place) into lbl from public.listing_finds where public._place_norm(place) = p_key;
  if p_action = 'undo' then
    delete from public.listing_place_answers where place_norm = p_key;
    update public.listing_finds set status = 'rejected' where status = 'dismissed' and public._place_norm(place) = p_key;
    perform public._admin_log('admin_listing_place_decide', jsonb_build_object('key', p_key, 'action', p_action), 'Took back the answer for listing place ' || coalesce(lbl, p_key));
    return jsonb_build_object('ok', true);
  elsif p_action = 'reject' then
    if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'need_reason'; end if;
    insert into public.listing_place_answers (place_norm, venue_id, decided_by, reason, label) values (p_key, null, auth.uid(), left(btrim(p_reason), 300), lbl)
      on conflict (place_norm) do update set venue_id = null, decided_at = now(), decided_by = excluded.decided_by, reason = excluded.reason, label = excluded.label;
    update public.listing_finds set status = 'dismissed', decided_at = now(), decided_by = auth.uid()
      where status in ('waiting', 'rejected') and public._place_norm(place) = p_key;
    get diagnostics n = row_count;
    perform public._admin_log('admin_listing_place_decide', jsonb_build_object('key', p_key, 'action', p_action), 'Rejected listing place ' || coalesce(lbl, p_key));
    return jsonb_build_object('rejected', n);
  elsif p_action = 'new' then
    if length(btrim(coalesce(p_name, ''))) < 2 then raise exception 'need_name'; end if;
    if p_lat is null or p_lng is null or p_lat not between 34.4 and 35.8 or p_lng not between 32.2 and 34.7 then raise exception 'bad_location'; end if;
    if p_kind not in ('bar', 'restaurant', 'cafe', 'taverna', 'hotel', 'event_venue') then raise exception 'bad_kind'; end if;
    if coalesce(btrim(p_district), '') = '' then
      select v.district into p_district from public.venues v where v.lat is not null order by (v.lat - p_lat)^2 + (v.lng - p_lng)^2 limit 1;
    end if;
    vid := 'lst-' || substr(md5(p_key || clock_timestamp()::text), 1, 12);
    insert into public.venues (id, name, area, district, lat, lng, kind, source, bio, tags)
    values (vid, left(btrim(p_name), 120), left(coalesce(lbl, p_name), 200), coalesce(p_district, 'Paphos'), p_lat, p_lng, p_kind,
      'Added by Cyprus Nights from public event listings', 'Added by Cyprus Nights because shows are listed here. Not yet confirmed by the venue.', '{}');
  elsif p_action = 'merge' then
    if not exists (select 1 from public.venues where id = vid) then raise exception 'not_found'; end if;
  else raise exception 'bad_action'; end if;
  insert into public.listing_place_answers (place_norm, venue_id, decided_by, label) values (p_key, vid, auth.uid(), lbl)
    on conflict (place_norm) do update set venue_id = excluded.venue_id, decided_at = now(), decided_by = excluded.decided_by, reason = null, label = excluded.label;
  for o in select * from public.listing_finds where status in ('waiting', 'rejected', 'dismissed') and event_date >= today and public._place_norm(place) = p_key loop
    got := public._sched_save(vid, jsonb_build_array(jsonb_build_object('date', o.event_date, 'title', o.title, 'time', o.time_text, 'url', o.url, 'acts', o.acts)), true, o.source);
    update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = vid, decided_at = now(), decided_by = auth.uid() where id = o.id;
    total := total + got;
  end loop;
  update public.listing_finds set venue_id = vid where status in ('rejected', 'dismissed') and public._place_norm(place) = p_key; -- past ones: keep the link for the record
  perform public._admin_log('admin_listing_place_decide', jsonb_build_object('key', p_key, 'action', p_action, 'venue', vid),
    case when p_action = 'new' then 'Added a new place from listings: ' || p_name else 'Linked listing place ' || coalesce(lbl, p_key) || ' to ' || vid end);
  return jsonb_build_object('venue', vid, 'added', total);
end $$;

revoke all on function public.admin_listing_places(), public.admin_listing_place_decide(text, text, text, text, text, double precision, double precision, text, text) from public, anon;
grant execute on function public.admin_listing_places(), public.admin_listing_place_decide(text, text, text, text, text, double precision, double precision, text, text) to authenticated;

-- Waiting count: places to review instead of one card per unsure place.
do $$ declare d text := pg_get_functiondef('public.admin_waiting_counts()'::regprocedure); begin
  d := replace(d, $r$(select count(distinct lower(btrim(coalesce(place, '')))) from public.listing_finds where status = 'waiting' and event_date >= today)$r$,
    $r$(select count(*) from (select public._place_norm(place) pn from public.listing_finds where status = 'rejected' group by 1 having count(*) >= 20) x
               where x.pn <> '' and not exists (select 1 from public.listing_place_answers a where a.place_norm = x.pn))$r$);
  if position('having count(*) >= 20' in d) = 0 then raise exception 'waiting counts not patched'; end if;
  execute d;
end $$;
