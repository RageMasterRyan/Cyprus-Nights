-- 169: owner's rules for duplicate shows (18 Dec 2026), plus two new checks.
--
-- When two listings look like the same show at the same bar on the same night:
--   * one is from the venue itself (its owner/act, or the bar's own website or calendar) -> merge, the venue's copy wins.
--   * both come from public listings the daily script reads (onradar, info.cy, Cyprus.bz, Minthis), or one from such a
--     listing and one from a Muse-only source -> merge; the copy from the listing that has given us the most shows wins.
--   * both come from sources only Muse can check (Facebook/Instagram, Cyprus Events Map, EventsHub, posters...) -> ask the admin.
--   * both posted by owners or acts -> ask the admin (they may mean two shows).
--   Certain copies (same title after tidying, or same act within 15 minutes) are still merged whatever the sources.
-- Two different titles under a shared heading ("Candlelight: Queen" vs "Candlelight: ABBA") are not duplicates.
--
-- New checks, listed for the admin (never changed automatically):
--   overlap:   one bar has two different shows whose times overlap (sports showings left out: bars show several at once).
--   act_clash: one act is listed at two different places at overlapping times.
-- A show with no end time is taken to last 2 hours. Shows with no start time are left out of these two checks.

alter table public.dup_checks drop constraint if exists dup_checks_kind_check;
alter table public.dup_checks add constraint dup_checks_kind_check check (kind in ('show', 'venue', 'act', 'overlap', 'act_clash'));

-- End of a show from its time text ("16:00–19:00", "8-11pm", "22:00–02:00"); null when none is given.
create or replace function public._show_end(p_date date, p_time text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare st timestamptz := public._show_start(p_date, p_time); tail text; en timestamptz;
begin
  if st is null then return null; end if;
  tail := substring(coalesce(p_time, '') from '[–-]\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)');
  if tail is null then return null; end if;
  if tail ~ '^\d{1,2}$' then tail := tail || ':00'; end if;
  en := public._show_start(p_date, tail);
  if en is null then return null; end if;
  if en <= st then en := en + interval '1 day'; end if;
  if en - st > interval '14 hours' then return null; end if;
  return en;
end $$;

-- Who a show's details came from: 0 the venue itself (owner/act), 1 the bar's own website or calendar,
-- 2 a public listing the daily script reads, 3 a source only Muse can check.
create or replace function public._show_src_rank(p_source text, p_posted uuid) returns int
language sql immutable set search_path = '' as $$
  select case when p_source in ('owner', 'act') or p_posted is not null then 0
              when public._src_group(p_source) = 'bar websites' then 1
              when public._src_group(p_source) in ('onradar', 'info.cy', 'Cyprus.bz', 'Minthis') then 2
              else 3 end $$;

drop function if exists public._dup_show_pair(uuid, uuid);
create function public._dup_show_pair(p_a uuid, p_b uuid, out score real, out certain boolean, out likely boolean, out reason text, out pair text)
language plpgsql stable set search_path = '' as $$
declare a public.events; b public.events; na text; nb text; sa timestamptz; sb timestamptz; gap numeric; sim real; shared boolean; w int; both_owner boolean;
        wa text[]; wb text[]; k int := 0; ta text; tb text;
begin
  score := 0; certain := false; likely := false;
  select * into a from public.events where id = p_a; select * into b from public.events where id = p_b;
  if a.id is null or b.id is null then return; end if;
  pair := public._src_pair(a.source, b.source); w := public._dup_weight('show', pair);
  na := public._sched_norm(a.title); nb := public._sched_norm(b.title);
  sa := public._show_start(a.event_date, a.time_text); sb := public._show_start(b.event_date, b.time_text);
  if sa is not null and sb is not null then gap := abs(extract(epoch from sa - sb)); if gap > 2700 then reason := 'different start times'; return; end if; end if;
  sim := greatest(extensions.similarity(na, nb), extensions.word_similarity(na, nb), extensions.word_similarity(nb, na));
  shared := coalesce(a.act_ids && b.act_ids, false);
  -- A shared heading with different endings ("Candlelight: Queen" / "Candlelight: ABBA") means two different shows.
  wa := regexp_split_to_array(na, '\s+'); wb := regexp_split_to_array(nb, '\s+');
  while k < least(array_length(wa, 1), array_length(wb, 1)) and wa[k + 1] = wb[k + 1] loop k := k + 1; end loop;
  ta := array_to_string(wa[k + 1:], ' '); tb := array_to_string(wb[k + 1:], ' ');
  if k > 0 and ta <> '' and tb <> '' and extensions.similarity(ta, tb) < 0.3 and not shared then reason := 'different shows under one heading'; return; end if;
  both_owner := a.source in ('owner', 'act') and b.source in ('owner', 'act');
  score := least(1, sim + case when shared then 0.3 else 0 end + case when gap is not null and gap <= 900 then 0.1 else 0 end);
  reason := concat_ws(', ', case when na = nb then 'same title' when sim >= 0.5 then 'similar title' end,
                            case when shared then 'same act' end,
                            case when gap is not null and gap <= 900 then 'same start time' when gap is null then 'start time missing on one' end);
  if not both_owner then
    certain := (na = nb) or (shared and gap is not null and gap <= 900 and sim >= 0.5) or (w = 1 and gap is not null and gap <= 900 and sim >= 0.6);
  end if;
  likely := certain or sim >= case when w = -1 then 0.6 else 0.5 end or shared;
  if not likely then score := 0; end if;
end $$;

drop function if exists public._dup_scan_shows();
create function public._dup_scan_shows(p_dry boolean default false) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record; j record; keep uuid; drop_ uuid; lbl text; today date := (now() at time zone 'Asia/Nicosia')::date;
        merged int := 0; flagged int := 0; checked int := 0; n_over int := 0; clashes int := 0; gone uuid[] := '{}'; ask boolean;
begin
  if not p_dry then
    update public.dup_checks c set status = 'gone', decided_at = now() where c.kind in ('show', 'overlap', 'act_clash') and c.status = 'pending'
      and (not exists (select 1 from public.events e where e.id::text = c.a_id and e.cancelled_at is null)
        or not exists (select 1 from public.events e where e.id::text = c.b_id and e.cancelled_at is null));
  end if;
  for r in select a.id aid, b.id bid, a.source sa, b.source sb, a.posted_by pa, b.posted_by pb, a.fixture_id fa, b.fixture_id fb,
                  public._show_start(a.event_date, a.time_text) s1, public._show_start(b.event_date, b.time_text) s2,
                  coalesce(public._show_end(a.event_date, a.time_text), public._show_start(a.event_date, a.time_text) + interval '2 hours') e1,
                  coalesce(public._show_end(b.event_date, b.time_text), public._show_start(b.event_date, b.time_text) + interval '2 hours') e2
             from public.events a join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date and a.id < b.id
            where a.event_date >= today and a.cancelled_at is null and b.cancelled_at is null
              and not exists (select 1 from public.dup_checks c where c.kind in ('show', 'overlap') and c.a_id = a.id::text and c.b_id = b.id::text and c.status <> 'pending') loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    if not exists (select 1 from public.events where id = r.aid) or not exists (select 1 from public.events where id = r.bid) then continue; end if;
    checked := checked + 1;
    select * into j from public._dup_show_pair(r.aid, r.bid);
    if j.likely then
      -- Ask the admin only when both copies come from sources only Muse can check, or both were posted by owners/acts.
      ask := not j.certain and ((public._show_src_rank(r.sa, r.pa) = 3 and public._show_src_rank(r.sb, r.pb) = 3)
                                or (r.sa in ('owner', 'act') and r.sb in ('owner', 'act')));
      if not ask then
        select e.id into keep from public.events e where e.id in (r.aid, r.bid)
          order by public._show_src_rank(e.source, e.posted_by),
                   (select count(*) from public.events x where public._src_group(x.source) = public._src_group(e.source)) desc,
                   (select count(*) from public.going g where g.event_id = e.id) desc, e.created_at limit 1;
        drop_ := case when keep = r.aid then r.bid else r.aid end;
        gone := gone || drop_; merged := merged + 1;
        if p_dry then continue; end if;
        select title || ' · ' || to_char(event_date, 'FMDD Mon') || ' · ' || coalesce(time_text, '') into lbl from public.events where id = drop_;
        perform public._merge_events(keep, drop_);
        insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_a, src_b, src_pair, kept_id, dropped_label, decided_at)
          values ('show', r.aid::text, r.bid::text, j.score, j.reason, j.certain, 'auto_merged', public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text), j.pair, keep::text, lbl, now())
          on conflict (kind, a_id, b_id) do update set status = 'auto_merged', kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now(), certain = excluded.certain;
        delete from public.dup_checks where kind = 'overlap' and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
      else
        flagged := flagged + 1;
        if p_dry then continue; end if;
        insert into public.dup_checks (kind, a_id, b_id, score, reason, src_a, src_b, src_pair)
          values ('show', r.aid::text, r.bid::text, j.score, j.reason || ' · both from sources only Muse checks', public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text), j.pair)
          on conflict (kind, a_id, b_id) do update set score = excluded.score, reason = excluded.reason;
      end if;
    else
      if not p_dry then delete from public.dup_checks where kind = 'show' and a_id = r.aid::text and b_id = r.bid::text and status = 'pending'; end if;
      -- Two different shows at one bar at the same time.
      if r.s1 is not null and r.s2 is not null and r.fa is null and r.fb is null and r.s1 < r.e2 and r.s2 < r.e1
         and not exists (select 1 from public.dup_checks c where c.kind = 'overlap' and c.a_id = r.aid::text and c.b_id = r.bid::text) then
        n_over := n_over + 1;
        if p_dry then continue; end if;
        insert into public.dup_checks (kind, a_id, b_id, reason, src_a, src_b, src_pair)
          values ('overlap', r.aid::text, r.bid::text, 'two shows at this place at the same time', public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text),
                  public._src_pair(r.sa, r.sb));
      end if;
    end if;
  end loop;
  -- One act listed at two places at overlapping times.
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
    'waiting', (select count(*) from public.dup_checks where kind in ('show', 'overlap', 'act_clash') and status = 'pending'));
end $$;

-- The admin list and decisions understand the two new kinds (they are shows).
do $$
declare src text;
begin
  src := pg_get_functiondef('public._dup_side(text,text)'::regprocedure);
  if position('act_clash' in src) = 0 then
    src := replace(src, 'select case p_kind', 'select case case when p_kind in (''overlap'', ''act_clash'') then ''show'' else p_kind end');
    execute src;
  end if;
  src := pg_get_functiondef('public.admin_dup_list(text)'::regprocedure);
  if position('''act_clash''' in src) = 0 then
    src := replace(src, '(p_what = ''shows'' and kind = ''show'')', '(p_what = ''shows'' and kind in (''show'', ''overlap'', ''act_clash''))');
    execute src;
  end if;
end $$;

do $$
declare src text;
begin
  src := pg_get_functiondef('public.admin_dup_decide(bigint,text,text)'::regprocedure);
  if position('act_clash' in src) = 0 then
    src := replace(src, 'if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception ''pick_keep''; end if;',
      'if c.kind = ''act_clash'' then raise exception ''cannot_merge''; end if;
  if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception ''pick_keep''; end if;');
    src := replace(src, 'if c.kind = ''show'' then perform public._merge_events', 'if c.kind in (''show'', ''overlap'') then perform public._merge_events');
    execute src;
  end if;
end $$;

revoke all on function public._show_end(date, text), public._show_src_rank(text, uuid), public._dup_show_pair(uuid, uuid), public._dup_scan_shows(boolean)
  from public, anon, authenticated;
grant execute on function public._dup_scan_shows(boolean) to service_role;

-- (applied as show_conflict_rules_2) Minthis Resort's events page is the resort's own website, so it counts as "the venue's own".
-- Two shows that both come from the venue itself are not flagged as overlapping: resorts and bars run things side by side,
-- and the venue knows its own schedule.
create or replace function public._show_src_rank(p_source text, p_posted uuid) returns int
language sql immutable set search_path = '' as $$
  select case when p_source in ('owner', 'act') or p_posted is not null then 0
              when public._src_group(p_source) in ('bar websites', 'Minthis') then 1
              when public._src_group(p_source) in ('onradar', 'info.cy', 'Cyprus.bz') then 2
              else 3 end $$;

do $$
declare src text;
begin
  src := pg_get_functiondef('public._dup_scan_shows(boolean)'::regprocedure);
  if position('_show_src_rank(r.sa, r.pa) <= 1' in src) > 0 then return; end if;
  src := replace(src, 'if r.s1 is not null and r.s2 is not null and r.fa is null and r.fb is null and r.s1 < r.e2 and r.s2 < r.e1',
    'if r.s1 is not null and r.s2 is not null and r.fa is null and r.fb is null and r.s1 < r.e2 and r.s2 < r.e1
         and not (public._show_src_rank(r.sa, r.pa) <= 1 and public._show_src_rank(r.sb, r.pb) <= 1)');
  if position('_show_src_rank(r.sa, r.pa) <= 1' in src) = 0 then raise exception 'scan text changed'; end if;
  execute src;
end $$;
