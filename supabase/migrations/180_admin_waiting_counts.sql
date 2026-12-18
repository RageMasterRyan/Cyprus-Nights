-- One cheap call that says how much is waiting in every Admin tab, so the tabs and the
-- Admin button can show a number without opening each section first. Each count uses the
-- same rule as the list the tab shows (see the admin_* list functions named beside it).
create or replace function public.admin_waiting_counts() returns jsonb
language plpgsql stable security definer set search_path to '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date; mo int := extract(month from now() at time zone 'Asia/Nicosia');
  yr int := extract(year from now() at time zone 'Asia/Nicosia');
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'pending', (select count(*) from public.venue_submissions where status = 'pending' and (later_until is null or later_until <= now())),   -- admin_pending_submissions
    'claims', (select count(*) from public.claims where status = 'pending'),                                                                -- admin_pending_claims
    'acts', (select count(*) from public.act_submissions where status = 'pending' and (later_until is null or later_until <= now())),       -- admin_pending_acts
    'disputes', (select count(*) from public.claim_disputes where status = 'pending'),                                                     -- admin_pending_disputes
    'reports', (select count(*) from public.reports where status = 'open' and (snooze_until is null or snooze_until <= now())),             -- admin_reports
    'flags', (select count(*) from (select user_id from public.visit_flags where resolved_at is null union select user_id from public.checkin_blocks) u), -- admin_flags
    'safety', (select count(*) from public.safety_flags where resolved_at is null),                                                        -- admin_safety
    'sched', (select count(*) from public.act_queue where status = 'pending')                                                              -- admin_schedule_review + extras
           + (select count(*) from public.schedule_gone g join public.events e on e.id = g.event_id where g.status = 'pending' and e.cancelled_at is null and e.event_date >= today)
           + (select count(distinct lower(btrim(coalesce(place, '')))) from public.listing_finds where status = 'waiting' and event_date >= today) -- one card per place
           + (select count(*) from public.events where cancel_check = 'pending'),
    'merge', (select count(*) from public.dup_checks where status = 'pending'),                                                            -- admin_dup_list
    'health', (select count(*) from public.admin_reminders where (month = mo or month = mo % 12 + 1) and coalesce(done_year, 0) < yr)       -- admin_listing_health
            + (select count(*) from public.site_status s join public.venues v on v.id = s.venue_id where not s.ok and not v.test_only),
    'errors', (select count(distinct msg) from public.client_errors where created_at > now() - interval '30 days'));                       -- admin_client_errors
end $$;
revoke all on function public.admin_waiting_counts() from public, anon;
grant execute on function public.admin_waiting_counts() to authenticated;
