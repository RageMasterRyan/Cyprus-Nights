-- 076: Bars and acts with an owner are told when the schedule check adds their shows,
-- and admins can run the check on demand (Admin -> Schedule check -> Run the check now).

-- One notification per bar owner and per act owner for a batch of website events.
create or replace function public._sched_tell(p_events uuid[], p_venues boolean, p_act text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; lst text;
begin
  if coalesce(cardinality(p_events), 0) = 0 then return; end if;
  if p_venues then
    for r in select v.id, v.claimed_by, count(*) n, min(e.id::text)::uuid one,
        string_agg(e.title || ' (' || trim(to_char(e.event_date, 'Dy FMDD Mon')) || ')', ', ' order by e.event_date) l
      from public.events e join public.venues v on v.id = e.venue_id
      where e.id = any(p_events) and v.claimed_by is not null group by v.id, v.claimed_by loop
      lst := r.l; if length(lst) > 220 then lst := left(lst, 217) || '…'; end if;
      insert into public.notifications (user_id, kind, body, venue_id, event_id) values (r.claimed_by, 'sched_added',
        'Cyprus Nights found ' || case when r.n = 1 then 'a new show' else r.n || ' new shows' end || ' on your website and added '
        || case when r.n = 1 then 'it' else 'them' end || ' to your page: ' || lst || '. You can change or cancel them in your dashboard.',
        r.id, case when r.n = 1 then r.one end);
    end loop;
  end if;
  for r in select a.id, a.claimed_by, count(*) n, min(e.id::text)::uuid one,
      string_agg(coalesce(v.name, 'a bar') || ', ' || trim(to_char(e.event_date, 'Dy FMDD Mon')), '; ' order by e.event_date) l
    from public.events e join public.acts a on a.id = any(e.act_ids) left join public.venues v on v.id = e.venue_id
    where e.id = any(p_events) and a.claimed_by is not null and e.cancelled_at is null and (p_act is null or a.id = p_act) group by a.id, a.claimed_by loop
    lst := r.l; if length(lst) > 220 then lst := left(lst, 217) || '…'; end if;
    insert into public.notifications (user_id, kind, body, act_id, event_id) values (r.claimed_by, 'sched_added',
      'Cyprus Nights found ' || case when r.n = 1 then 'your show' else r.n || ' of your shows' end || ' on the bar’s website and added '
      || case when r.n = 1 then 'it' else 'them' end || ' to your profile: ' || lst || '.',
      r.id, case when r.n = 1 then r.one end);
  end loop;
end $$;
revoke all on function public._sched_tell(uuid[], boolean, text) from public, anon, authenticated;

-- _sched_save: remember what this run added and tell the owners at the end.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._sched_save(text,jsonb)'::regprocedure);
  f := replace(f, 'owner uuid; vname text; x text[];', 'owner uuid; vname text; x text[]; added uuid[] := ''{}'';');
  f := replace(f, '    made := made + 1;', '    made := made + 1; added := added || eid;');
  f := replace(f, E'  return made;\nend', E'  perform public._sched_tell(added, true);\n  return made;\nend');
  if position('_sched_tell(added' in f) = 0 or position('added := added || eid' in f) = 0 then raise exception '_sched_save edit did not apply'; end if;
  execute f;
  -- An act linked later by an admin: that act's owner (only) hears about the shows too.
  f := pg_get_functiondef('public.admin_act_decide(uuid,text,text)'::regprocedure);
  f := replace(f, '    update public.events set act_ids = act_ids || aid where id = any(q.event_ids) and not aid = any(act_ids);',
    E'    update public.events set act_ids = act_ids || aid where id = any(q.event_ids) and not aid = any(act_ids);\n    perform public._sched_tell(q.event_ids, false, aid);');
  if position('_sched_tell(q.event_ids' in f) = 0 then raise exception 'admin_act_decide edit did not apply'; end if;
  execute f;
  f := regexp_replace(pg_get_functiondef('public._push_title(text)'::regprocedure), 'when ''admin_message'' then', 'when ''sched_added'' then ''New shows added'' when ''admin_message'' then');
  if position('sched_added' in f) = 0 then raise exception 'push title edit did not apply'; end if;
  execute f;
end $mig$;

-- A log of runs, so the Admin screen can say when the check last ran and what it found.
create table if not exists public.schedule_runs (
  id bigserial primary key,
  started_at timestamptz not null default now(),
  started_by uuid references auth.users(id) on delete set null,
  finished_at timestamptz,
  report jsonb
);
alter table public.schedule_runs enable row level security;

drop function if exists public._kick_schedule_check();
create or replace function public._kick_schedule_check(p_by uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.schedule_runs (started_by) values (p_by);
  perform net.http_post(
    url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/schedule-check',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public._kick_schedule_check(uuid) from public, anon, authenticated;

-- Called by the schedule-check job when it finishes.
create or replace function public._sched_finish(p_report jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare rid bigint;
begin
  select id into rid from public.schedule_runs where finished_at is null and started_at > now() - interval '1 hour' order by started_at desc limit 1;
  if rid is null then insert into public.schedule_runs (finished_at, report) values (now(), p_report);
  else update public.schedule_runs set finished_at = now(), report = p_report where id = rid; end if;
end $$;
revoke all on function public._sched_finish(jsonb) from public, anon, authenticated;
grant execute on function public._sched_finish(jsonb) to service_role;

create or replace function public.admin_run_schedule_check() returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if exists (select 1 from public.schedule_runs where finished_at is null and started_at > now() - interval '3 minutes') then return 'running'; end if;
  perform public._kick_schedule_check(auth.uid());
  return 'started';
end $$;
revoke all on function public.admin_run_schedule_check() from public, anon;
grant execute on function public.admin_run_schedule_check() to authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.admin_schedule_review()'::regprocedure);
  f := replace(f, $a$  return jsonb_build_object(
    'acts',$a$, $a$  return jsonb_build_object(
    'last', (select jsonb_build_object('started', r.started_at, 'finished', r.finished_at, 'report', r.report, 'manual', r.started_by is not null)
      from public.schedule_runs r order by r.started_at desc limit 1),
    'acts',$a$);
  if position('''last''' in f) = 0 then raise exception 'admin_schedule_review edit did not apply'; end if;
  execute f;
end $mig$;
