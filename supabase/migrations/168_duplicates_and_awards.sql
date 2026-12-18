-- 168: duplicate protection, duplicate checkers with a decision record, and leaderboard awards.
--
-- Why each part exists (for later sessions):
-- (a) Points for "going", show stays and kept promises used the show's id in the points key, so the
--     same show listed twice paid a bar and an act twice. The key is now the person + the night, so two
--     copies of a show can never pay twice, whatever else goes wrong.
-- (b) Bars only had awards for the top 3; they now also get "top 10 in district / island" monthly awards
--     and two lifetime titles for staying near the top. Acts get two new lifetime titles.
-- (c) The schedule check skipped a new show when its title loosely matched another show that night
--     (so "Candlelight: Queen vs ABBA" hid "Candlelight: Coldplay"). It now skips only a clear copy:
--     same title and a start time within 45 minutes, or a near-identical title at the same time.
-- (d) A bar listed twice at the same spot, once as a bar and once as a plain "events venue" from a listings
--     import, counts as a clear copy: the bar version is kept. dup_checks records every possible duplicate found, what was done with it (merged automatically,
--     merged by an admin, or "not a duplicate") and which sources the two copies came from. Source pairs
--     that keep turning out to be real duplicates are matched more readily; pairs that keep turning out
--     not to be duplicates need a closer match before they are flagged again.

-- (a) once per night ------------------------------------------------------------------------------
create or replace function public._biz_on_going() returns trigger language plpgsql security definer set search_path = '' as $$
declare e record; a text;
begin
  select id, venue_id, act_ids, event_date into e from public.events where id = new.event_id;
  if not found then return null; end if;
  perform public._biz_give('venue', e.venue_id, 1, 'going', new.user_id || ':' || e.event_date, e.event_date, e.id, new.user_id);
  foreach a in array coalesce(e.act_ids, '{}') loop
    perform public._biz_give('act', a, 1, 'going', new.user_id || ':' || e.event_date, e.event_date, e.id, new.user_id);
  end loop;
  return null;
end $$;

create or replace function public._award_show_attend(p_visit uuid) returns void language plpgsql security definer set search_path = '' as $$
declare v public.visits; e public.events; a text; n date; kept boolean;
begin
  select * into v from public.visits where id = p_visit; if not found then return; end if;
  n := ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date;
  for e in select * from public.events where venue_id = v.venue_id and event_date = n and cancelled_at is null loop
    if not public._stay_covers_show(v, e) then continue; end if;
    kept := exists (select 1 from public.going g where g.user_id = v.user_id and g.event_id = e.id);
    foreach a in array coalesce(e.act_ids, '{}') loop
      perform public._biz_give('act', a, 2, 'attend', v.user_id || ':' || n, n, e.id, v.user_id);
      if kept then perform public._biz_give('act', a, 3, 'kept', v.user_id || ':' || n, n, e.id, v.user_id); end if;
    end loop;
    if kept then perform public._biz_give('venue', v.venue_id, 3, 'kept', v.user_id || ':' || n, n, e.id, v.user_id); end if;
  end loop;
end $$;

do $$
declare src text; old text := $o$delete from public.biz_points b using public.events e where b.reason in ('attend','kept') and b.ref = u || ':' || e.id and e.venue_id = v and e.event_date = n;$o$;
begin
  src := pg_get_functiondef('public._undo_visit(uuid)'::regprocedure);
  if position(old in src) = 0 then
    if position('b.ref = u || '':'' || n and ((b.kind' in src) > 0 then return; end if;
    raise exception '_undo_visit text changed';
  end if;
  src := replace(src, old, old || $n$
  delete from public.biz_points b where b.reason in ('attend','kept') and b.ref = u || ':' || n and ((b.kind = 'venue' and b.target = v)
    or (b.kind = 'act' and b.target in (select unnest(e.act_ids) from public.events e where e.venue_id = v and e.event_date = n)));$n$);
  execute src;
end $$;

-- (b) leaderboard awards ---------------------------------------------------------------------------
do $$
declare src text;
begin
  src := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  if position('vlb_d10' in src) = 0 then
    src := replace(src, $o$('venue','vlb_d3',$o$, $n$('venue','vlb_d10','District Top Ten','bronze',1,'month','lb_d10'), ('venue','vlb_i10','Island Top Ten','silver',1,'month','lb_i10'),
  ('venue','vl_pod6','Podium Regular','gold',6,'life','lb_d3'), ('venue','vl_d10x6','Always in the Mix','gold',6,'life','lb_d10'),
  ('act','al_i3x3','Podium Regular','silver',3,'life','lb_i3'), ('act','al_i10x6','Always on the Bill','gold',6,'life','lb_i10'),
  ('venue','vlb_d3',$n$);
    execute src;
  end if;
  src := pg_get_functiondef('public._crown_leaderboards(boolean)'::regprocedure);
  if position('''d10''' in src) = 0 then
    if position($o$('d3', rd <= 3), ('i1', ri = 1)$o$ in src) = 0 then raise exception '_crown_leaderboards text changed'; end if;
    src := replace(src, $o$('d3', rd <= 3), ('i1', ri = 1)$o$, $n$('d3', rd <= 3), ('d10', rd <= 10), ('i10', ri <= 10), ('i1', ri = 1)$n$);
    execute src;
  end if;
end $$;

-- (c) clearer "same show" test ---------------------------------------------------------------------
create or replace function public._dup_same_show(p_date date, t1 text, tm1 text, t2 text, tm2 text) returns boolean
language plpgsql stable set search_path = '' as $$
declare s1 timestamptz := public._show_start(p_date, tm1); s2 timestamptz := public._show_start(p_date, tm2);
        n1 text := public._sched_norm(t1); n2 text := public._sched_norm(t2); gap numeric;
begin
  if n1 = '' or n2 = '' then return false; end if;
  if s1 is not null and s2 is not null then gap := abs(extract(epoch from s1 - s2)); if gap > 2700 then return false; end if; end if;
  if n1 = n2 then return true; end if;
  return gap is not null and gap <= 900 and extensions.similarity(n1, n2) >= 0.6;
end $$;

do $$
declare src text;
begin
  src := pg_get_functiondef('public._sched_save(text,jsonb,boolean,text)'::regprocedure);
  if position('_dup_same_show' in src) > 0 then return; end if;
  if position('e.event_date = d and public._sched_same(e.title, t)' in src) = 0 or position('f.event_date = d and public._sched_same(f.title, t)' in src) = 0 then
    raise exception '_sched_save text changed';
  end if;
  src := replace(src, 'e.event_date = d and public._sched_same(e.title, t)', 'e.event_date = d and e.cancelled_at is null and public._dup_same_show(d, e.title, e.time_text, t, it->>''time'')');
  src := replace(src, 'f.event_date = d and public._sched_same(f.title, t)', 'f.event_date = d and public._dup_same_show(d, f.title, f.time_text, t, it->>''time'')');
  execute src;
end $$;

-- (d) duplicate checks -------------------------------------------------------------------------------
create table if not exists public.dup_checks (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('show', 'venue', 'act')),
  a_id text not null,
  b_id text not null,
  score real not null default 0,
  reason text,
  certain boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'merged', 'not_dup', 'auto_merged', 'gone')),
  src_a text, src_b text, src_pair text,
  kept_id text,
  dropped_label text,
  found_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid,
  unique (kind, a_id, b_id)
);
alter table public.dup_checks enable row level security;
create index if not exists dup_checks_pending on public.dup_checks (kind) where status = 'pending';

-- Groups a free-text source into the place it came from, so decisions can be counted per source.
create or replace function public._src_group(s text) returns text language sql immutable set search_path = '' as $$
  select case
    when s is null or btrim(s) = '' then 'unknown'
    when s in ('owner', 'act') then 'owner or act'
    when s = 'venue website' then 'bar websites'
    when s ilike '%onradar%' or s ilike '%on radar%' then 'onradar'
    when s ilike '%info.cy%' then 'info.cy'
    when s ilike '%cyprus.bz%' then 'Cyprus.bz'
    when s ilike '%minthis%' then 'Minthis'
    when s ilike '%cyprus events map%' then 'Cyprus Events Map'
    when s ilike '%facebook%' or s ilike '%instagram%' or s ilike '%social search%' then 'Facebook / Instagram'
    when s ilike '%eventshub%' then 'EventsHub'
    when s ilike 'a public listing%' then 'Muse (other listings)'
    else left(s, 40) end $$;

create or replace function public._src_pair(a text, b text) returns text language sql immutable set search_path = '' as $$
  select least(public._src_group(a), public._src_group(b)) || ' + ' || greatest(public._src_group(a), public._src_group(b)) $$;

-- +1: this pair of sources is nearly always a real duplicate; -1: nearly always not; 0: not enough decisions yet.
create or replace function public._dup_weight(p_kind text, p_pair text) returns int language sql stable set search_path = '' as $$
  select case when count(*) >= 5 and avg((status in ('merged', 'auto_merged'))::int) >= 0.9 then 1
              when count(*) >= 5 and avg((status = 'not_dup')::int) >= 0.8 then -1 else 0 end
    from public.dup_checks where kind = p_kind and src_pair = p_pair and status in ('merged', 'not_dup', 'auto_merged') $$;

create or replace function public._dup_src(p_kind text, p_id text) returns text language sql stable set search_path = '' as $$
  select case p_kind
    when 'show' then (select source from public.events where id::text = p_id)
    when 'venue' then (select coalesce(nullif(source, ''), case when muse_id is not null then 'Muse import' else 'added in the app' end) from public.venues where id = p_id)
    else (select case when muse_id is not null then 'Muse import' else 'added in the app' end from public.acts where id = p_id) end $$;

-- Moves everything that points at show p_drop onto p_keep, then deletes p_drop.
create or replace function public._merge_events(p_keep uuid, p_drop uuid) returns void language plpgsql security definer set search_path = '' as $$
declare k public.events; d public.events;
begin
  select * into k from public.events where id = p_keep; if not found then raise exception 'no_such_show'; end if;
  select * into d from public.events where id = p_drop; if not found then raise exception 'no_such_show'; end if;
  update public.events set muse_id = null, fixture_id = null where id = p_drop;
  update public.events set
    act_ids = (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(k.act_ids, '{}') || coalesce(d.act_ids, '{}')) x),
    descr = coalesce(k.descr, d.descr), pic_url = coalesce(k.pic_url, d.pic_url),
    time_text = case when public._show_start(k.event_date, k.time_text) is null and public._show_start(d.event_date, d.time_text) is not null then d.time_text else k.time_text end,
    muse_id = coalesce(k.muse_id, d.muse_id), fixture_id = coalesce(k.fixture_id, d.fixture_id), series_id = coalesce(k.series_id, d.series_id)
   where id = p_keep;
  update public.going g set event_id = p_keep where event_id = p_drop and not exists (select 1 from public.going x where x.user_id = g.user_id and x.event_id = p_keep);
  delete from public.going where event_id = p_drop;
  update public.my_calendar g set event_id = p_keep where event_id = p_drop and not exists (select 1 from public.my_calendar x where x.user_id = g.user_id and x.event_id = p_keep);
  delete from public.my_calendar where event_id = p_drop;
  update public.event_highlights set event_id = p_keep where event_id = p_drop and not exists (select 1 from public.event_highlights where event_id = p_keep);
  delete from public.event_highlights where event_id = p_drop;
  update public.show_comments set event_id = p_keep where event_id = p_drop;
  update public.notifications set event_id = p_keep where event_id = p_drop;
  update public.schedule_finds set event_id = p_keep where event_id = p_drop;
  delete from public.schedule_gone where event_id = p_drop;
  -- Points already paid twice for the two copies (from before points were once per night): drop the copy's.
  delete from public.biz_points b where b.event_id = p_drop and exists (select 1 from public.biz_points o where o.event_id = p_keep
    and o.kind = b.kind and o.target = b.target and o.reason = b.reason and split_part(o.ref, ':', 1) = split_part(b.ref, ':', 1));
  update public.biz_points set event_id = p_keep where event_id = p_drop;
  update public.biz_points_held set event_id = p_keep where event_id = p_drop;
  update public.act_queue set event_ids = array_replace(event_ids, p_drop, p_keep) where p_drop = any(event_ids);
  update public.plan_stop_bonuses set counted = array_replace(counted, p_drop::text, p_keep::text) where p_drop::text = any(counted);
  delete from public.events where id = p_drop;
end $$;

-- Scores a pair of shows at the same bar on the same night.
create or replace function public._dup_show_pair(p_a uuid, p_b uuid, out score real, out certain boolean, out reason text, out pair text)
language plpgsql stable set search_path = '' as $$
declare a public.events; b public.events; na text; nb text; sa timestamptz; sb timestamptz; gap numeric; sim real; shared boolean; w int; both_owner boolean;
begin
  score := 0; certain := false;
  select * into a from public.events where id = p_a; select * into b from public.events where id = p_b;
  if a.id is null or b.id is null then return; end if;
  pair := public._src_pair(a.source, b.source); w := public._dup_weight('show', pair);
  na := public._sched_norm(a.title); nb := public._sched_norm(b.title);
  sa := public._show_start(a.event_date, a.time_text); sb := public._show_start(b.event_date, b.time_text);
  if sa is not null and sb is not null then gap := abs(extract(epoch from sa - sb)); if gap > 2700 then reason := 'different start times'; return; end if; end if;
  sim := greatest(extensions.similarity(na, nb), extensions.word_similarity(na, nb), extensions.word_similarity(nb, na));
  shared := coalesce(a.act_ids && b.act_ids, false);
  both_owner := a.source in ('owner', 'act') and b.source in ('owner', 'act');
  score := least(1, sim + case when shared then 0.3 else 0 end + case when gap is not null and gap <= 900 then 0.1 else 0 end);
  reason := concat_ws(', ', case when na = nb then 'same title' when sim >= 0.5 then 'similar title' end,
                            case when shared then 'same act' end,
                            case when gap is not null and gap <= 900 then 'same start time' when gap is null then 'start time missing on one' end);
  if not both_owner then
    certain := (na = nb) or (shared and gap is not null and gap <= 900 and sim >= 0.5) or (w = 1 and gap is not null and gap <= 900 and sim >= 0.6);
  end if;
  if not certain and not (sim >= case when w = -1 then 0.6 else 0.4 end or shared or (gap is not null and gap <= 900 and sim >= 0.3)) then score := 0; end if;
end $$;

-- Looks at every upcoming show night by night. Clear copies are merged; anything else likely is listed for an admin.
create or replace function public._dup_scan_shows() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; j record; keep uuid; drop_ uuid; merged int := 0; flagged int := 0; checked int := 0; lbl text; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  update public.dup_checks c set status = 'gone', decided_at = now() where c.kind = 'show' and c.status = 'pending'
    and (not exists (select 1 from public.events e where e.id::text = c.a_id) or not exists (select 1 from public.events e where e.id::text = c.b_id));
  for r in select a.id aid, b.id bid from public.events a join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date and a.id < b.id
            where a.event_date >= today and a.cancelled_at is null and b.cancelled_at is null
              and not exists (select 1 from public.dup_checks c where c.kind = 'show' and c.a_id = a.id::text and c.b_id = b.id::text and c.status <> 'pending') loop
    if not exists (select 1 from public.events where id = r.aid) or not exists (select 1 from public.events where id = r.bid) then continue; end if;
    checked := checked + 1;
    select * into j from public._dup_show_pair(r.aid, r.bid);
    if j.score <= 0 and not j.certain then continue; end if;
    if j.certain then
      select e.id into keep from public.events e where e.id in (r.aid, r.bid)
        order by case when e.source in ('owner', 'act') then 1 when e.posted_by is not null then 2 when e.source = 'venue website' then 3 else 4 end,
                 (select count(*) from public.going g where g.event_id = e.id) desc, e.created_at limit 1;
      drop_ := case when keep = r.aid then r.bid else r.aid end;
      select title || ' · ' || to_char(event_date, 'FMDD Mon') || ' · ' || coalesce(time_text, '') into lbl from public.events where id = drop_;
      perform public._merge_events(keep, drop_);
      insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_a, src_b, src_pair, kept_id, dropped_label, decided_at)
        values ('show', r.aid::text, r.bid::text, j.score, j.reason, true, 'auto_merged', public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text), j.pair, keep::text, lbl, now())
        on conflict (kind, a_id, b_id) do update set status = 'auto_merged', kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now(), certain = true;
      merged := merged + 1;
    else
      insert into public.dup_checks (kind, a_id, b_id, score, reason, src_a, src_b, src_pair)
        values ('show', r.aid::text, r.bid::text, j.score, j.reason, public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text), j.pair)
        on conflict (kind, a_id, b_id) do update set score = excluded.score, reason = excluded.reason;
      flagged := flagged + 1;
    end if;
  end loop;
  return jsonb_build_object('checked', checked, 'merged', merged, 'flagged', flagged,
    'waiting', (select count(*) from public.dup_checks where kind = 'show' and status = 'pending'));
end $$;

-- Bars (within 150 m with similar names) and acts (similar names).
create or replace function public._dup_scan_places() returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; keep text; drop_ text; merged int := 0; flagged int := 0; w int; pair text; lbl text; ok boolean;
begin
  update public.dup_checks c set status = 'gone', decided_at = now() where c.kind = 'venue' and c.status = 'pending'
    and (not exists (select 1 from public.venues v where v.id = c.a_id) or not exists (select 1 from public.venues v where v.id = c.b_id));
  update public.dup_checks c set status = 'gone', decided_at = now() where c.kind = 'act' and c.status = 'pending'
    and (not exists (select 1 from public.acts v where v.id = c.a_id) or not exists (select 1 from public.acts v where v.id = c.b_id));
  for r in
    select 'venue' kind, a.id aid, b.id bid, public._sched_norm(a.name) na, public._sched_norm(b.name) nb,
           extensions.similarity(public._sched_norm(a.name), public._sched_norm(b.name)) sim,
           round((6371000 * 2 * asin(sqrt(power(sin(radians(b.lat - a.lat) / 2), 2) + cos(radians(a.lat)) * cos(radians(b.lat)) * power(sin(radians(b.lng - a.lng) / 2), 2))))::numeric) dist,
           a.claimed_by ca, b.claimed_by cb, a.test_only ta, b.test_only tb, a.kind ka, b.kind kb
      from public.venues a join public.venues b on a.id < b.id and abs(a.lat - b.lat) < 0.0014 and abs(a.lng - b.lng) < 0.0017
     where a.lat is not null and b.lat is not null
    union all
    select 'act', a.id, b.id, public._sched_norm(a.name), public._sched_norm(b.name), extensions.similarity(public._sched_norm(a.name), public._sched_norm(b.name)), null,
           a.claimed_by, b.claimed_by, coalesce(a.test_only, false), coalesce(b.test_only, false), null, null
      from public.acts a join public.acts b on a.id < b.id
  loop
    if r.na = '' or r.nb = '' then continue; end if;
    if r.kind = 'venue' and (select count(*) from public.venues where id in (r.aid, r.bid)) < 2 then continue; end if;
    if r.kind = 'act' and (select count(*) from public.acts where id in (r.aid, r.bid)) < 2 then continue; end if;
    if exists (select 1 from public.dup_checks c where c.kind = r.kind and c.a_id = r.aid and c.b_id = r.bid and c.status <> 'pending') then continue; end if;
    pair := public._src_pair(public._dup_src(r.kind, r.aid), public._dup_src(r.kind, r.bid)); w := public._dup_weight(r.kind, pair);
    if r.sim < (case when w = -1 then 0.75 when r.kind = 'venue' then 0.5 else 0.6 end) and r.na <> r.nb
       and not (r.kind = 'venue' and (position(r.na in r.nb) > 0 or position(r.nb in r.na) > 0) and least(length(r.na), length(r.nb)) >= 5) then continue; end if;
    ok := r.ta = r.tb and not (r.ca is not null and r.cb is not null and r.ca <> r.cb)
          and (r.na = r.nb or (w = 1 and r.sim >= 0.8))
          and (r.kind = 'act' or (r.dist <= 60 and (coalesce(r.ka, '') = coalesce(r.kb, '') or 'event_venue' in (r.ka, r.kb))));
    if ok then
      if r.kind = 'venue' then
        select v.id into keep from public.venues v where v.id in (r.aid, r.bid)
          order by (v.claimed_by is not null) desc, (v.kind is distinct from 'event_venue') desc, (select count(*) from public.events e where e.venue_id = v.id) desc, v.created_at limit 1;
        select name into lbl from public.venues where id = case when keep = r.aid then r.bid else r.aid end;
      else
        select v.id into keep from public.acts v where v.id in (r.aid, r.bid)
          order by (v.claimed_by is not null) desc, (select count(*) from public.events e where v.id = any(e.act_ids)) desc, v.created_at limit 1;
        select name into lbl from public.acts where id = case when keep = r.aid then r.bid else r.aid end;
      end if;
      drop_ := case when keep = r.aid then r.bid else r.aid end;
      perform public.admin_merge(r.kind, keep, drop_);
      insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_a, src_b, src_pair, kept_id, dropped_label, decided_at)
        values (r.kind, r.aid, r.bid, 1, 'same name' || case when r.kind = 'venue' then ', ' || r.dist || ' m apart' else '' end, true, 'auto_merged',
                public._dup_src(r.kind, r.aid), public._dup_src(r.kind, r.bid), pair, keep, lbl, now())
        on conflict (kind, a_id, b_id) do update set status = 'auto_merged', kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now(), certain = true;
      merged := merged + 1;
    else
      insert into public.dup_checks (kind, a_id, b_id, score, reason, src_a, src_b, src_pair)
        values (r.kind, r.aid, r.bid, r.sim,
                concat_ws(', ', case when r.na = r.nb then 'same name' else 'similar name' end,
                  case when r.kind = 'venue' then r.dist || ' m apart' end,
                  case when r.ca is not null and r.cb is not null then 'both have owners' end,
                  case when r.ka is distinct from r.kb and 'event_venue' not in (r.ka, r.kb) then 'different place types' end),
                public._dup_src(r.kind, r.aid), public._dup_src(r.kind, r.bid), pair)
        on conflict (kind, a_id, b_id) do update set score = excluded.score, reason = excluded.reason;
      flagged := flagged + 1;
    end if;
  end loop;
  return jsonb_build_object('merged', merged, 'flagged', flagged,
    'waiting', (select count(*) from public.dup_checks where kind in ('venue', 'act') and status = 'pending'));
end $$;

create or replace function public.admin_dup_scan(p_what text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare res jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_what = 'shows' then res := public._dup_scan_shows();
  elsif p_what = 'places' then res := public._dup_scan_places();
  else raise exception 'bad_kind'; end if;
  perform public._admin_log('admin_dup_scan', jsonb_build_object('p_what', p_what), 'Checked for duplicate ' || case when p_what = 'shows' then 'shows' else 'bars and acts' end
    || ': ' || (res->>'merged') || ' merged, ' || (res->>'flagged') || ' to check');
  return res;
end $$;

create or replace function public._dup_side(p_kind text, p_id text) returns jsonb language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'show' then (select jsonb_build_object('id', e.id, 'name', e.title, 'date', e.event_date, 'time', e.time_text, 'where', v.name, 'venue', e.venue_id,
        'source', e.source, 'acts', (select coalesce(jsonb_agg(a.name), '[]') from public.acts a where a.id = any(e.act_ids)),
        'going', (select count(*) from public.going g where g.event_id = e.id)) from public.events e left join public.venues v on v.id = e.venue_id where e.id::text = p_id)
    when 'venue' then (select jsonb_build_object('id', v.id, 'name', v.name, 'where', concat_ws(', ', v.area, v.district), 'kind', v.kind, 'source', public._dup_src('venue', v.id),
        'owner', v.claimed_by is not null, 'shows', (select count(*) from public.events e where e.venue_id = v.id), 'test', v.test_only) from public.venues v where v.id = p_id)
    else (select jsonb_build_object('id', a.id, 'name', a.name, 'source', public._dup_src('act', a.id), 'owner', a.claimed_by is not null,
        'shows', (select count(*) from public.events e where a.id = any(e.act_ids)), 'test', coalesce(a.test_only, false)) from public.acts a where a.id = p_id) end $$;

create or replace function public.admin_dup_list(p_what text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'score', round(c.score::numeric, 2), 'reason', c.reason, 'pair', c.src_pair,
        'a', public._dup_side(c.kind, c.a_id), 'b', public._dup_side(c.kind, c.b_id)) order by c.score desc, c.id), '[]')
      from (select * from public.dup_checks where status = 'pending' and ((p_what = 'shows' and kind = 'show') or (p_what = 'places' and kind in ('venue', 'act')))
            order by score desc limit 80) c),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'status', c.status, 'reason', c.reason, 'pair', c.src_pair, 'dropped', c.dropped_label,
        'kept', public._dup_side(c.kind, c.kept_id), 'at', c.decided_at) order by c.decided_at desc), '[]')
      from (select * from public.dup_checks where status in ('merged', 'auto_merged', 'not_dup') and ((p_what = 'shows' and kind = 'show') or (p_what = 'places' and kind in ('venue', 'act')))
            order by decided_at desc limit 25) c),
    'stats', (select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'pair', src_pair, 'merged', m, 'auto', au, 'not_dup', nd, 'waiting', w, 'weight', public._dup_weight(kind, src_pair))
        order by m + au + nd + w desc), '[]')
      from (select kind, src_pair, count(*) filter (where status = 'merged') m, count(*) filter (where status = 'auto_merged') au,
                   count(*) filter (where status = 'not_dup') nd, count(*) filter (where status = 'pending') w
              from public.dup_checks where (p_what = 'shows' and kind = 'show') or (p_what = 'places' and kind in ('venue', 'act')) group by 1, 2) s));
end $$;

create or replace function public.admin_dup_decide(p_id bigint, p_action text, p_keep text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.dup_checks; other text; lbl text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.dup_checks where id = p_id for update;
  if not found or c.status <> 'pending' then raise exception 'already_decided'; end if;
  if p_action = 'not_dup' then
    update public.dup_checks set status = 'not_dup', decided_at = now(), decided_by = auth.uid() where id = p_id;
    perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action),
      'Not a duplicate: ' || coalesce(public._dup_side(c.kind, c.a_id)->>'name', '?') || ' / ' || coalesce(public._dup_side(c.kind, c.b_id)->>'name', '?'));
    return jsonb_build_object('ok', true);
  elsif p_action <> 'merge' then raise exception 'bad_action'; end if;
  if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception 'pick_keep'; end if;
  other := case when p_keep = c.a_id then c.b_id else c.a_id end;
  lbl := public._dup_side(c.kind, other)->>'name';
  if c.kind = 'show' then perform public._merge_events(p_keep::uuid, other::uuid);
  else perform public.admin_merge(c.kind, p_keep, other); end if;
  update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid() where id = p_id;
  perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
    'Merged duplicate ' || c.kind || ': ' || coalesce(lbl, '?') || ' into ' || coalesce(public._dup_side(c.kind, p_keep)->>'name', '?'));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public._dup_same_show(date, text, text, text, text), public._src_group(text), public._src_pair(text, text), public._dup_weight(text, text),
  public._dup_src(text, text), public._merge_events(uuid, uuid), public._dup_show_pair(uuid, uuid), public._dup_scan_shows(), public._dup_scan_places(),
  public._dup_side(text, text) from public, anon, authenticated;
grant execute on function public._dup_scan_shows() to service_role;
revoke all on function public.admin_dup_scan(text), public.admin_dup_list(text), public.admin_dup_decide(bigint, text, text) from public, anon;
grant execute on function public.admin_dup_scan(text), public.admin_dup_list(text), public.admin_dup_decide(bigint, text, text) to authenticated;
