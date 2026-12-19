-- "This bar shows every Premier League match": standing showing rules.
-- A rule (bar + competition, or '*' for every sport the app lists) makes a showing for each matching fixture
-- in the next 14 days, once a day, the same way an owner ticking the match would (_showing_add).
-- Rules come from the owner (sports tools), from Muse (daily file, showing_rules) or an admin.
--   * A showing removed by the owner or an admin is never re-made by a rule (showing_rule_skips, filled by a trigger).
--   * A rule an owner or admin switched (on or off) is theirs: Muse can't change it.
--   * No showing when the bar is shut that night (closures) or its hours say it's closed at kick-off.
--   * Turning a rule off removes the future showings that rule made, unless someone said they're going
--     (those are cancelled, so they're told), and never touches showings the owner picked by hand.

create table if not exists public.showing_rules (
  venue_id text not null references public.venues(id) on delete cascade,
  competition text not null,                       -- exactly fixtures.competition, or '*'
  source text not null check (source in ('owner', 'muse', 'admin')),
  source_url text,
  checked date,
  active boolean not null default true,
  set_by uuid,                                     -- the owner/admin who last switched it; null when Muse set it
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (venue_id, competition));
alter table public.showing_rules enable row level security;
drop policy if exists "showing rules are public" on public.showing_rules;
create policy "showing rules are public" on public.showing_rules for select using (true);

-- Which showings a rule made (so turning the rule off can take back only those)
create table if not exists public.showing_rule_made (
  event_id uuid primary key references public.events(id) on delete cascade,
  venue_id text not null, competition text not null, made_at timestamptz not null default now());
alter table public.showing_rule_made enable row level security;   -- no policies: functions only

-- Showings removed by hand: a rule never brings these back
create table if not exists public.showing_rule_skips (
  venue_id text not null references public.venues(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (venue_id, fixture_id));
alter table public.showing_rule_skips enable row level security;  -- no policies: functions only
create index if not exists showing_rule_skips_fixture on public.showing_rule_skips (fixture_id);
create index if not exists showing_rule_made_venue on public.showing_rule_made (venue_id, competition);

create or replace function public._showing_skip_on_delete() returns trigger
language plpgsql security definer set search_path to '' as $$
begin
  if old.fixture_id is not null and coalesce(current_setting('cn.rule_cleanup', true), '') <> 'on' then
    insert into public.showing_rule_skips (venue_id, fixture_id) values (old.venue_id, old.fixture_id) on conflict do nothing;
  end if;
  return old;
end $$;
revoke all on function public._showing_skip_on_delete() from public, anon, authenticated;
drop trigger if exists showing_skip_on_delete on public.events;
create trigger showing_skip_on_delete after delete on public.events for each row execute function public._showing_skip_on_delete();

-- Is a place open at this moment, by its stored hours? Unknown hours count as open (we don't block on missing data).
-- hours: 7 entries, Monday first; each null (closed), [open, close] or [[open, close], ...] in minutes, close may pass 1440.
create or replace function public._open_at(p_hours jsonb, p_at timestamptz) returns boolean
language plpgsql immutable set search_path to '' as $$
declare t timestamp := p_at at time zone 'Asia/Nicosia'; m int; d int; y int; sp jsonb; x jsonb;
begin
  if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then return true; end if;
  m := extract(hour from t)::int * 60 + extract(minute from t)::int;
  d := extract(isodow from t)::int - 1; y := (d + 6) % 7;
  sp := p_hours -> d;   -- today
  if sp is not null and jsonb_typeof(sp) = 'array' then
    for x in select * from jsonb_array_elements(case when jsonb_typeof(sp -> 0) = 'array' then sp else jsonb_build_array(sp) end) loop
      if m >= (x->>0)::int and m < (x->>1)::int then return true; end if;
    end loop;
  end if;
  sp := p_hours -> y;   -- yesterday's opening that runs past midnight
  if sp is not null and jsonb_typeof(sp) = 'array' then
    for x in select * from jsonb_array_elements(case when jsonb_typeof(sp -> 0) = 'array' then sp else jsonb_build_array(sp) end) loop
      if (x->>1)::int > 1440 and m + 1440 < (x->>1)::int then return true; end if;
    end loop;
  end if;
  return false;
end $$;

-- Make the showings the rules call for (all bars, or one). Returns how many were made.
create or replace function public._showing_rules_apply(p_venue text default null) returns int
language plpgsql security definer set search_path to '' as $$
declare r record; n int := 0; eid uuid;
begin
  for r in
    select sr.venue_id, sr.competition, sr.source, sr.source_url, f.id fid,
           ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date night
    from public.showing_rules sr
    join public.venues v on v.id = sr.venue_id and not coalesce(v.hidden, false) and not coalesce(v.test_only, false)
    join public.fixtures f on (sr.competition = '*' or f.competition = sr.competition)
    where sr.active and (p_venue is null or sr.venue_id = p_venue)
      and f.status <> 'cancelled' and f.kickoff > now() and f.kickoff < now() + interval '14 days'
      and (f.time_tbc or public._open_at(v.hours, f.kickoff))
      and not exists (select 1 from public.events e where e.venue_id = sr.venue_id and e.fixture_id = f.id)  -- cancelled ones too: never re-made
      and not exists (select 1 from public.showing_rule_skips k where k.venue_id = sr.venue_id and k.fixture_id = f.id)
      and not exists (select 1 from public.closures c where c.kind = 'venue' and c.target = sr.venue_id
                        and ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date between c.from_date and c.to_date)
  loop
    eid := public._showing_add(r.venue_id, r.fid, null, null);
    update public.events set source_url = coalesce(source_url, r.source_url),
           descr = coalesce(descr, case when r.competition = '*' then 'Shows all live sport.' else 'Shows every ' || r.competition || ' match.' end)
     where id = eid;
    insert into public.showing_rule_made (event_id, venue_id, competition) values (eid, r.venue_id, r.competition) on conflict do nothing;
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._showing_rules_apply(text) from public, anon, authenticated;

-- Take back the future showings a rule made (when it's turned off). Kept if someone said going: then cancelled.
create or replace function public._showing_rule_takeback(p_venue text, p_competition text) returns int
language plpgsql security definer set search_path to '' as $$
declare r record; n int := 0;
begin
  perform set_config('cn.rule_cleanup', 'on', true);   -- these aren't removals by hand: no skip records
  for r in select m.event_id, exists (select 1 from public.going g where g.event_id = m.event_id) has_going
           from public.showing_rule_made m join public.events e on e.id = m.event_id
           join public.fixtures f on f.id = e.fixture_id
           where m.venue_id = p_venue and m.competition = p_competition and e.cancelled_at is null and f.kickoff > now()
  loop
    if r.has_going then
      update public.events set cancelled_at = now(), cancelled_as = 'venue', cancel_reason = 'The venue is no longer showing this match.' where id = r.event_id;
    else
      delete from public.events where id = r.event_id;
    end if;
    n := n + 1;
  end loop;
  perform set_config('cn.rule_cleanup', '', true);
  return n;
end $$;
revoke all on function public._showing_rule_takeback(text, text) from public, anon, authenticated;

-- Muse's showing_rules rows (daily file). Owner-managed bars are left to their owner.
create or replace function public._showing_rules_upsert(p jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare r jsonb; vid text; ex public.showing_rules; added int := 0; updated int := 0; kept_off int := 0; owner_bar int := 0; nf jsonb := '[]'; made int;
begin
  for r in select * from jsonb_array_elements(coalesce(p, '[]')) loop
    select id into vid from public.venues where id = r->>'venue_id';
    if vid is null then select id into vid from public.venues where muse_id = r->>'venue_id'; end if;
    if vid is null then select venue_id into vid from public.venue_aliases where muse_id = r->>'venue_id'; end if;
    if vid is null then nf := nf || jsonb_build_object('venue_id', r->>'venue_id', 'why', 'place not found'); continue; end if;
    if coalesce(r->>'competition', '') <> '*' and not exists (select 1 from public.fixtures where competition = r->>'competition') then
      nf := nf || jsonb_build_object('venue_id', r->>'venue_id', 'why', 'competition not known: ' || coalesce(r->>'competition', '')); vid := null; continue; end if;
    if exists (select 1 from public.venues where id = vid and claimed_by is not null) then owner_bar := owner_bar + 1; vid := null; continue; end if;
    select * into ex from public.showing_rules where venue_id = vid and competition = r->>'competition';
    if found and ex.set_by is not null then kept_off := kept_off + 1;   -- an owner or admin decided (on or off): Muse doesn't change it
    elsif coalesce((r->>'active')::boolean, true) = false then
      if found then update public.showing_rules set active = false, checked = (r->>'checked')::date, updated_at = now() where venue_id = vid and competition = r->>'competition';
        perform public._showing_rule_takeback(vid, r->>'competition'); updated := updated + 1; end if;
    elsif found then
      update public.showing_rules set active = true, source_url = coalesce(r->>'source_url', source_url), checked = (r->>'checked')::date, updated_at = now()
       where venue_id = vid and competition = r->>'competition'; updated := updated + 1;
    else
      insert into public.showing_rules (venue_id, competition, source, source_url, checked) values (vid, r->>'competition', 'muse', r->>'source_url', (r->>'checked')::date);
      added := added + 1;
    end if;
    vid := null; ex := null;
  end loop;
  made := public._showing_rules_apply();
  return jsonb_build_object('rules_added', added, 'rules_updated', updated, 'rules_owner_decided', kept_off, 'rules_owner_bar', owner_bar,
                            'rules_not_added', nf, 'showings_made', made);
end $$;
revoke all on function public._showing_rules_upsert(jsonb) from public, anon, authenticated;

-- Owner sports tools: the bar's rules, and the competitions it could pick (anything with fixtures in the next 6 weeks)
create or replace function public.owner_showing_rules(p_venue text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  return jsonb_build_object(
    'rules', coalesce((select jsonb_agg(jsonb_build_object('competition', competition, 'source', source, 'active', active, 'source_url', source_url) order by competition)
                       from public.showing_rules where venue_id = p_venue), '[]'),
    'competitions', coalesce((select jsonb_agg(x order by x->>'competition') from (
        select jsonb_build_object('competition', competition, 'sport', min(sport), 'n', count(*)) x
        from public.fixtures where kickoff > now() and kickoff < now() + interval '42 days' and status <> 'cancelled' group by competition) q), '[]'));
end $$;
revoke all on function public.owner_showing_rules(text) from public, anon;
grant execute on function public.owner_showing_rules(text) to authenticated;

create or replace function public.owner_set_showing_rule(p_venue text, p_competition text, p_on boolean) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare n int := 0;
begin
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if p_competition <> '*' and not exists (select 1 from public.fixtures where competition = p_competition) then raise exception 'unknown_competition'; end if;
  insert into public.showing_rules (venue_id, competition, source, active, set_by)
  values (p_venue, p_competition, case when public.is_admin() and not exists (select 1 from public.venues where id = p_venue and claimed_by = auth.uid()) then 'admin' else 'owner' end, p_on, auth.uid())
  on conflict (venue_id, competition) do update set active = p_on, set_by = auth.uid(), updated_at = now(),
     source = case when public.showing_rules.source = 'muse' and p_on then 'owner' else public.showing_rules.source end;
  if p_on then
    -- A showing removed by hand earlier stays removed; switching the rule on again doesn't undo that.
    n := public._showing_rules_apply(p_venue);
  else
    n := public._showing_rule_takeback(p_venue, p_competition);
  end if;
  return jsonb_build_object('changed', n);
end $$;
revoke all on function public.owner_set_showing_rule(text, text, boolean) from public, anon;
grant execute on function public.owner_set_showing_rule(text, text, boolean) to authenticated;

-- Daily, after the fixture readers (05:37 UTC): make the showings for the next 14 days
do $$ begin
  perform cron.unschedule('showing-rules') where exists (select 1 from cron.job where jobname = 'showing-rules');
  perform cron.schedule('showing-rules', '17 6 * * *', 'select public._showing_rules_apply()');
end $$;

-- Muse imports: run the showing rules step at the end of _muse_upsert
do $mig$
declare d text;
begin
  d := pg_get_functiondef('public._muse_upsert(jsonb)'::regprocedure);
  if position('_showing_rules_upsert' in d) = 0 then
    d := replace(d, $a$|| public._muse_deals_upsert(p->'deals');$a$, $b$|| public._muse_deals_upsert(p->'deals') || public._showing_rules_upsert(p->'showing_rules');$b$);
    if position('_showing_rules_upsert' in d) = 0 then raise exception 'could not patch _muse_upsert'; end if;
    execute d;
  end if;
end $mig$;
