-- 163: Sports showings (owner's request 18 Dec 2026). Design notes in docs/FEATURES.md "Sports".
-- A fixture is a match/session (Muse's "Key fixtures" tab, owners can add missing ones, admins edit).
-- A bar SHOWING a fixture is an ordinary events row with fixture_id set, so going, reminders, plans,
-- cancellations and owner calendars all work unchanged. The app lists them apart from shows.
-- "Watched" = a verified visit at that bar during the fixture (automatic stays overlap 20+ minutes;
-- hand check-ins must start in the window). Computed, never stored, like show attendance.

create table if not exists public.fixtures(
  id uuid primary key default gen_random_uuid(),
  sport text not null check (sport in ('football','darts','boxing','mma','rugby','motorsport','basketball','tennis','golf','cricket','snooker','other')),
  competition text not null check (char_length(competition) between 2 and 80),
  home text check (char_length(home) <= 60),
  away text check (char_length(away) <= 60),
  title text not null check (char_length(title) between 3 and 110),
  kickoff timestamptz not null,
  duration_min int not null default 120 check (duration_min between 30 and 600),
  time_tbc boolean not null default false,
  status text not null default 'scheduled' check (status in ('scheduled','postponed','cancelled')),
  note text check (char_length(note) <= 300),
  source text,
  muse_ref text unique,
  created_by uuid,
  created_at timestamptz not null default now());
create index if not exists fixtures_kickoff on public.fixtures(kickoff);
alter table public.fixtures enable row level security;
drop policy if exists "fixtures public read" on public.fixtures;
create policy "fixtures public read" on public.fixtures for select to anon, authenticated using (true);
grant select on public.fixtures to anon, authenticated;

alter table public.events add column if not exists fixture_id uuid references public.fixtures(id) on delete set null;
create index if not exists events_fixture on public.events(fixture_id) where fixture_id is not null;
create unique index if not exists events_one_showing on public.events(venue_id, fixture_id) where fixture_id is not null and cancelled_at is null;

-- Members follow teams (or a competition) to get "your team plays today" notifications
create table if not exists public.fan_teams(
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  team text not null check (char_length(team) between 2 and 80),
  created_at timestamptz not null default now(),
  primary key (user_id, team));
alter table public.fan_teams enable row level security;
drop policy if exists "fan teams own" on public.fan_teams;
create policy "fan teams own" on public.fan_teams for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, delete on public.fan_teams to authenticated;

create table if not exists public.sport_notified(user_id uuid not null, fixture_id uuid not null, at timestamptz not null default now(), primary key (user_id, fixture_id));
alter table public.sport_notified enable row level security;
revoke all on public.sport_notified from anon, authenticated;

alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check check (reason = any (array['visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection','challenge','adjust','starter','gift','grant','plan_bonus','stay','match']));
alter table public.biz_points drop constraint if exists biz_points_reason_check;
alter table public.biz_points add constraint biz_points_reason_check check (reason = any (array['checkin','visit','review','going','attend','kept','follow','favourite','achievement','spend','adjust','grant','gift','match_fan']));

-- ---------- watching ----------
create or replace function public._stay_covers_match(v public.visits, f public.fixtures) returns boolean
language plpgsql stable security definer set search_path to '' as $$
declare en timestamptz := f.kickoff + make_interval(mins => f.duration_min); stay_end timestamptz;
begin
  if v.confirmed_at is null or f.status = 'cancelled' then return false; end if;
  if coalesce(v.auto, false) then
    stay_end := coalesce(v.left_at, v.last_seen_at, v.confirmed_at);
    return least(stay_end, en) - greatest(v.started_at, f.kickoff) >= interval '20 minutes';
  end if;
  return v.started_at >= f.kickoff - interval '15 minutes' and v.started_at < en;
end $$;
revoke all on function public._stay_covers_match(public.visits, public.fixtures) from public, anon, authenticated;

create or replace function public._watches(p_uid uuid, p_venue text)
returns table(user_id uuid, venue_id text, event_id uuid, fixture_id uuid, sport text, home text, away text, competition text, title text, kickoff timestamptz, ends timestamptz, night date, auto boolean, district text)
language sql stable security definer set search_path to '' as $$
  select distinct on (v.user_id, f.id) v.user_id, v.venue_id, e.id, f.id, f.sport, f.home, f.away, f.competition, f.title, f.kickoff,
         f.kickoff + make_interval(mins => f.duration_min), ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date,
         coalesce(v.auto, false), ve.district
    from public.visits v
    join public.events e on e.venue_id = v.venue_id and e.fixture_id is not null and e.cancelled_at is null
    join public.fixtures f on f.id = e.fixture_id
    join public.venues ve on ve.id = v.venue_id
   where (p_uid is null or v.user_id = p_uid) and (p_venue is null or v.venue_id = p_venue)
     and v.confirmed_at is not null
     and v.started_at between f.kickoff - interval '8 hours' and f.kickoff + make_interval(mins => f.duration_min)
     and public._stay_covers_match(v, f)
   order by v.user_id, f.id, v.auto desc nulls last, v.started_at
$$;
revoke all on function public._watches(uuid, text) from public, anon, authenticated;

-- ---------- linking "Showing: X vs Y" events to fixtures ----------
create or replace function public._fixture_for(p_venue text, p_date date, p_title text) returns uuid
language sql stable security definer set search_path to '' as $$
  select f.id from public.fixtures f
   where ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date = p_date
     and extensions.similarity(lower(regexp_replace(p_title, '^\s*(showing|live|watch)\s*:?\s*', '', 'i')), lower(f.title)) >= 0.45
     and not exists (select 1 from public.events o where o.venue_id = p_venue and o.fixture_id = f.id and o.cancelled_at is null)
   order by extensions.similarity(lower(p_title), lower(f.title)) desc limit 1 $$;
revoke all on function public._fixture_for(text, date, text) from public, anon, authenticated;

create or replace function public._event_link_fixture() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if new.fixture_id is null and new.title ~* '^\s*(showing|live|watch)\y|\mvs?\.?\M' and cardinality(coalesce(new.act_ids, '{}')) = 0 then
    new.fixture_id := public._fixture_for(new.venue_id, new.event_date, new.title);
  end if;
  return new;
end $$;
drop trigger if exists event_link_fixture on public.events;
create trigger event_link_fixture before insert or update of title, event_date on public.events for each row execute function public._event_link_fixture();

-- ---------- importing fixtures (Muse "Key fixtures" or any list) ----------
create or replace function public._fixtures_upsert(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare r jsonb; c jsonb := '{}'::jsonb; fid uuid; e record;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    insert into public.fixtures (sport, competition, home, away, title, kickoff, duration_min, time_tbc, note, source, muse_ref)
    values (r->>'sport', r->>'competition', nullif(r->>'home',''), nullif(r->>'away',''), r->>'title', (r->>'kickoff')::timestamptz,
            coalesce((r->>'duration')::int, 120), coalesce((r->>'tbc')::bool, false), nullif(r->>'note',''), coalesce(r->>'source','Muse fixtures list'), r->>'ref')
    on conflict (muse_ref) do update set sport = excluded.sport, competition = excluded.competition, home = excluded.home, away = excluded.away,
      title = excluded.title, kickoff = excluded.kickoff, duration_min = excluded.duration_min, time_tbc = excluded.time_tbc, note = excluded.note
      where public.fixtures.created_by is null
    returning id into fid;
    c := jsonb_set(c, '{fixtures}', to_jsonb(coalesce((c->>'fixtures')::int, 0) + 1));
  end loop;
  -- link showings already listed as ordinary events
  for e in select id, venue_id, event_date, title from public.events where fixture_id is null and cancelled_at is null
             and event_date >= current_date - 30 and cardinality(coalesce(act_ids, '{}')) = 0 and title ~* '^\s*(showing|live|watch)\y|\mvs?\.?\M' loop
    fid := public._fixture_for(e.venue_id, e.event_date, e.title);
    if fid is not null then update public.events set fixture_id = fid where id = e.id; c := jsonb_set(c, '{linked}', to_jsonb(coalesce((c->>'linked')::int, 0) + 1)); end if;
  end loop;
  return c;
end $$;
revoke all on function public._fixtures_upsert(jsonb) from public, anon, authenticated;

-- The Muse import also takes fixtures (tools/muse_import.py writes them from the "Key fixtures" tab)
do $$ declare d text := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure); n text;
begin
  if position('_fixtures_upsert' in d) > 0 then return; end if;
  n := regexp_replace(d, 'return c;\s*end\s*\$function\$', 'c := c || public._fixtures_upsert(p->''fixtures''); return c; end $function$');
  if n = d then raise exception '_muse_upsert edit did not apply'; end if;
  execute n;
end $$;

-- ---------- owners ----------
create or replace function public._showing_add(p_venue text, p_fixture uuid, p_note text, p_uid uuid) returns uuid
language plpgsql security definer set search_path to '' as $$
declare f public.fixtures; eid uuid; night date; t text;
begin
  select * into f from public.fixtures where id = p_fixture;
  if not found then raise exception 'no_such_fixture'; end if;
  if f.status = 'cancelled' then raise exception 'fixture_cancelled'; end if;
  select id into eid from public.events where venue_id = p_venue and fixture_id = p_fixture and cancelled_at is null;
  if eid is not null then return eid; end if;
  night := ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date;
  t := case when f.time_tbc then 'Time to be confirmed' else to_char(f.kickoff at time zone 'Asia/Nicosia', 'HH24:MI') end;
  insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, descr, fixture_id)
  values (p_venue, '{}', left('Showing: ' || f.title, 120), night, t, 'the venue', p_uid, nullif(left(coalesce(p_note, ''), 300), ''), f.id)
  returning id into eid;
  update public.venues set tags = array_append(coalesce(tags, '{}'), 'sports') where id = p_venue and not ('sports' = any(coalesce(tags, '{}')));
  return eid;
end $$;
revoke all on function public._showing_add(text, uuid, text, uuid) from public, anon, authenticated;

create or replace function public.owner_add_showings(p_venue text, p_fixtures uuid[], p_note text default null) returns int
language plpgsql security definer set search_path to '' as $$
declare f uuid; n int := 0;
begin
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if cardinality(p_fixtures) > 60 then raise exception 'too_many'; end if;
  foreach f in array p_fixtures loop perform public._showing_add(p_venue, f, p_note, auth.uid()); n := n + 1; end loop;
  return n;
end $$;
revoke all on function public.owner_add_showings(text, uuid[], text) from public, anon;
grant execute on function public.owner_add_showings(text, uuid[], text) to authenticated;

-- Remove a showing: deleted if nobody marked "going", otherwise cancelled (so they're told)
create or replace function public.owner_remove_showing(p_event uuid) returns text
language plpgsql security definer set search_path to '' as $$
declare e public.events;
begin
  select * into e from public.events where id = p_event and fixture_id is not null;
  if not found or not public.can_manage_venue(e.venue_id) then raise exception 'not_owner'; end if;
  if exists (select 1 from public.going where event_id = p_event) then
    update public.events set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_as = 'venue', cancel_reason = 'The venue is no longer showing this match.' where id = p_event;
    return 'cancelled';
  end if;
  delete from public.events where id = p_event; return 'deleted';
end $$;
revoke all on function public.owner_remove_showing(uuid) from public, anon;
grant execute on function public.owner_remove_showing(uuid) to authenticated;

-- A fixture we haven't got: an owner adds it and shows it in one go (30 a day at most)
create or replace function public.owner_add_fixture(p_venue text, p_sport text, p_competition text, p_home text, p_away text, p_title text, p_kickoff timestamptz, p_duration int default null) returns uuid
language plpgsql security definer set search_path to '' as $$
declare fid uuid; t text := coalesce(nullif(trim(p_title), ''), trim(p_home) || ' vs ' || trim(p_away));
begin
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if p_kickoff < now() - interval '3 hours' or p_kickoff > now() + interval '120 days' then raise exception 'bad_time'; end if;
  if (select count(*) from public.fixtures where created_by = auth.uid() and created_at > now() - interval '1 day') >= 30 then raise exception 'too_many'; end if;
  select id into fid from public.fixtures where abs(extract(epoch from kickoff - p_kickoff)) < 3 * 3600 and extensions.similarity(lower(title), lower(t)) >= 0.6 limit 1;
  if fid is null then
    insert into public.fixtures (sport, competition, home, away, title, kickoff, duration_min, source, created_by)
    values (p_sport, trim(p_competition), nullif(trim(p_home), ''), nullif(trim(p_away), ''), t, p_kickoff,
            coalesce(p_duration, case p_sport when 'football' then 120 when 'darts' then 240 when 'boxing' then 300 when 'mma' then 300 when 'motorsport' then 150 when 'golf' then 300 when 'cricket' then 420 when 'tennis' then 180 else 150 end),
            'Added by ' || coalesce((select name from public.venues where id = p_venue), 'a venue'), auth.uid())
    returning id into fid;
  end if;
  perform public._showing_add(p_venue, fid, null, auth.uid());
  return fid;
end $$;
revoke all on function public.owner_add_fixture(text, text, text, text, text, text, timestamptz, int) from public, anon;
grant execute on function public.owner_add_fixture(text, text, text, text, text, text, timestamptz, int) to authenticated;

-- ---------- admins ----------
create or replace function public.admin_fixture_save(p jsonb) returns uuid
language plpgsql security definer set search_path to '' as $$
declare fid uuid := nullif(p->>'id','')::uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if fid is null then
    insert into public.fixtures (sport, competition, home, away, title, kickoff, duration_min, time_tbc, note, source)
    values (p->>'sport', p->>'competition', nullif(p->>'home',''), nullif(p->>'away',''), p->>'title', (p->>'kickoff')::timestamptz,
            coalesce((p->>'duration')::int, 120), coalesce((p->>'tbc')::bool, false), nullif(p->>'note',''), 'Admin') returning id into fid;
  else
    update public.fixtures set sport = coalesce(p->>'sport', sport), competition = coalesce(p->>'competition', competition),
      home = case when p ? 'home' then nullif(p->>'home','') else home end, away = case when p ? 'away' then nullif(p->>'away','') else away end,
      title = coalesce(p->>'title', title), kickoff = coalesce((p->>'kickoff')::timestamptz, kickoff), duration_min = coalesce((p->>'duration')::int, duration_min),
      time_tbc = coalesce((p->>'tbc')::bool, time_tbc), status = coalesce(p->>'status', status), note = case when p ? 'note' then nullif(p->>'note','') else note end
    where id = fid;
    -- keep the showings' date and time in step
    update public.events e set event_date = ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date,
      time_text = case when f.time_tbc then 'Time to be confirmed' else to_char(f.kickoff at time zone 'Asia/Nicosia', 'HH24:MI') end,
      title = left('Showing: ' || f.title, 120)
      from public.fixtures f where f.id = fid and e.fixture_id = fid and e.source = 'the venue';
  end if;
  perform public._admin_log('admin_fixture_save', p, coalesce(p->>'title', 'fixture'));
  return fid;
end $$;
revoke all on function public.admin_fixture_save(jsonb) from public, anon;
grant execute on function public.admin_fixture_save(jsonb) to authenticated;

-- ---------- what the app reads ----------
-- Per fixture: fans following either team, people going, and verified watchers so far (numbers only)
create or replace function public.sports_meta(p_ids uuid[]) returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_object_agg(f.id, jsonb_build_object(
     'fans', (select count(distinct t.user_id) from public.fan_teams t where t.team in (f.home, f.away, f.competition)),
     'going', (select count(*) from public.going g join public.events e on e.id = g.event_id where e.fixture_id = f.id and e.cancelled_at is null),
     'watched', (select count(*) from public.visits v join public.events e on e.venue_id = v.venue_id and e.fixture_id = f.id and e.cancelled_at is null
                  where v.confirmed_at is not null and v.started_at between f.kickoff - interval '8 hours' and f.kickoff + make_interval(mins => f.duration_min)
                    and public._stay_covers_match(v, f)))), '{}'::jsonb)
  from public.fixtures f where f.id = any(p_ids[1:300]) $$;
revoke all on function public.sports_meta(uuid[]) from public;
grant execute on function public.sports_meta(uuid[]) to anon, authenticated;

-- A member's own sports record (the Sports page "Your season" card)
create or replace function public.my_sports() returns jsonb
language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'teams', coalesce((select jsonb_agg(team order by created_at) from public.fan_teams where user_id = auth.uid()), '[]'),
    'watched', coalesce((select jsonb_agg(jsonb_build_object('f', w.fixture_id, 'title', w.title, 'sport', w.sport, 'comp', w.competition, 'at', w.kickoff, 'venue', w.venue_id, 'auto', w.auto) order by w.kickoff desc)
                 from public._watches(auth.uid(), null) w), '[]'))
  where auth.uid() is not null $$;
revoke all on function public.my_sports() from public, anon;
grant execute on function public.my_sports() to authenticated;

-- Owners: sports insights for one bar
create or replace function public.owner_sports(p_venue text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare res jsonb; d text;
begin
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  select district into d from public.venues where id = p_venue;
  with ws as (select * from public._watches(null, p_venue)),
  past as (select e.id, f.id fid, f.title, f.competition, f.sport, f.kickoff,
             (select count(*) from public.going g where g.event_id = e.id) going,
             (select count(*) from ws where ws.fixture_id = f.id and ws.auto) auto_n,
             (select count(*) from ws where ws.fixture_id = f.id and not ws.auto) hand_n
           from public.events e join public.fixtures f on f.id = e.fixture_id
           where e.venue_id = p_venue and e.cancelled_at is null and f.kickoff < now() and f.kickoff > now() - interval '120 days'),
  nights as (select night, count(*) n from public.biz_points where kind = 'venue' and target = p_venue and reason = 'visit' and night > current_date - 90 group by night),
  mnights as (select distinct ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date night from public.events e join public.fixtures f on f.id = e.fixture_id
              where e.venue_id = p_venue and e.cancelled_at is null and f.kickoff > now() - interval '90 days' and f.kickoff < now()),
  up as (select f.id, f.title, f.competition, f.sport, f.kickoff, f.time_tbc,
            (select count(distinct t.user_id) from public.fan_teams t where t.team in (f.home, f.away, f.competition)) fans,
            (select count(*) from public.events e join public.venues v on v.id = e.venue_id where e.fixture_id = f.id and e.cancelled_at is null) places,
            (select count(*) from public.events e join public.venues v on v.id = e.venue_id where e.fixture_id = f.id and e.cancelled_at is null and v.district = d) places_here,
            (select e.id from public.events e where e.fixture_id = f.id and e.venue_id = p_venue and e.cancelled_at is null) mine
          from public.fixtures f where f.kickoff > now() - interval '2 hours' and f.kickoff < now() + interval '21 days' and f.status <> 'cancelled')
  select jsonb_build_object(
    'showings', (select count(*) from past),
    'watchers', (select count(*) from ws),
    'auto', (select count(*) from ws where auto),
    'loyal', (select count(*) from (select user_id from ws group by 1 having count(*) >= 3) x),
    'match_avg', (select round(avg(coalesce(n.n, 0)), 1) from mnights m left join nights n using (night)),
    'other_avg', (select round(avg(n), 1) from nights where night not in (select night from mnights)),
    'by_comp', coalesce((select jsonb_agg(x order by x.n desc) from (select competition c, count(*) n from ws group by 1 order by 2 desc limit 8) x), '[]'),
    'past', coalesce((select jsonb_agg(p order by p.kickoff desc) from (select * from past order by kickoff desc limit 40) p), '[]'),
    'upcoming', coalesce((select jsonb_agg(u order by u.kickoff) from up u), '[]'))
  into res;
  return res;
end $$;
revoke all on function public.owner_sports(text) from public, anon;
grant execute on function public.owner_sports(text) to authenticated;

-- ---------- points, activity and achievements after each match ----------
-- Every 15 minutes: matches that finished in the last 3 days. Watching earns the member 8 points
-- (automatic stay) or 4 (checked in by hand) and the bar 2. Then achievements are re-checked.
create or replace function public._sport_tick() returns int
language plpgsql security definer set search_path to '' as $$
declare w record; n int := 0;
begin
  for w in select * from public._watches(null, null) x where x.ends < now() and x.ends > now() - interval '3 days' loop
    insert into public.points_ledger (user_id, amount, reason, ref) values (w.user_id, case when w.auto then 8 else 4 end, 'match', w.fixture_id::text)
      on conflict do nothing;
    if found then
      n := n + 1;
      perform public._biz_give('venue', w.venue_id, 2, 'match_fan', w.user_id || ':' || w.fixture_id, w.night, w.event_id, w.user_id);
      perform public._act(w.user_id, 'watched', 'venue', w.venue_id, jsonb_build_object('title', w.title, 'auto', w.auto, 'comp', w.competition), w.ends);
      perform public._award(w.user_id);
    end if;
  end loop;
  return n;
end $$;
revoke all on function public._sport_tick() from public, anon, authenticated;

-- Daily at 10:00 Cyprus: "your team plays today" for fans, when at least one place is showing it
create or replace function public._sport_fan_alerts() returns int
language plpgsql security definer set search_path to '' as $$
declare r record; n int := 0;
begin
  for r in select t.user_id, f.id fid, f.title, f.kickoff, f.time_tbc, min(t.team) team,
                  (select count(*) from public.events e where e.fixture_id = f.id and e.cancelled_at is null) places
             from public.fixtures f join public.fan_teams t on t.team in (f.home, f.away, f.competition)
            where f.status = 'scheduled' and ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date = ((now() at time zone 'Asia/Nicosia'))::date
              and not exists (select 1 from public.sport_notified s where s.user_id = t.user_id and s.fixture_id = f.id)
            group by t.user_id, f.id loop
    if r.places = 0 then continue; end if;
    insert into public.sport_notified (user_id, fixture_id) values (r.user_id, r.fid) on conflict do nothing;
    insert into public.notifications (user_id, kind, body) values (r.user_id, 'sport',
      '⚽ ' || r.title || case when r.time_tbc then ' is on today' else ' kicks off at ' || to_char(r.kickoff at time zone 'Asia/Nicosia', 'HH24:MI') end
      || '. ' || r.places || case when r.places = 1 then ' place is' else ' places are' end || ' showing it. Tap to see where.');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._sport_fan_alerts() from public, anon, authenticated;

do $$ begin
  perform cron.unschedule(jobname) from cron.job where jobname in ('sport-tick', 'sport-fan-alerts');
  perform cron.schedule('sport-tick', '*/15 * * * *', 'select public._sport_tick()');
  perform cron.schedule('sport-fan-alerts', '3 8 * * *', 'select public._sport_fan_alerts()');
end $$;

-- Member sports metrics (added to _achv_life / _achv_occ below)
create or replace function public._match_life(p_uid uuid) returns table(metric text, n integer)
language sql stable security definer set search_path to '' as $$
  with w as (select * from public._watches(p_uid, null))
  select 'matches', (select count(*) from w)::int
  union all select 'match_sports', (select count(distinct sport) from w)::int
  union all select 'team_loyal', coalesce((select max(c) from (select t, count(*) c from w cross join unnest(array[w.home, w.away]) t where t is not null group by t) x), 0)::int
  union all select 'match_bars', (select count(distinct venue_id) from w)::int
  union all select 'fights', (select count(*) from w where sport in ('boxing','mma'))::int
  union all select 'darts', (select count(*) from w where sport = 'darts')::int $$;
create or replace function public._match_occ(p_uid uuid) returns table(metric text, d date, n integer)
language sql stable security definer set search_path to '' as $$
  with w as (select * from public._watches(p_uid, null))
  select 'matches', date_trunc('month', night)::date, count(*)::int from w group by 2
  union all select 'match_night', night, count(*)::int from w group by night
  union all select 'boxing_day', max(night), count(*)::int from w where sport = 'football' and extract(month from night) = 12 and extract(day from night) = 26 group by extract(year from night) $$;
create or replace function public._match_biz_life(p_kind text, p_target text) returns table(metric text, n integer)
language sql stable security definer set search_path to '' as $$
  with w as (select * from public._watches(null, p_target) where p_kind = 'venue')
  select 'showings', (select count(*) from public.events e join public.fixtures f on f.id = e.fixture_id
                       where p_kind = 'venue' and e.venue_id = p_target and e.cancelled_at is null and f.kickoff < now())::int
  union all select 'match_fans', (select count(*) from w)::int
  union all select 'loyal_fans', (select count(*) from (select user_id from w group by 1 having count(*) >= 3) x)::int $$;
create or replace function public._match_biz_occ(p_kind text, p_target text) returns table(metric text, d date, n integer)
language sql stable security definer set search_path to '' as $$
  with w as (select * from public._watches(null, p_target) where p_kind = 'venue')
  select 'match_crowd', max(night), count(*)::int from w group by fixture_id
  union all select 'match_fans', date_trunc('month', night)::date, count(*)::int from w group by 2
  union all select 'showings', date_trunc('month', ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours'))::date, count(*)::int
    from public.events e join public.fixtures f on f.id = e.fixture_id
   where p_kind = 'venue' and e.venue_id = p_target and e.cancelled_at is null and f.kickoff < now() group by 2 $$;
revoke all on function public._match_life(uuid) from public, anon, authenticated;
revoke all on function public._match_occ(uuid) from public, anon, authenticated;
revoke all on function public._match_biz_life(text, text) from public, anon, authenticated;
revoke all on function public._match_biz_occ(text, text) from public, anon, authenticated;

-- Hook the metrics in, and add the achievement definitions (patched in place)
do $$ declare fn text; d text; n text; add text;
begin
  foreach fn in array array['_achv_life(uuid)|union all select m.metric, m.n from public._match_life(p_uid) m',
                            '_achv_occ(uuid)|union all select m.metric, m.d, m.n from public._match_occ(p_uid) m',
                            '_biz_life(text,text)|union all select m.metric, m.n from public._match_biz_life(p_kind, p_target) m',
                            '_biz_occ(text,text)|union all select m.metric, m.d, m.n from public._match_biz_occ(p_kind, p_target) m'] loop
    d := pg_get_functiondef(('public.' || split_part(fn, '|', 1))::regprocedure);
    if position('_match_' in d) > 0 then continue; end if;
    n := regexp_replace(d, '\s*\$function\$\s*$', E'\n  ' || split_part(fn, '|', 2) || E'\n$function$\n');
    if n = d then raise exception '% edit did not apply', fn; end if;
    execute n;
  end loop;

  d := pg_get_functiondef('public._achv_def()'::regprocedure);
  if position('kick_off' in d) = 0 then
    add := $a$, ('kick_off','Kick-Off','bronze',1,'life','matches'), ('l_match10','Matchday Regular','silver',10,'life','matches'),
      ('l_match50','Terrace Legend','gold',50,'life','matches'), ('l_match150','Ultra','legend',150,'life','matches'),
      ('all_rounder','All-Rounder','silver',3,'life','match_sports'), ('true_colours','True Colours','gold',10,'life','team_loyal'),
      ('away_days','Away Days','silver',5,'life','match_bars'), ('fight_night','Fight Night','bronze',1,'life','fights'),
      ('oche','On the Oche','silver',3,'life','darts'), ('m_match4','Match Month','bronze',4,'month','matches'),
      ('m_match10','Can’t Miss a Game','silver',10,'month','matches'), ('hat_trick','Hat-Trick','gold',3,'night','match_night'),
      ('boxing_day','Boxing Day Football','silver',1,'year','boxing_day')$a$;
    n := regexp_replace(d, '\)(\s*)\$function\$\s*$', ')' || add || E'\n$function$\n');
    if n = d then raise exception '_achv_def edit did not apply'; end if;
    execute n;
  end if;

  d := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  if position('sp_show1' in d) = 0 then
    add := $a$, ('venue','sp_show1','Game On','bronze',1,'life','showings'), ('venue','sp_show25','Sports Bar','silver',25,'life','showings'),
      ('venue','sp_show100','Home of Sport','gold',100,'life','showings'), ('venue','sp_fans25','Fans Welcome','bronze',25,'life','match_fans'),
      ('venue','sp_fans100','Matchday Magnet','silver',100,'life','match_fans'), ('venue','sp_fans500','Fortress','gold',500,'life','match_fans'),
      ('venue','sp_loyal5','Supporters Club','silver',5,'life','loyal_fans'), ('venue','sp_loyal20','Twelfth Man','gold',20,'life','loyal_fans'),
      ('venue','sp_crowd10','Big Screen Crowd','silver',10,'night','match_crowd'), ('venue','sp_crowd30','Stadium Atmosphere','gold',30,'night','match_crowd'),
      ('venue','spm_show8','Fixture-Packed Month','bronze',8,'month','showings'), ('venue','spm_fans50','Matchday Month','silver',50,'month','match_fans')$a$;
    n := regexp_replace(d, '\)(\s*)\$function\$\s*$', ')' || add || E'\n$function$\n');
    if n = d then raise exception '_biz_achv_def edit did not apply'; end if;
    execute n;
  end if;
end $$;

-- Activity log: show "watched" in a Sports tab (app side), and log new fan teams
create or replace function public._fan_team_log() returns trigger language plpgsql security definer set search_path to '' as $$
begin perform public._act(new.user_id, 'fan_team', 'team', new.team, '{}'::jsonb); return null; end $$;
drop trigger if exists fan_team_log on public.fan_teams;
create trigger fan_team_log after insert on public.fan_teams for each row execute function public._fan_team_log();
