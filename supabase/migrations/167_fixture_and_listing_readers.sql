-- 167: the daily check also reads official fixture lists (leagues and cups) and public event listings.
-- Fixtures: matched to Muse's rows so nothing is listed twice; new ones are added.
-- Listing events: when the bar is certain they go straight on (like a bar's own website);
-- when it's only likely they wait in Admin -> Schedule check for a person to confirm the bar.

alter table public.fixtures add column if not exists feed_ref text unique;

-- Team names compared loosely: "Heart of Midlothian" ~ "Hearts", "Pafos FC" ~ "Pafos".
create or replace function public._team_norm(t text) returns text language sql immutable set search_path to '' as $$
  select btrim(regexp_replace(regexp_replace(lower(translate(coalesce(t,''), 'øØéèáàíóúüöäçñő', 'ooeeaaiouuoacno')),
    '\m(fc|afc|cf|sc|fk|ac|the|club|football|de)\M', ' ', 'g'), '[^a-z0-9]+', ' ', 'g'))
$$;
create or replace function public._fixture_match(p_comp text, p_home text, p_away text, p_kick timestamptz, p_feed boolean)
returns uuid language sql stable set search_path to '' as $$
  -- p_feed: true = a league feed looking for a Muse row; false = a Muse import looking for a feed row.
  select f.id from public.fixtures f
   where lower(f.competition) = lower(p_comp)
     and abs(extract(epoch from f.kickoff - p_kick)) < 36 * 3600
     and (case when p_feed then f.feed_ref is null else f.feed_ref is not null and f.muse_ref = f.feed_ref end)
     and (  (extensions.similarity(public._team_norm(f.home), public._team_norm(p_home)) >= 0.35
             and extensions.similarity(public._team_norm(f.away), public._team_norm(p_away)) >= 0.35)
         or (abs(extract(epoch from f.kickoff - p_kick)) < 3 * 3600
             and greatest(extensions.similarity(public._team_norm(f.home), public._team_norm(p_home)),
                          extensions.similarity(public._team_norm(f.away), public._team_norm(p_away))) >= 0.5))
   order by abs(extract(epoch from f.kickoff - p_kick)) limit 1
$$;

-- Saves one league's fixtures. Kick-off times from the league win (they move for TV); names Muse wrote stay.
create or replace function public._fixtures_feed(p_source text, p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare r jsonb; fid uuid; k timestamptz; made int := 0; upd int := 0;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    begin k := (r->>'kickoff')::timestamptz; exception when others then continue; end;
    if k is null or k < now() - interval '3 hours' or k > now() + interval '120 days' or coalesce(r->>'ref','') = '' then continue; end if;
    select id into fid from public.fixtures where feed_ref = r->>'ref';
    if fid is null then
      fid := public._fixture_match(r->>'competition', r->>'home', r->>'away', k, true);
      if fid is not null then update public.fixtures set feed_ref = r->>'ref' where id = fid; end if;
    end if;
    if fid is not null then
      update public.fixtures set kickoff = k, time_tbc = coalesce((r->>'tbc')::bool, false), note = coalesce(note, nullif(r->>'note',''))
       where id = fid and created_by is null and (kickoff <> k or time_tbc <> coalesce((r->>'tbc')::bool, false));
      if found then upd := upd + 1; end if;
    else
      insert into public.fixtures (sport, competition, home, away, title, kickoff, duration_min, time_tbc, note, source, muse_ref, feed_ref)
      values (coalesce(r->>'sport','football'), r->>'competition', r->>'home', r->>'away', r->>'title', k, coalesce((r->>'duration')::int, 120),
              coalesce((r->>'tbc')::bool, false), nullif(r->>'note',''), p_source, r->>'ref', r->>'ref')
      on conflict do nothing;
      if found then made := made + 1; end if;
    end if;
  end loop;
  perform public._fixtures_upsert('[]'::jsonb); -- links bar shows like "Live: X vs Y" to the new fixtures
  return jsonb_build_object('new', made, 'moved', upd);
end $$;

-- Muse's import: if a league feed already added the match, update that row instead of adding a second one.
create or replace function public._fixtures_upsert(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare r jsonb; c jsonb := '{}'::jsonb; fid uuid; e record;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    if not exists (select 1 from public.fixtures where muse_ref = r->>'ref') then
      fid := public._fixture_match(r->>'competition', r->>'home', r->>'away', (r->>'kickoff')::timestamptz, false);
      if fid is not null then update public.fixtures set muse_ref = r->>'ref', home = r->>'home', away = r->>'away', title = r->>'title',
          note = coalesce(nullif(r->>'note',''), note) where id = fid and created_by is null;
        c := jsonb_set(c, '{fixtures}', to_jsonb(coalesce((c->>'fixtures')::int, 0) + 1)); continue; end if;
    end if;
    insert into public.fixtures (sport, competition, home, away, title, kickoff, duration_min, time_tbc, note, source, muse_ref)
    values (r->>'sport', r->>'competition', nullif(r->>'home',''), nullif(r->>'away',''), r->>'title', (r->>'kickoff')::timestamptz,
            coalesce((r->>'duration')::int, 120), coalesce((r->>'tbc')::bool, false), nullif(r->>'note',''), coalesce(r->>'source','Muse fixtures list'), r->>'ref')
    on conflict (muse_ref) do update set sport = excluded.sport, competition = excluded.competition, home = excluded.home, away = excluded.away,
      title = excluded.title, note = excluded.note,
      -- a league feed's time beats Muse's once the feed has the match
      kickoff = case when public.fixtures.feed_ref is null then excluded.kickoff else public.fixtures.kickoff end,
      duration_min = excluded.duration_min, time_tbc = case when public.fixtures.feed_ref is null then excluded.time_tbc else public.fixtures.time_tbc end
      where public.fixtures.created_by is null;
    c := jsonb_set(c, '{fixtures}', to_jsonb(coalesce((c->>'fixtures')::int, 0) + 1));
  end loop;
  for e in select id, venue_id, event_date, title from public.events where fixture_id is null and cancelled_at is null
             and event_date >= current_date - 30 and cardinality(coalesce(act_ids, '{}')) = 0 and title ~* '^\s*(showing|live|watch)\y|\mvs?\.?\M' loop
    fid := public._fixture_for(e.venue_id, e.event_date, e.title);
    if fid is not null then update public.events set fixture_id = fid where id = e.id; c := jsonb_set(c, '{linked}', to_jsonb(coalesce((c->>'linked')::int, 0) + 1)); end if;
  end loop;
  return c;
end $$;

-- _sched_save gains two options: p_partial (a listing shows only some of a bar's shows, so nothing is
-- flagged as "gone") and p_source (what the show page says the details came from).
drop function if exists public._sched_save(text, jsonb);
create or replace function public._sched_save(p_venue text, p_items jsonb, p_partial boolean default false, p_source text default 'venue website')
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare it jsonb; d date; t text; nt text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
  nm text; r record; acts text[]; asks text[][]; eid uuid; maxd date; ev record; owner uuid; vname text; x text[]; added uuid[] := '{}';
begin
  if not exists (select 1 from public.venues where id = p_venue) then return 0; end if;
  select name, claimed_by into vname, owner from public.venues where id = p_venue;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    t := left(btrim(coalesce(it->>'title','')), 140);
    if d is null or d < today or d > today + 120 or t = '' then continue; end if;
    nt := public._sched_norm(t);
    if nt = '' then continue; end if;
    if exists (select 1 from public.events e where e.venue_id = p_venue and e.event_date = d and public._sched_same(e.title, t)) then continue; end if;
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and public._sched_same(f.title, t)) then continue; end if;
    acts := '{}'; asks := '{}';
    for nm in select btrim(value) from jsonb_array_elements_text(coalesce(it->'acts','[]'::jsonb)) loop
      if nm = '' then continue; end if;
      r := public._act_resolve(nm);
      if r.verdict = 'link' and not r.act_id = any(acts) then acts := acts || r.act_id;
      elsif r.verdict in ('ask','new') then asks := asks || array[[left(nm,80), coalesce(r.suggest,'')]]; end if;
    end loop;
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by)
      values (p_venue, acts, t, d, coalesce(nullif(left(btrim(coalesce(it->>'time','')),40),''), 'time not published'), coalesce(p_source, 'venue website'), null)
      returning id into eid;
    insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
      values (p_venue, d, t, nullif(left(btrim(coalesce(it->>'time','')),40),''), nullif(it->>'url',''), 'added', now(), eid)
      on conflict do nothing;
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
end $function$;

-- Events from public listings, matched to a bar in the app.
create table if not exists public.listing_finds (
  id uuid primary key default gen_random_uuid(),
  source text not null,            -- shown on the show page, e.g. "the onradar.events listing"
  ref text not null,
  title text not null, event_date date not null, time_text text, place text, district text,
  lat double precision, lng double precision, url text, acts jsonb not null default '[]',
  venue_id text references public.venues(id) on delete set null, score real,
  status text not null default 'waiting' check (status in ('waiting','added','dismissed','duplicate')),
  found_at timestamptz not null default now(), decided_at timestamptz, decided_by uuid,
  unique (source, ref));
alter table public.listing_finds enable row level security; -- no policies: read through admin functions only

create or replace function public._venue_for_listing(p_place text, p_lat double precision, p_lng double precision, out venue text, out score real, out sure boolean)
language plpgsql stable set search_path to '' as $$
declare pl text := lower(coalesce(p_place,'')); r record; second real;
begin
  sure := false;
  if p_lat is not null and p_lng is not null then
    select v.id, v.name, 6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) dist,
           extensions.word_similarity(lower(v.name), pl) ws
      into r from public.venues v
     where v.lat between p_lat - 0.002 and p_lat + 0.002 and v.lng between p_lng - 0.0025 and p_lng + 0.0025 and not coalesce(v.test_only,false) and not coalesce(v.hidden,false)
     order by (extensions.word_similarity(lower(v.name), pl) >= 0.5) desc, 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) limit 1;
    if r.id is null or r.dist > 150 then return; end if;
    venue := r.id; score := r.ws;
    -- Straight on only when the names really agree (not just "The Garden" inside "The Sunken Garden").
    sure := r.dist <= 80 and r.ws >= 0.85 and extensions.similarity(lower(r.name), lower(split_part(p_place, ',', 1))) >= 0.6;
    if not sure and r.ws < 0.4 then venue := null; end if; -- nothing like the bar's name: not worth a person's time
    return;
  end if;
  -- No map position: the bar's name must appear in the place text.
  select v.id, extensions.word_similarity(lower(v.name), pl) ws into r from public.venues v
   where length(v.name) >= 5 and not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and lower(v.name) operator(extensions.<%) pl
   order by 2 desc, length(v.name) desc limit 1;
  if r.id is null or r.ws < 0.6 then return; end if;
  select max(extensions.word_similarity(lower(v.name), pl)) into second from public.venues v
   where v.id <> r.id and length(v.name) >= 5 and not coalesce(v.test_only,false) and lower(v.name) operator(extensions.<%) pl
     and lower(v.name) <> lower((select name from public.venues where id = r.id));
  venue := r.id; score := r.ws; sure := r.ws >= 0.95 and coalesce(second, 0) < 0.8
    and extensions.similarity(lower((select name from public.venues where id = r.id)), lower(split_part(p_place, ',', 1))) >= 0.6;
end $$;

create or replace function public._listing_save(p_source text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare it jsonb; d date; m record; n_new int := 0; n_wait int := 0; n_skip int := 0; today date := (now() at time zone 'Asia/Nicosia')::date; got int;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    if d is null or d < today or d > today + 120 or coalesce(it->>'title','') = '' or coalesce(it->>'ref','') = '' then continue; end if;
    if exists (select 1 from public.listing_finds where source = p_source and ref = it->>'ref') then continue; end if;
    m := public._venue_for_listing(it->>'place', (it->>'lat')::double precision, (it->>'lng')::double precision);
    if m.venue is null then n_skip := n_skip + 1; continue; end if;
    got := 0;
    if m.sure then got := public._sched_save(m.venue, jsonb_build_array(it), true, p_source); end if;
    insert into public.listing_finds (source, ref, title, event_date, time_text, place, district, lat, lng, url, acts, venue_id, score, status, decided_at)
    values (p_source, it->>'ref', left(it->>'title', 140), d, nullif(left(coalesce(it->>'time',''), 40), ''), left(it->>'place', 200), it->>'district',
            (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', coalesce(it->'acts', '[]'), m.venue, m.score,
            case when not m.sure then 'waiting' when got > 0 then 'added' else 'duplicate' end, case when m.sure then now() end)
    on conflict do nothing;
    if m.sure then n_new := n_new + got; else n_wait := n_wait + 1; end if;
  end loop;
  return jsonb_build_object('new', n_new, 'waiting', n_wait, 'no_bar', n_skip);
end $$;

create or replace function public.admin_listing_finds() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'source', f.source, 'title', f.title, 'date', f.event_date, 'time', f.time_text,
      'place', f.place, 'url', f.url, 'venue', f.venue_id, 'venue_name', v.name, 'area', v.area) order by f.event_date, f.title)
    from public.listing_finds f left join public.venues v on v.id = f.venue_id
    where f.status = 'waiting' and f.event_date >= (now() at time zone 'Asia/Nicosia')::date), '[]'::jsonb);
end $$;

create or replace function public.admin_listing_decide(p_id uuid, p_action text, p_venue text default null) returns integer
language plpgsql security definer set search_path to '' as $$
declare f public.listing_finds; got int := 0;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into f from public.listing_finds where id = p_id and status = 'waiting';
  if f.id is null then raise exception 'not_found'; end if;
  if p_action = 'add' then
    if not exists (select 1 from public.venues where id = coalesce(p_venue, f.venue_id)) then raise exception 'not_found'; end if;
    got := public._sched_save(coalesce(p_venue, f.venue_id), jsonb_build_array(jsonb_build_object('date', f.event_date, 'title', f.title,
             'time', f.time_text, 'url', f.url, 'acts', f.acts)), true, f.source);
    update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = coalesce(p_venue, f.venue_id),
      decided_at = now(), decided_by = auth.uid() where id = p_id;
  elsif p_action = 'dismiss' then
    update public.listing_finds set status = 'dismissed', decided_at = now(), decided_by = auth.uid() where id = p_id;
  else raise exception 'bad_action'; end if;
  perform public._admin_log('admin_listing_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_venue', p_venue),
    case when p_action = 'add' then 'Added a listing show: ' else 'Dismissed a listing show: ' end || f.title);
  return got;
end $$;

revoke all on function public._team_norm(text), public._fixture_match(text,text,text,timestamptz,boolean), public._fixtures_feed(text,jsonb),
  public._fixtures_upsert(jsonb), public._sched_save(text,jsonb,boolean,text), public._venue_for_listing(text,double precision,double precision),
  public._listing_save(text,jsonb) from public, anon, authenticated;
grant execute on function public._fixtures_feed(text,jsonb), public._listing_save(text,jsonb), public._sched_save(text,jsonb,boolean,text) to service_role;
revoke all on function public.admin_listing_finds(), public.admin_listing_decide(uuid,text,text) from public, anon;
grant execute on function public.admin_listing_finds(), public.admin_listing_decide(uuid,text,text) to authenticated;

-- The check now runs every morning instead of once a week.
select cron.unschedule('schedule-check');
select cron.schedule('schedule-check', '37 5 * * *', $c$select public._kick_schedule_check()$c$);
