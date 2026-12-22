-- 215 (22 Dec 2026): (A) App health watch for admins, (B) members can delete their own account.
--
-- (A) _health_check() looks at everything that can break quietly and keeps the answer in health_checks:
--   new app errors (client_errors), scheduled jobs that failed or stopped running (cron), the daily schedule check,
--   website calendar feeds with errors, Muse uploads, tracked nights that never ended (night-finish broken),
--   and free-plan space (database 500 MB, storage 1 GB). Runs daily at 05:52 UTC (after schedule-check at 05:37)
--   and on demand from Admin → 🩺 App health ("Check now"). Admins get one notification (kind 'health') only when
--   something NEW is wrong, so a problem they already know about doesn't nag every day. "Hide for 7 days" per item
--   (health_snooze) for things they've decided to live with. admin_waiting_counts gains 'apphealth'.
--   Thresholds are deliberately loose: every-minute jobs get the odd "job startup timeout" on the free plan, which is
--   normal, so they only count when more than 10% of a day's runs fail.
-- (B) delete_my_account(p_confirm) deletes the signed-in person's account (auth.users → everything that cascades),
--   after first doing what "Start again from zero" does (_fresh_start: takes back points they gave bars and acts) and
--   clearing the references that would otherwise block the delete: bars/acts/taxis they run become unclaimed (the
--   listing stays), shows/deals/replies they posted stay without a name. Admins can't delete themselves this way
--   (so the app is never left without one). Photos and videos are removed first by the app through the storage API
--   (my_account_files lists them), because Supabase refuses direct deletes from storage.objects.

-- ===== (A) Health watch =====
create table if not exists public.health_checks (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  items jsonb not null default '[]',   -- [{key, level:'problem'|'warning', title, detail, tab}]
  by_cron boolean not null default true
);
alter table public.health_checks enable row level security; -- no policies: only the functions below
create table if not exists public.health_snooze (key text primary key, until timestamptz not null, by_user uuid);
alter table public.health_snooze enable row level security;

create or replace function public._health_check(p_cron boolean default true) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare items jsonb := '[]'; r record; n int; t text; db bigint; st bigint; prev jsonb; fresh text[]; a record;
begin
  -- 1. App errors seen for the first time in the last day
  select count(*), string_agg(left(m, 90), ' · ') into n, t from (
    select msg m from public.client_errors group by msg having min(created_at) > now() - interval '24 hours' order by max(created_at) desc limit 3) x;
  if n > 0 then items := items || jsonb_build_object('key', 'errors_new', 'level', 'problem', 'tab', 'errors',
    'title', n || ' new kind' || case when n = 1 then '' else 's' end || ' of app error in the last day',
    'detail', 'Something broke on people’s phones or browsers that hadn’t broken before: ' || t); end if;
  select count(*) into n from public.client_errors where created_at > now() - interval '24 hours';
  if n > 50 then items := items || jsonb_build_object('key', 'errors_many', 'level', 'warning', 'tab', 'errors',
    'title', n || ' app errors in the last day', 'detail', 'More than usual. Open App errors to see which ones repeat.'); end if;

  -- 2. Scheduled jobs: the last run of a daily/weekly/monthly job failed, or >10% of a frequent job's runs failed
  for r in select j.jobname, j.schedule,
      (select d.status from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) last_status,
      (select left(d.return_message, 140) from cron.job_run_details d where d.jobid = j.jobid order by d.start_time desc limit 1) last_msg,
      (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid) last_run,
      (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '24 hours') runs,
      (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '24 hours' and d.status = 'failed') fails
    from cron.job j where j.active loop
    if split_part(r.schedule, ' ', 1) like '*%' or split_part(r.schedule, ' ', 2) like '*%' then  -- runs every minute(s) or hourly
      if r.runs >= 10 and r.fails * 10 > r.runs then items := items || jsonb_build_object('key', 'job_' || r.jobname, 'level', 'problem', 'tab', null,
        'title', 'The “' || r.jobname || '” job is failing', 'detail', r.fails || ' of its ' || r.runs || ' runs in the last day failed. Last message: ' || coalesce(r.last_msg, '')); end if;
    elsif r.last_status = 'failed' then items := items || jsonb_build_object('key', 'job_' || r.jobname, 'level', 'problem', 'tab', null,
        'title', 'The “' || r.jobname || '” job failed last time it ran', 'detail', 'It ran ' || to_char(r.last_run at time zone 'Asia/Nicosia', 'DD Mon HH24:MI') || '. Message: ' || coalesce(r.last_msg, ''));
    end if;
    -- missed: a job that should run at least weekly (day-of-month and month are *) with no run for 8 days
    if split_part(r.schedule, ' ', 3) = '*' and split_part(r.schedule, ' ', 4) = '*' and (r.last_run is null or r.last_run < now() - interval '8 days')
       and exists (select 1 from cron.job_run_details d where d.start_time < now() - interval '8 days') then  -- (history long enough to tell)
      items := items || jsonb_build_object('key', 'jobmiss_' || r.jobname, 'level', 'problem', 'tab', null,
        'title', 'The “' || r.jobname || '” job has stopped running', 'detail', 'It should run at least once a week, but hasn’t run for 8 days.');
    end if;
  end loop;

  -- 3. The daily schedule check (bar websites and listing sites)
  if (select max(started_at) from public.schedule_runs) < now() - interval '2 days' then items := items || jsonb_build_object('key', 'sched_stale', 'level', 'problem', 'tab', 'sched',
    'title', 'The schedule check hasn’t run for 2 days', 'detail', 'Last run ' || to_char((select max(started_at) from public.schedule_runs) at time zone 'Asia/Nicosia', 'DD Mon HH24:MI') || '. New shows from bar websites and listing sites aren’t coming in.'); end if;
  if exists (select 1 from public.schedule_runs where finished_at is null and started_at < now() - interval '2 hours' and started_at > now() - interval '3 days') then
    items := items || jsonb_build_object('key', 'sched_stuck', 'level', 'warning', 'tab', 'sched', 'title', 'A schedule check started but never finished',
      'detail', 'It may have timed out. If it happens again tomorrow, ask Claude to look at the schedule-check function logs.'); end if;
  select count(*), string_agg(coalesce(v.name, f.venue_id, f.url), ', ') into n, t from public.sched_feeds f left join public.venues v on v.id = f.venue_id where f.enabled and f.last_error is not null;
  if n > 0 then items := items || jsonb_build_object('key', 'feeds_err', 'level', 'warning', 'tab', 'feeds',
    'title', n || ' calendar feed' || case when n = 1 then '' else 's' end || ' can’t be read', 'detail', 'The last check failed for: ' || left(t, 300) || '. The bar may have changed its calendar link.'); end if;

  -- 4. Muse uploads
  select count(*) into n from public.muse_runs where status ~* 'fail|error' and received_at > now() - interval '7 days';
  if n > 0 then items := items || jsonb_build_object('key', 'muse_failed', 'level', 'problem', 'tab', 'muse', 'title', n || ' Muse upload' || case when n = 1 then '' else 's' end || ' failed this week', 'detail', 'Open the Muse tab to see what went wrong.'); end if;
  if exists (select 1 from public.muse_runs) and (select max(received_at) from public.muse_runs) < now() - interval '3 days' then
    items := items || jsonb_build_object('key', 'muse_quiet', 'level', 'warning', 'tab', 'muse', 'title', 'No Muse upload for 3 days',
      'detail', 'Muse’s daily check should upload every day. Last one ' || to_char((select max(received_at) from public.muse_runs) at time zone 'Asia/Nicosia', 'DD Mon HH24:MI') || '. Check Muse’s scheduled task is still on.'); end if;

  -- 5. Tracked nights that should have ended (the night-finish job ends them every 5 minutes)
  select count(*) into n from public.night_tracks where ended_at is null and (stop_at < now() - interval '30 minutes' or coalesce(last_at, started_at) < now() - interval '4 hours');
  if n > 0 then items := items || jsonb_build_object('key', 'nights_stuck', 'level', 'problem', 'tab', null, 'title', n || ' tracked night' || case when n = 1 then '' else 's' end || ' didn’t stop',
    'detail', 'They’re past their stop time but still open, so people may still look like they’re being tracked. The “night-finish” job may be broken.'); end if;

  -- 6. Free-plan space: database 500 MB, file storage 1 GB
  db := pg_database_size(current_database());
  select coalesce(sum((metadata->>'size')::bigint), 0) into st from storage.objects;
  if db > 350e6 then items := items || jsonb_build_object('key', 'space_db', 'level', case when db > 450e6 then 'problem' else 'warning' end, 'tab', null,
    'title', 'The database is ' || round(db / 1e6) || ' MB of the free 500 MB', 'detail', 'Time to move to Supabase Pro ($25 a month, 8 GB), or ask Claude what can be tidied.'); end if;
  if st > 700e6 then items := items || jsonb_build_object('key', 'space_files', 'level', case when st > 900e6 then 'problem' else 'warning' end, 'tab', null,
    'title', 'Pictures and videos use ' || round(st / 1e6) || ' MB of the free 1 GB', 'detail', 'Time to move to Supabase Pro (100 GB of files), or ask Claude to shrink old pictures.'); end if;

  -- keep it, and tell admins only about items that weren't in the last report and aren't hidden
  select h.items into prev from public.health_checks h order by h.at desc limit 1;
  insert into public.health_checks (items, by_cron) values (items, p_cron);
  delete from public.health_checks where at < now() - interval '90 days';
  delete from public.health_snooze where until < now();
  select array_agg(x->>'title') into fresh from jsonb_array_elements(items) x
    where not exists (select 1 from jsonb_array_elements(coalesce(prev, '[]')) y where y->>'key' = x->>'key')
      and not exists (select 1 from public.health_snooze z where z.key = x->>'key');
  if p_cron and fresh is not null then
    for a in select user_id from public.admins loop
      insert into public.notifications (user_id, kind, body) values (a.user_id, 'health',
        left('🩺 App health: ' || array_to_string(fresh, '; ') || '. Open Admin → App health.', 400));
    end loop;
  end if;
  return items;
end $$;
revoke all on function public._health_check(boolean) from public, anon, authenticated;

-- Admin: the latest report (or a fresh one), with hidden items marked
create or replace function public.admin_health(p_run boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h record;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_run then perform public._health_check(false); end if;
  select * into h from public.health_checks order by at desc limit 1;
  return jsonb_build_object('at', h.at, 'items', coalesce((select jsonb_agg(x || jsonb_build_object('hidden_until', z.until))
      from jsonb_array_elements(coalesce(h.items, '[]')) x left join public.health_snooze z on z.key = x->>'key' and z.until > now()), '[]'),
    'db_mb', round(pg_database_size(current_database()) / 1e6),
    'files_mb', round((select coalesce(sum((metadata->>'size')::bigint), 0) from storage.objects) / 1e6),
    'users', (select count(*) from auth.users));
end $$;
revoke all on function public.admin_health(boolean) from public, anon;
grant execute on function public.admin_health(boolean) to authenticated;

create or replace function public.admin_health_hide(p_key text, p_days int default 7) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if coalesce(p_days, 0) <= 0 then delete from public.health_snooze where key = p_key; return; end if;
  insert into public.health_snooze (key, until, by_user) values (p_key, now() + make_interval(days => least(p_days, 90)), auth.uid())
    on conflict (key) do update set until = excluded.until, by_user = excluded.by_user;
  perform public._admin_log('admin_health_hide', jsonb_build_object('key', p_key, 'days', p_days), 'Hid an app health warning');
end $$;
revoke all on function public.admin_health_hide(text, int) from public, anon;
grant execute on function public.admin_health_hide(text, int) to authenticated;

-- The Admin tab number: items in the latest report that aren't hidden
do $$
declare d text := pg_get_functiondef('public.admin_waiting_counts()'::regprocedure);
begin
  if position('apphealth' in d) = 0 then
    d := replace(d, '    ''errors'', (', '    ''apphealth'', (select count(*) from jsonb_array_elements(coalesce((select h.items from public.health_checks h order by h.at desc limit 1), ''[]'')) x
                    where not exists (select 1 from public.health_snooze z where z.key = x->>''key'' and z.until > now())),
    ''errors'', (');
    if position('apphealth' in d) = 0 then raise exception 'admin_waiting_counts changed shape'; end if;
    execute d;
  end if;
end $$;

select cron.unschedule('health-check') where exists (select 1 from cron.job where jobname = 'health-check');
select cron.schedule('health-check', '52 5 * * *', 'select public._health_check(true)');

-- ===== (B) Delete my account =====
-- The person's own files, for the app to remove through the storage API first
create or replace function public.my_account_files() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pics', coalesce((select jsonb_agg(name) from storage.objects where bucket_id = 'pics' and name like 'review/' || auth.uid()::text || '/%'), '[]'),
    'videos', coalesce((select jsonb_agg(name) from storage.objects where bucket_id = 'review-video' and name like auth.uid()::text || '/%'), '[]'))
  where auth.uid() is not null
$$;
revoke all on function public.my_account_files() from public, anon;
grant execute on function public.my_account_files() to authenticated;

create or replace function public.delete_my_account(p_confirm text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); nm text; biz int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if exists (select 1 from public.admins where user_id = uid) then raise exception 'is_admin'; end if;
  select username into nm from public.profiles where id = uid;
  if upper(trim(coalesce(p_confirm, ''))) <> 'DELETE' then raise exception 'confirm_required'; end if;
  perform public._fresh_start(uid);  -- takes back points they gave bars and acts, removes shop items, plans, etc.
  select (select count(*) from public.venues where claimed_by = uid) + (select count(*) from public.acts where claimed_by = uid)
       + (select count(*) from public.taxis where claimed_by = uid) into biz;
  -- references that would block the delete: keep the listing / record, drop the name
  update public.venues set claimed_by = null where claimed_by = uid;
  update public.acts set claimed_by = null where claimed_by = uid;
  update public.taxis set claimed_by = null where claimed_by = uid;
  update public.events set posted_by = null where posted_by = uid;
  update public.events set cancelled_by = null where cancelled_by = uid;
  update public.deals set created_by = null where created_by = uid;
  update public.review_replies set replied_by = null where replied_by = uid;
  update public.regular_perks set created_by = null where created_by = uid;
  update public.closures set created_by = null where created_by = uid;
  update public.reports set user_id = null where user_id = uid;
  update public.client_errors set user_id = null where user_id = uid;
  update public.owner_codes set used_by = null where used_by = uid;
  update public.beta_codes set created_by = null where created_by = uid;
  delete from public.fb_imports where connected_by = uid;
  -- rows that name them without a foreign key
  delete from public.activity_log where user_id = uid;
  delete from public.visit_signals where user_id = uid;
  delete from public.deal_redemptions where user_id = uid;
  delete from public.points_held where user_id = uid;
  delete from public.biz_points_held where src_user = uid;
  delete from public.sport_notified where user_id = uid;
  delete from public.ban_vault where user_id = uid;
  delete from auth.users where id = uid;  -- profiles, reviews, visits, nights, follows, notifications… go with it (on delete cascade)
  return jsonb_build_object('ok', true, 'businesses_released', biz);
end $$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;
