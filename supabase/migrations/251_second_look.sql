-- 251: the show check looks twice a day, and looks again at the shows it turned down.
--   * A second, lighter check at 14:33 UTC (16:33 in winter, 17:33 in summer): three in ten one-night listings first appear on the day itself.
--     It reads the bars' own sites and only what's new on the listing sites (_kick_schedule_later).
--   * After each check, and after Muse's file, shows that were turned down because we didn't know the place are looked at once more
--     (_listing_retry): the place may be on the map by now, or its name is understood better.
--   * Two more listing sites, Lima Events and LetsGo Cyprus, count as "sites the app reads itself" when shows are compared.
--   * League matches at a stadium, arena or school hall aren't nights out: they're remembered as skipped, not as turned down, so
--     they never reach the owner.
--   * A place that's only a town, village or area ("Larnaca", "Nicosia, Limassol") never comes to the owner to decide about.
--   * A listing that contradicts itself ("… in Limassol", at a place in Nicosia) isn't added by itself (_listing_town_ok).

create or replace function public._src_group(s text) returns text language sql immutable set search_path to '' as $f$
  select case
    when s is null or btrim(s) = '' then 'unknown'
    when s in ('owner', 'act') then 'owner or act'
    when s = 'venue website' then 'bar websites'
    when s ilike '%onradar%' or s ilike '%on radar%' then 'onradar'
    when s ilike '%info.cy%' then 'info.cy'
    when s ilike '%cyprus.bz%' then 'Cyprus.bz'
    when s ilike '%minthis%' then 'Minthis'
    when s ilike '%lima.events%' or s ilike '%lima events%' then 'Lima Events'
    when s ilike '%letsgo%' then 'LetsGo Cyprus'
    when s ilike '%cyprus events map%' then 'Cyprus Events Map'
    when s ilike '%facebook%' or s ilike '%instagram%' or s ilike '%social search%' then 'Facebook / Instagram'
    when s ilike '%eventshub%' then 'EventsHub'
    when s ilike 'a public listing%' then 'Muse (other listings)'
    else left(s, 40) end $f$;

create or replace function public._show_src_rank(p_source text, p_posted uuid) returns integer language sql immutable set search_path to '' as $f$
  select case when p_source in ('owner', 'act') or p_posted is not null then 0
              when public._src_group(p_source) in ('bar websites', 'Minthis') then 1
              when public._src_group(p_source) in ('onradar', 'info.cy', 'Cyprus.bz', 'Lima Events', 'LetsGo Cyprus') then 2
              else 3 end $f$;

-- a match at a stadium, arena or school hall: "APOEL – Anorthosis", "Euroleague games", "VIP PREMIUM 4 PACKAGE"; and no night out
-- anywhere: a graduation, the opening of a building, a joke for the year 2099
create or replace function public._listing_skip(p_title text, p_place text) returns boolean language sql immutable set search_path to '' as $f$
  select coalesce(p_title, '') ~* '\m(inauguration|graduation)\M|\m20[4-9]\d\M|αποφο[ιί]τηση' or coalesce(p_place, '') ~* '(stadium|arena|gymnasium|lyceum|school|athletic|indoor|lefkotheo|themistokleio|γήπεδο|στάδιο|αθλητικ)'
     and (coalesce(p_title, '') ~* '^[^–:|!?]{2,45}\s(–|vs?\.?)\s[^–:|!?]{2,60}' or coalesce(p_title, '') ~* '\m(package|season tickets?|euroleague|league|championship|(first|second|third) division)\M')
$f$;

-- "Larnaca", "Nicosia, Limassol", "Mesa Geitonia, Limassol": towns and areas only, no place among them
create or replace function public._only_a_town(p_place text) returns boolean language sql stable set search_path to '' as $f$
  select not exists (select 1 from regexp_split_to_table(coalesce(p_place, ''), '\s*[,;/&|]\s*|\s+(and|και)\s+') x(s), lateral public._sound(x.s) w(t)
                      where w.t <> '' and lower(btrim(x.s)) <> 'cy' and w.t <> all (public._place_areas()) and not public._place_words(x.s) <@ public._place_towns())
$f$;

-- "Legends Alive … in Limassol", at a place in Nicosia: the listing contradicts itself, and in about half of these the place is the wrong
-- part. An answer about that place settles it (two sites keep putting Neverland Rock Bar in Limassol).
create or replace function public._listing_town_ok(p_title text, p_place text, p_district text, p_venue text) returns boolean language sql stable set search_path to '' as $f$
  select coalesce((select cardinality(t.tw) = 0 or public._district_norm(v.district) = any (t.tw) or coalesce((select a.venue from public._place_answer(p_place, p_district) a) = v.id, false)
    from public.venues v cross join lateral (select array(select unnest(public._place_town_words(m[1]))
      from regexp_matches(p_title, '(?:^|[\s:,–-])(?:in|at|στη|στην|στο|στον|σε)\s+(\S+(?:\s+\S+)?)', 'gi') m) tw) t
   where v.id = p_venue), true)
$f$;

-- Pages never read before, in the order given (the second check reads only those).
create or replace function public._pages_new(p_urls text[]) returns text[] language sql stable security definer set search_path to '' as $f$
  select coalesce(array_agg(u.url order by u.n), '{}') from unnest(p_urls) with ordinality u(url, n)
   where not exists (select 1 from public.listing_pages p where p.url = u.url)
$f$;

-- Which of these listings has the app never seen? (the second check only opens the pages of new ones)
create or replace function public._listing_new(p_source text, p_refs text[]) returns text[] language sql stable security definer set search_path to '' as $f$
  select coalesce(array_agg(u.ref order by u.n), '{}') from unnest(p_refs) with ordinality u(ref, n)
   where not exists (select 1 from public.listing_finds f where f.source = p_source and f.ref = u.ref)
$f$;

create or replace function public._listing_save(p_source text, p_items jsonb) returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '60s' as $f$
declare it jsonb; d date; m record; n_new int := 0; n_rej int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
        got int; st text; k text; seen jsonb := '{}'::jsonb; mv text; ms boolean; msc real; old text;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    if d is null or d < today or d > today + 120 or coalesce(it->>'title','') = '' or coalesce(it->>'ref','') = '' then continue; end if;
    old := (select f.status from public.listing_finds f where f.source = p_source and f.ref = it->>'ref');
    -- a day the event isn't really on, or a league match: remembered, never listed
    if coalesce((it->>'skip')::boolean, false) or public._listing_skip(it->>'title', it->>'place') or public._pin_abroad((it->>'lat')::double precision, (it->>'lng')::double precision) then
      insert into public.listing_finds as f (source, ref, title, event_date, place, district, lat, lng, url, status, decided_at)
      values (p_source, it->>'ref', left(it->>'title', 140), d, left(it->>'place', 200), it->>'district',
              (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', 'skipped', now())
      on conflict (source, ref) do update set status = 'skipped', decided_at = now() where f.status in ('waiting', 'rejected');
      continue;
    end if;
    -- Seen before. Looked at again only when the event's own text now names a day that was left out ("sure"), or when a show
    -- was turned down and its place has an answer by now (a merged place, or one the team linked). _listing_retry does the rest.
    if old is not null and not (old = 'skipped' and coalesce((it->>'sure')::boolean, false))
       and not (old = 'rejected' and (select a.venue from public._place_answer(it->>'place', it->>'district') a) is not null) then continue; end if;
    k := concat_ws('|', it->>'place', it->>'lat', it->>'lng', it->>'district');
    if seen ? k then
      mv := seen->k->>'v'; ms := (seen->k->>'s')::boolean; msc := (seen->k->>'c')::real;
    else
      m := public._venue_for_listing(it->>'place', (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'district');
      mv := m.venue; ms := coalesce(m.sure, false); msc := m.score;
      seen := seen || jsonb_build_object(k, jsonb_build_object('v', mv, 's', ms, 'c', msc));
    end if;
    got := 0;
    ms := ms and public._listing_town_ok(it->>'title', it->>'place', it->>'district', mv);
    if ms then
      got := public._sched_save(mv, jsonb_build_array(it), true, p_source);
      st := case when got > 0 then 'added' else 'duplicate' end; n_new := n_new + got;
    elsif public._place_said_no(it->>'place') then st := 'dismissed';
    else st := 'rejected'; n_rej := n_rej + 1; end if;
    insert into public.listing_finds as f (source, ref, title, event_date, time_text, place, district, lat, lng, url, acts, venue_id, score, status, decided_at)
    values (p_source, it->>'ref', left(it->>'title', 140), d, nullif(left(coalesce(it->>'time',''), 40), ''), left(it->>'place', 200), it->>'district',
            (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', coalesce(it->'acts', '[]'), mv, msc, st, now())
    on conflict (source, ref) do update set event_date = excluded.event_date, time_text = excluded.time_text, acts = excluded.acts, venue_id = excluded.venue_id,
      score = excluded.score, status = excluded.status, decided_at = now() where f.status in ('skipped', 'rejected');
  end loop;
  return jsonb_build_object('new', n_new, 'rejected', n_rej);
end $f$;

-- Shows that were turned down and are still to come, looked at once more. p_scan: look for doubles afterwards when something came in.
create or replace function public._listing_retry(p_scan boolean default true) returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '100s' as $f$
declare today date := (now() at time zone 'Asia/Nicosia')::date; p record; o record; m record; got int; was int; n_new int := 0; n_had int := 0; n_no int := 0; at jsonb := '[]'; rep jsonb; rid bigint; nm jsonb;
begin
  update public.listing_finds set status = 'skipped', decided_at = now() where status = 'rejected' and (public._listing_skip(title, place) or public._pin_abroad(lat, lng));
  for p in select f.place, f.district, f.lat, f.lng, array_agg(f.id) ids from public.listing_finds f
            where f.status = 'rejected' and f.event_date >= today and btrim(coalesce(f.place, '')) <> '' group by 1, 2, 3, 4 loop
    m := public._venue_for_listing(p.place, p.lat, p.lng, p.district);
    if coalesce(m.sure, false) then
      was := n_new + n_had;
      for o in select * from public.listing_finds f where f.id = any (p.ids) order by f.event_date, f.time_text nulls last loop
        continue when not public._listing_town_ok(o.title, o.place, o.district, m.venue);
        got := public._sched_save(m.venue, jsonb_build_array(jsonb_build_object('date', o.event_date, 'title', o.title, 'time', o.time_text, 'url', o.url, 'acts', o.acts)), true, o.source);
        update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = m.venue, score = m.score, decided_at = now() where id = o.id;
        if got > 0 then n_new := n_new + got; else n_had := n_had + 1; end if;
      end loop;
      nm := to_jsonb(left(split_part(p.place, ',', 1), 60) || ' → ' || coalesce((select v.name from public.venues v where v.id = m.venue), m.venue));
      if n_new + n_had > was and not at @> nm then at := at || nm; end if;
    elsif public._place_said_no(p.place) then
      update public.listing_finds set status = 'dismissed', decided_at = now() where id = any (p.ids);
      n_no := n_no + cardinality(p.ids);
    end if;
  end loop;
  rep := jsonb_build_object('new', n_new, 'had', n_had, 'said_no', n_no, 'places', at);
  if p_scan and n_new > 0 then
    begin rep := rep || jsonb_build_object('duplicates', public._dup_scan_shows(false)); exception when others then rep := rep || jsonb_build_object('error', left(sqlerrm, 300)); end;
  end if;
  if p_scan and n_new + n_had > 0 then  -- shown with the check it follows, in Admin → Schedule check
    select id into rid from public.schedule_runs where started_at > now() - interval '2 hours' and finished_at is not null order by started_at desc limit 1;
    if rid is not null then update public.schedule_runs set report = coalesce(report, '{}') || jsonb_build_object('again', rep) where id = rid; end if;
  end if;
  return rep;
end $f$;

-- Starts the lighter check in the afternoon (the morning one: _kick_schedule_check).
create or replace function public._kick_schedule_later() returns void language plpgsql security definer set search_path to '' as $f$
begin
  insert into public.schedule_runs (started_by) values (null);
  perform net.http_post(
    url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/schedule-check',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{"mode": "later"}'::jsonb, timeout_milliseconds := 60000);
end $f$;

do $do$
declare d text; f text;
begin
  -- messages: it isn't one check a day any more
  d := pg_get_functiondef('public._sched_notify(integer)'::regprocedure);
  if position('Daily show check' in d) > 0 then execute replace(d, 'Daily show check', 'Show check'); end if;
  -- "3 checks in a row" counts the morning checks: the afternoon one leaves out the fixture lists
  d := pg_get_functiondef('public._health_check(boolean)'::regprocedure);
  if position('mode' in d) = 0 then
    d := replace(d, 'where finished_at is not null and report->''bars'' <> ''{}''::jsonb order by started_at desc limit 3',
                    'where finished_at is not null and report->''bars'' <> ''{}''::jsonb and coalesce(report->>''mode'', '''') <> ''later'' order by started_at desc limit 3');
    if position('mode' in d) = 0 then raise exception '_health_check changed shape'; end if;
    execute d;
  end if;
  -- towns and areas don't come to the owner
  d := pg_get_functiondef('public.admin_listing_places()'::regprocedure);
  if position('_only_a_town' in d) = 0 then
    d := replace(d, 'from g left join public.venues v on v.id = g.hint where g.n >= 20)', 'from g left join public.venues v on v.id = g.hint where g.n >= 20 and not public._only_a_town(g.label))');
    if position('_only_a_town' in d) = 0 then raise exception 'admin_listing_places changed shape'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public.admin_waiting_counts()'::regprocedure);
  if position('_only_a_town' in d) = 0 then
    d := replace(d, 'where x.pn <> '''' and not exists (select 1 from public.listing_place_answers a where a.place_norm = x.pn))',
                    'where x.pn <> '''' and not exists (select 1 from public.listing_place_answers a where a.place_norm = x.pn) and not public._only_a_town(x.pn))');
    if position('_only_a_town' in d) = 0 then raise exception 'admin_waiting_counts changed shape'; end if;
    execute d;
  end if;
  -- the last few checks, not only the last one
  d := pg_get_functiondef('public.admin_schedule_review()'::regprocedure);
  if position('''runs''' in d) = 0 then
    d := replace(d, 'from public.schedule_runs r order by r.started_at desc limit 1),',
      'from public.schedule_runs r order by r.started_at desc limit 1),
    ''runs'', coalesce((select jsonb_agg(jsonb_build_object(''started'', r.started_at, ''finished'', r.finished_at, ''report'', r.report, ''manual'', r.started_by is not null) order by r.started_at desc)
      from (select * from public.schedule_runs where finished_at is not null order by started_at desc offset 1 limit 4) r), ''[]''::jsonb),');
    if position('''runs''' in d) = 0 then raise exception 'admin_schedule_review changed shape'; end if;
    execute d;
  end if;

  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('_src_group', '_show_src_rank', '_listing_skip', '_only_a_town', '_listing_town_ok', '_pages_new', '_listing_new', '_listing_save', '_listing_retry', '_kick_schedule_later') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;

  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('schedule-check-later', '33 14 * * *', $c$select public._kick_schedule_later()$c$);
    perform cron.schedule('listing-retry', '44 5,14 * * *', $c$select public._listing_retry()$c$);
  end if;
end $do$;
