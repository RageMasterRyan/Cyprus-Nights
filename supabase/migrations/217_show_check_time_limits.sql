-- 217 (22 Dec 2026): the daily show check can't be cut off half-way any more, and if it ever is, the app notices.
--
-- What happened: the free plan stops a function after 150 seconds. On 22 Dec info.cy was slow, the check was stopped
-- before the duplicate check, the admins' message and the report, and the health check (which only looked for runs
-- unfinished for 2 hours) said nothing 15 minutes later.
-- (A) schedule-check now gives every website a time limit and keeps time back for its last steps (budget.js).
--     Pages it had no time for are read first next time: listing_pages remembers when each was last read.
-- (B) _sched_rescue() runs every hour at :42. If a run never finished, it does the steps that mustn't be skipped
--     (shows listed twice earn points twice), tells the admins what was added and closes the run as "cut short".
-- (C) The health check reports a run that was cut short, and a website that couldn't be read 3 checks in a row.
-- (D) The website check (does each bar's site still load?) grew from 58 to 1,349 sites and saved only at the end, so it
--     would have been cut off too. It now saves as it goes, longest-unchecked first, and only sites that failed twice
--     in a row count in the Admin number, as the page already says.

create table if not exists public.listing_pages (url text primary key, read_at timestamptz not null default now());
alter table public.listing_pages enable row level security; -- no policies: only the functions below
revoke all on public.listing_pages from anon, authenticated;

create or replace function public._pages_order(p_urls text[]) returns text[]
language sql stable security definer set search_path to '' as $$
  select coalesce(array_agg(u.url order by p.read_at nulls first, u.n), '{}')
  from unnest(p_urls) with ordinality u(url, n) left join public.listing_pages p on p.url = u.url;
$$;
create or replace function public._pages_read(p_urls text[]) returns void
language sql security definer set search_path to '' as $$
  insert into public.listing_pages (url) select distinct u from unnest(p_urls) u where u is not null on conflict (url) do update set read_at = now();
  delete from public.listing_pages where read_at < now() - interval '60 days';
$$;
revoke all on function public._pages_order(text[]), public._pages_read(text[]) from public, anon, authenticated;
grant execute on function public._pages_order(text[]), public._pages_read(text[]) to service_role;

create or replace function public._sched_rescue() returns text
language plpgsql security definer set search_path to '' as $$
declare r record; d jsonb; n int;
begin
  select id, started_at into r from public.schedule_runs
    where finished_at is null and started_at < now() - interval '4 minutes' and started_at > now() - interval '1 day'
    order by started_at desc limit 1;
  if r.id is null then return 'nothing to do'; end if;
  begin d := public._dup_scan_shows(); exception when others then d := jsonb_build_object('error', left(sqlerrm, 300)); end;
  select count(*) into n from public.schedule_finds where status = 'added' and found_at >= r.started_at and found_at < r.started_at + interval '5 minutes';
  update public.schedule_runs set finished_at = now(), report = jsonb_build_object('new', n, 'cut_short', true, 'bars', '{}'::jsonb, 'duplicates', d) where id = r.id;
  perform public._sched_notify(n);
  return 'finished run ' || r.id;
end $$;
revoke all on function public._sched_rescue() from public, anon, authenticated;

create or replace function public._site_list() returns jsonb
language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('venue', v.id, 'url', v.website) order by s.checked_at nulls first, v.id), '[]'::jsonb)
  from public.venues v left join public.site_status s on s.venue_id = v.id
  where not v.test_only and not coalesce(v.hidden, false) and coalesce(v.website, '') ~* '^https?://';
$$;

do $$
declare d text; d2 text;
begin
  -- (C) health check
  d := pg_get_functiondef('public._health_check(boolean)'::regprocedure);
  d2 := replace(d, $o$  if exists (select 1 from public.schedule_runs where finished_at is null and started_at < now() - interval '2 hours' and started_at > now() - interval '3 days') then
    items := items || jsonb_build_object('key', 'sched_stuck', 'level', 'warning', 'tab', 'sched', 'title', 'A schedule check started but never finished',
      'detail', 'It may have timed out. If it happens again tomorrow, ask Claude to look at the schedule-check function logs.'); end if;$o$,
  $n$  if exists (select 1 from public.schedule_runs where started_at > now() - interval '26 hours'
      and ((finished_at is null and started_at < now() - interval '10 minutes') or report->>'cut_short' = 'true')) then
    items := items || jsonb_build_object('key', 'sched_stuck', 'level', 'warning', 'tab', 'sched', 'title', 'The last show check stopped before it finished',
      'detail', 'A website may have been too slow. The app did the important last steps itself, including the check for shows listed twice. If it happens again tomorrow, ask Claude to look at the schedule-check function logs.'); end if;
  select count(*), string_agg(k, ', ') into n, t from (
    select b.key k from (select report from public.schedule_runs where finished_at is not null and report->'bars' <> '{}'::jsonb order by started_at desc limit 3) x,
      jsonb_each(x.report->'bars') b where b.value ? 'error' group by b.key having count(*) = 3) y;
  if n > 0 then items := items || jsonb_build_object('key', 'sched_sources', 'level', 'warning', 'tab', 'sched',
    'title', n || ' website' || case when n = 1 then '' else 's' end || ' couldn’t be read 3 checks in a row', 'detail', left(t, 300) || '. The site may have changed. Ask Claude to look at how it’s read.'); end if;$n$);
  if d2 = d then raise exception '_health_check changed shape'; end if;
  execute d2;
  -- the message to admins: it runs every day now, and reads more than bar websites
  d := pg_get_functiondef('public._sched_notify(integer)'::regprocedure);
  d2 := replace(replace(d, '📅 Weekly schedule check: ', '📅 Daily show check: '), $o$|| ' new event' || case when p_new = 1 then '' else 's' end || ' added from bar websites.'$o$,
    $n$|| ' new show' || case when p_new = 1 then '' else 's' end || ' added from bar websites and public listings.'$n$);
  if d2 = d or position('public listings' in d2) = 0 then raise exception '_sched_notify changed shape'; end if;
  execute d2;
  -- (D) only websites that failed twice in a row count in the Admin number
  d := pg_get_functiondef('public.admin_waiting_counts()'::regprocedure);
  d2 := replace(d, 'from public.site_status s join public.venues v on v.id = s.venue_id where not s.ok and not v.test_only',
                   'from public.site_status s join public.venues v on v.id = s.venue_id where not s.ok and s.fails >= 2 and not v.test_only and not coalesce(v.hidden, false)');
  if d2 = d then raise exception 'admin_waiting_counts changed shape'; end if;
  execute d2;
end $$;

select cron.schedule('schedule-check-finish', '42 * * * *', 'select public._sched_rescue()');

-- Shows Cyprus.bz gave us before the fix were saved 2 hours early (it writes UTC). Past ones only: today's four were corrected by hand.
update public.events set time_text = to_char((event_date::text || ' ' || time_text)::timestamp + interval '2 hours', 'HH24:MI')
  where source = 'the Cyprus.bz events listing' and event_date < '2026-12-22' and time_text ~ '^\d\d:\d\d$' and time_text < '22:00';
