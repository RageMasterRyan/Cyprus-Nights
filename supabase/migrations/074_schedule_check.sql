-- 074: Weekly schedule check. A server job reads the published schedules of five bars
-- (The Meeting Bar, Du Soleil, Bor Dello, Moondog's, Aura) and stores new events as proposals.
-- Nothing goes live until an admin taps Add in Admin -> Schedule check.
create table if not exists public.schedule_finds (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id) on delete cascade,
  event_date date not null,
  title text not null,
  time_text text,
  source_url text,
  status text not null default 'pending' check (status in ('pending','added','skipped')),
  found_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id),
  event_id uuid references public.events(id) on delete set null
);
create unique index if not exists schedule_finds_key on public.schedule_finds (venue_id, event_date, lower(title));
alter table public.schedule_finds enable row level security;

create or replace function public._sched_norm(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(t,'')), '[^a-z0-9]', '', 'g');
$$;

-- Called only by the schedule-check server job (service role).
create or replace function public._sched_save(p_venue text, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare it jsonb; d date; t text; nt text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date; a uuid; n int;
begin
  if not exists (select 1 from public.venues where id = p_venue) then return 0; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    t := left(btrim(coalesce(it->>'title','')), 140);
    if d is null or d < today or d > today + 120 or t = '' then continue; end if;
    nt := public._sched_norm(t);
    if nt = '' then continue; end if;
    -- Already on the app that day with a similar title?
    if exists (select 1 from public.events e where e.venue_id = p_venue and e.event_date = d and e.cancelled_at is null
                 and (left(public._sched_norm(e.title),10) = left(nt,10)
                      or position(public._sched_norm(e.title) in nt) > 0 or position(nt in public._sched_norm(e.title)) > 0)) then continue; end if;
    -- Already proposed (pending, added or skipped)?
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d
                 and (lower(f.title) = lower(t) or left(public._sched_norm(f.title),10) = left(nt,10))) then continue; end if;
    insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url)
      values (p_venue, d, t, nullif(left(btrim(coalesce(it->>'time','')),40),''), nullif(it->>'url',''))
      on conflict do nothing;
    if found then made := made + 1; end if;
  end loop;
  return made;
end $$;
revoke all on function public._sched_save(text, jsonb) from public, anon, authenticated;
grant execute on function public._sched_save(text, jsonb) to service_role;

-- After a run: one notification to admins if anything new is waiting.
create or replace function public._sched_notify(p_new int) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid; n int;
begin
  if coalesce(p_new,0) <= 0 then return; end if;
  n := (select count(*) from public.schedule_finds where status = 'pending');
  for a in select user_id from public.admins loop
    insert into public.notifications (user_id, kind, body) values (a, 'schedule_finds',
      '📅 Weekly schedule check: ' || p_new || ' new event' || case when p_new = 1 then '' else 's' end
      || ' found on bar websites (' || n || ' waiting). Add or skip them in Admin → Schedule check.');
  end loop;
end $$;
revoke all on function public._sched_notify(int) from public, anon, authenticated;
grant execute on function public._sched_notify(int) to service_role;

create or replace function public.admin_schedule_finds() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'venue_id', f.venue_id, 'venue', v.name, 'district', v.district,
      'date', f.event_date, 'title', f.title, 'time', f.time_text, 'url', f.source_url, 'found_at', f.found_at)
      order by f.event_date, v.name)
    from public.schedule_finds f join public.venues v on v.id = f.venue_id
    where f.status = 'pending' and f.event_date >= (now() at time zone 'Asia/Nicosia')::date), '[]'::jsonb);
end $$;
revoke all on function public.admin_schedule_finds() from public, anon;
grant execute on function public.admin_schedule_finds() to authenticated;

create or replace function public.admin_schedule_decide(p_id uuid, p_add boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare f public.schedule_finds; eid uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into f from public.schedule_finds where id = p_id and status = 'pending' for update;
  if not found then return 'gone'; end if;
  if p_add then
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by)
      values (f.venue_id, '{}', f.title, f.event_date, coalesce(nullif(f.time_text,''), 'time not published'), 'venue website', auth.uid()) returning id into eid;
  end if;
  update public.schedule_finds set status = case when p_add then 'added' else 'skipped' end,
    decided_at = now(), decided_by = auth.uid(), event_id = eid where id = p_id;
  return case when p_add then 'added' else 'skipped' end;
end $$;
revoke all on function public.admin_schedule_decide(uuid, boolean) from public, anon;
grant execute on function public.admin_schedule_decide(uuid, boolean) to authenticated;

create or replace function public._kick_schedule_check() returns void
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/schedule-check',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$$;
revoke all on function public._kick_schedule_check() from public, anon, authenticated;

-- Mondays 05:37 UTC (about 7:37am in Cyprus).
select cron.unschedule('schedule-check') where exists (select 1 from cron.job where jobname = 'schedule-check');
select cron.schedule('schedule-check', '37 5 * * 1', 'select public._kick_schedule_check()');

do $mig$
declare f text;
begin
  f := regexp_replace(pg_get_functiondef('public._push_title(text)'::regprocedure), 'when ''admin_message'' then', 'when ''schedule_finds'' then ''Schedule check'' when ''admin_message'' then');
  if position('schedule_finds' in f) = 0 then raise exception 'push title edit did not apply'; end if;
  execute f;
end $mig$;
