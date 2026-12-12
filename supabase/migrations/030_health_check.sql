-- 030: Fixes from the Supabase security and performance check (9 Dec 2026).
-- 1. Internal helper functions that only other database functions use: nobody needs to call them directly.
revoke execute on function public._test_act(text) from public, anon, authenticated;
revoke execute on function public._test_venue(text) from public, anon, authenticated;
revoke execute on function public._viewer_is_admin() from public, anon, authenticated;
revoke execute on function public._may_manage_show(uuid) from public, anon, authenticated;

-- 2. Two "who may add a show" rules on events merged into one (same meaning, checked once instead of twice).
drop policy if exists "events act owner insert at unclaimed venue" on public.events;
drop policy if exists "events venue owner insert" on public.events;
create policy "events owner insert" on public.events for insert to authenticated with check (
  posted_by = (select auth.uid()) and (
    -- a bar owner adding a show at their bar (an act that runs its own profile must confirm instead)
    (public.owns_venue(venue_id) and not exists (select 1 from public.acts a where a.id = any(events.act_ids) and a.claimed_by is not null and a.claimed_by <> (select auth.uid())))
    or
    -- an act adding its own show at a bar nobody has claimed yet
    (exists (select 1 from public.venues v where v.id = events.venue_id and v.claimed_by is null)
     and exists (select 1 from public.acts a where a.id = any(events.act_ids) and a.claimed_by = (select auth.uid())))
  ));

-- 3. Indexes for links between tables that had none (keeps lookups and account deletions fast as data grows).
create index if not exists act_submissions_act_id_idx on public.act_submissions (act_id);
create index if not exists act_submissions_home_venue_idx on public.act_submissions (home_venue);
create index if not exists acts_claimed_by_idx on public.acts (claimed_by);
create index if not exists acts_home_venue_idx on public.acts (home_venue);
create index if not exists booking_requests_act_id_idx on public.booking_requests (act_id);
create index if not exists booking_requests_requested_by_idx on public.booking_requests (requested_by);
create index if not exists booking_requests_venue_id_idx on public.booking_requests (venue_id);
create index if not exists deals_created_by_idx on public.deals (created_by);
create index if not exists events_posted_by_idx on public.events (posted_by);
create index if not exists notifications_act_id_idx on public.notifications (act_id);
create index if not exists notifications_deal_id_idx on public.notifications (deal_id);
create index if not exists notifications_plan_id_idx on public.notifications (plan_id);
create index if not exists notifications_venue_id_idx on public.notifications (venue_id);
create index if not exists push_queue_user_id_idx on public.push_queue (user_id);
create index if not exists reports_resolved_by_idx on public.reports (resolved_by);
create index if not exists reports_user_id_idx on public.reports (user_id);
create index if not exists review_authors_visit_id_idx on public.review_authors (visit_id);
create index if not exists reviews_venue_id_idx on public.reviews (venue_id);
create index if not exists show_comments_event_id_idx on public.show_comments (event_id);
create index if not exists show_comments_user_id_idx on public.show_comments (user_id);
create index if not exists taxi_recs_recommended_by_idx on public.taxi_recs (recommended_by);
create index if not exists taxis_claimed_by_idx on public.taxis (claimed_by);
create index if not exists venue_submissions_venue_id_idx on public.venue_submissions (venue_id);
create index if not exists venues_claimed_by_idx on public.venues (claimed_by);
create index if not exists visit_reminders_user_id_idx on public.visit_reminders (user_id);
create index if not exists visits_venue_id_idx on public.visits (venue_id);
