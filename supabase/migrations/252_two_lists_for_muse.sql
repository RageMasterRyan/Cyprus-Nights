-- 252: two lists for Muse, and what the app does with the answers.
--   * muse_missing_places(): places that event listings name and the app doesn't know, with how many shows were turned down there.
--     Muse finds out what each one is, adds it, or says it's one we have. Then the app brings its shows back by itself.
--   * muse_quiet_places(): places that usually have live music, karaoke, a DJ, a quiz or dancing, with nothing listed for the next
--     two weeks. Mostly they announce it on Facebook or Instagram, which the script can't read. About 20 a day, each in its turn.
--   tools/muse_export.py writes both into muse/app/ every morning, so they hold only what is public anyway.
--   * Muse answers in its daily file ("listing_places", brief section 4). An admin's answer always stands, and an admin can take
--     Muse's back in Admin → Schedule check. Places turned down 20 times or more stay the owner's to refuse: Muse can only add them.

-- Muse looked and either couldn't tell, or said no to a place that's waiting for the owner: not handed out again for 30 days.
create table if not exists public.listing_place_looked (place_norm text primary key, note text, looked_at timestamptz not null default now());
alter table public.listing_place_looked enable row level security;
revoke all on table public.listing_place_looked from public, anon, authenticated;

-- The bars whose own websites the script reads every morning (supabase/functions/schedule-check/index.ts, SOURCES)
create or replace function public._own_site_bars() returns text[] language sql immutable set search_path to '' as $f$ select array['meeting', 'v330', 'v201', 'v329', 'v1784'] $f$;

create or replace function public.muse_missing_places() returns table (place text, name text, district text, lat double precision, lng double precision,
  shows integer, first_date date, last_date date, titles text[], links text[], maybe text) language sql stable security definer set search_path to '' as $f$
  with f as (select public._place_norm(x.place) pn, x.* from public.listing_finds x
              where x.status = 'rejected' and x.event_date >= public.cy_today() and btrim(coalesce(x.place, '')) <> ''),
  g as (select f.pn, mode() within group (order by f.place) label, mode() within group (order by f.district) dist, count(*)::int n,
               -- one pin only when the listings agree on it (within about 1 km)
               case when max(f.lat) - min(f.lat) < 0.01 and max(f.lng) - min(f.lng) < 0.012 then avg(f.lat) end la,
               case when max(f.lat) - min(f.lat) < 0.01 and max(f.lng) - min(f.lng) < 0.012 then avg(f.lng) end lo,
               mode() within group (order by f.venue_id) mb,
               min(f.event_date) d1, max(f.event_date) d2,
               (array_agg(distinct f.title))[1:3] tt, (array_agg(distinct f.url) filter (where f.url is not null))[1:3] uu from f group by f.pn)
  select g.pn, g.label, g.dist, g.la, g.lo, g.n, g.d1, g.d2, g.tt, g.uu, g.mb from g
   where not exists (select 1 from public.listing_place_answers a where a.place_norm = g.pn)
     and not exists (select 1 from public.listing_place_looked l where l.place_norm = g.pn and l.looked_at > now() - interval '30 days')
     and not public._only_a_town(g.label)
   order by g.n desc, g.d1, g.pn limit 300
$f$;

create or replace function public.muse_quiet_places() returns table (venue_id text, name text, district text, usually text[], last_show date, last_title text, look_at text[])
language sql stable security definer set search_path to '' as $f$
  with v as (
    select v.id, v.name, v.district, array(select t from unnest(v.tags) t where t in ('live_music', 'dj', 'karaoke', 'quiz', 'dancing') order by 1) us,
           array(select x from (select v.website x where v.website is not null union select jsonb_array_elements_text(case when jsonb_typeof(v.links) = 'array' then v.links else '[]' end)) l
                  where x ~ '^https?://' and x !~* 'tripadvisor|foursquare|google\.' order by 1) lk
      from public.venues v
     where not coalesce(v.hidden, false) and not coalesce(v.test_only, false) and v.claimed_by is null and v.kind <> 'event_venue'
       and v.tags && array['live_music', 'dj', 'karaoke', 'quiz', 'dancing']
       -- the script reads these every morning: the bar's own website, or its calendar
       and v.id <> all (public._own_site_bars()) and not exists (select 1 from public.sched_feeds s where s.venue_id = v.id and s.enabled)
       and not exists (select 1 from public.closures c where c.kind = 'venue' and c.target = v.id and public.cy_today() + 7 between c.from_date and c.to_date)
       and not exists (select 1 from public.events e where e.venue_id = v.id and e.fixture_id is null and e.cancelled_at is null
                        and e.event_date between public.cy_today() and public.cy_today() + 13)),
  p as (select v.*, l.event_date, l.title from v left join lateral (select e.event_date, e.title from public.events e where e.venue_id = v.id and e.fixture_id is null
          and e.cancelled_at is null and e.event_date between public.cy_today() - 60 and public.cy_today() - 1 order by e.event_date desc limit 1) l on true)
  -- everyone's turn comes every 12 days; every 4 days where the app has known a show in the last two months
  select p.id, p.name, p.district, p.us, p.event_date, p.title, p.lk from p
   where cardinality(p.lk) > 0
     and (('x' || substr(md5(p.id), 1, 6))::bit(24)::int + (public.cy_today() - date '2026-01-01')) % (case when p.event_date is null then 12 else 4 end) = 0
   order by p.event_date desc nulls last, p.name
$f$;

-- "the-old-pub", or an ID of Muse's own ("CNV-1A2B3C4D")
create or replace function public._muse_place_id(p text) returns text language sql stable set search_path to '' as $f$
  select coalesce((select v.id from public.venues v where v.id = p), (select v.id from public.venues v where v.muse_id = p limit 1),
                  (select a.venue_id from public.venue_aliases a where a.muse_id = p limit 1))
$f$;

-- What Muse found out about missing places: [{"keys": ["karanti bar", …], "venue_id": …} or {"keys", "reason"} or {"keys", "cannot_tell": true}]
create or replace function public._listing_answers(p jsonb) returns jsonb language plpgsql security definer set search_path to '' as $f$
declare it jsonb; k text; ks text[]; vid text; lbl text; n_yes int := 0; n_no int := 0; n_look int := 0; rest jsonb := '[]'; why text; no boolean;
begin
  for it in select * from jsonb_array_elements(coalesce(p, '[]'::jsonb)) loop
    lbl := it->'keys'->>0; why := nullif(left(btrim(coalesce(it->>'reason', '')), 290), ''); vid := null;
    no := why is not null and not coalesce((it->>'cannot_tell')::boolean, false);
    -- only places a listing named, and that nobody has answered yet
    ks := array(select distinct x.k from jsonb_array_elements_text(coalesce(it->'keys', '[]'::jsonb)) x(k)
                 where exists (select 1 from public.listing_finds f where f.status = 'rejected' and public._place_norm(f.place) = x.k)
                   and not exists (select 1 from public.listing_place_answers a where a.place_norm = x.k));
    if cardinality(ks) = 0 then rest := rest || jsonb_build_object('place', lbl, 'why', 'nothing to do: it has an answer already, or its shows are over'); continue; end if;
    if nullif(it->>'venue_id', '') is not null then
      vid := public._muse_place_id(it->>'venue_id');
      if vid is null then rest := rest || jsonb_build_object('place', lbl, 'why', 'the place ' || (it->>'venue_id') || ' isn''t on the map'); continue; end if;
      if exists (select 1 from public.venues v where v.id = vid and (v.hidden or v.test_only)) then
        rest := rest || jsonb_build_object('place', lbl, 'why', 'the team took that place off the map, so its shows stay off too'); continue; end if;
      -- a bar's own website knows best what is on there, so an address in a listing doesn't add to it
      if vid = any (public._own_site_bars()) then
        insert into public.listing_place_looked (place_norm, note) select x, 'It''s ' || v.name || ', whose own website the app reads' from unnest(ks) x, public.venues v where v.id = vid
          on conflict (place_norm) do update set note = excluded.note, looked_at = now();
        n_look := n_look + 1; rest := rest || jsonb_build_object('place', lbl, 'why', 'thanks: the app reads that bar''s own website, so its shows are in already'); continue; end if;
    end if;
    foreach k in array ks loop
      select mode() within group (order by f.place) into lbl from public.listing_finds f where public._place_norm(f.place) = k;
      if vid is not null then
        insert into public.listing_place_answers (place_norm, venue_id, reason, label) values (k, vid, 'Muse', lbl) on conflict (place_norm) do nothing;
      elsif no and (select count(*) from public.listing_finds f where f.status = 'rejected' and public._place_norm(f.place) = k) < 20 then
        insert into public.listing_place_answers (place_norm, venue_id, reason, label) values (k, null, 'Muse: ' || why, lbl) on conflict (place_norm) do nothing;
        update public.listing_finds f set status = 'dismissed', decided_at = now() where f.status = 'rejected' and public._place_norm(f.place) = k;
      end if;
      if vid is null then  -- after an admin takes a "no" back, Muse isn't asked again straight away either
        insert into public.listing_place_looked (place_norm, note) values (k, why) on conflict (place_norm) do update set note = excluded.note, looked_at = now();
      end if;
    end loop;
    if vid is not null then n_yes := n_yes + 1; elsif no then n_no := n_no + 1; else n_look := n_look + 1; end if;
  end loop;
  return jsonb_build_object('linked', n_yes, 'said_no', n_no, 'cannot_tell', n_look, 'left', rest);
end $f$;

do $do$
declare d text; f text;
begin
  -- a Muse file: its answers go in after its new places, then the shows that were turned down are looked at once more
  d := pg_get_functiondef('public._muse_exec(jsonb,text)'::regprocedure);
  if position('_listing_answers' in d) = 0 then
    d := replace(d, 'lr jsonb; a jsonb;', 'lr jsonb; a jsonb; ans jsonb; again jsonb;');
    d := replace(d, '  return jsonb_build_object(''imported'', up, ''items'', done, ''held_for_admin'', holds, ''settled_by_learning'', learned);',
      '  perform set_config(''cn.admin_logged'', ''1'', true);  -- one line in the activity log for the file, not one for every show brought back
  if jsonb_array_length(coalesce(p->''listing_places'', ''[]''::jsonb)) > 0 then ans := public._listing_answers(p->''listing_places''); end if;
  begin again := public._listing_retry(false); exception when others then again := jsonb_build_object(''error'', left(sqlerrm, 300)); end;
  return jsonb_build_object(''imported'', up, ''items'', done, ''held_for_admin'', holds, ''settled_by_learning'', learned, ''again'', again)
         || case when ans is null then ''{}''::jsonb else jsonb_build_object(''listing_places'', ans) end;');
    if position('ans jsonb' in d) = 0 or position('_listing_answers' in d) = 0 then raise exception '_muse_exec changed shape'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public._muse_run(jsonb)'::regprocedure);
  if position('brought back' in d) = 0 then
    d := replace(d, '|| case when coalesce((dup->>''merged'')::int, 0) > 0',
      '|| case when coalesce((rep->''again''->>''new'')::int, 0) > 0 then '', '' || (rep->''again''->>''new'') || '' shows brought back at places we know now'' else '''' end
              || case when coalesce((dup->>''merged'')::int, 0) > 0');
    if position('brought back' in d) = 0 then raise exception '_muse_run changed shape'; end if;
    execute d;
  end if;
  -- the owner sees what Muse found out about a place that waits for them
  d := pg_get_functiondef('public.admin_listing_places()'::regprocedure);
  if position('listing_place_looked' in d) = 0 then
    d := replace(d, '''sources'', g.sources, ''url'', g.url)', '''sources'', g.sources, ''url'', g.url,
          ''muse'', (select l.note from public.listing_place_looked l where l.place_norm = g.pn))');
    if position('listing_place_looked' in d) = 0 then raise exception 'admin_listing_places changed shape'; end if;
    execute d;
  end if;
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('_own_site_bars', '_muse_place_id', '_listing_answers') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;

-- A whole file the owner lets in by hand now gets the search for shows we already had too, like every other file. That can take longer
-- than the 8 seconds an ordinary click gets.
create or replace function public.admin_muse_run_decide(p_run text, p_ok boolean) returns jsonb language plpgsql security definer set search_path to '' set statement_timeout to '60s' as $f$
declare r public.muse_runs; rep jsonb; dup jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into r from public.muse_runs where run_id = p_run and status = 'held' for update;
  if r.run_id is null then raise exception 'not_found'; end if;
  if p_ok then
    rep := public._muse_exec(r.plan, r.run_id);
    begin dup := public._dup_scan_shows(false); exception when others then dup := jsonb_build_object('error', left(sqlerrm, 300)); end;
    rep := rep || jsonb_build_object('duplicates', dup);
  end if;
  update public.muse_runs set status = case when p_ok then 'applied' else 'rejected' end, report = rep, decided_at = now(), decided_by = auth.uid() where run_id = p_run;
  perform public._admin_log('admin_muse_run_decide', jsonb_build_object('run', p_run, 'ok', p_ok), (case when p_ok then 'Let in' else 'Turned down' end) || ' the whole Muse file ' || p_run);
  return coalesce(rep, '{}'::jsonb);
end $f$;

revoke all on function public.muse_missing_places(), public.muse_quiet_places() from public;
grant execute on function public.muse_missing_places(), public.muse_quiet_places() to anon, authenticated, service_role;
