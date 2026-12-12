-- 059: Check-ins and "Still here?" confirmations are kept, not deleted after 6 hours / 7 days.
-- Every function already checks a visit's age (6 hours to confirm, 7 days to review), so keeping rows changes nothing else.
-- Location is still never stored: a visit row only has who, which bar and when.
create or replace function public._clean_visits() returns void
 language sql security definer set search_path to '' as $$ select null::void $$;
select cron.unschedule('clean-visits');

-- Backfill: the owner's review of The Meeting Bar (9 Dec 2026, 14:46 Cyprus time, 33 minutes) was written before
-- check-ins were kept. Its check-in and confirmation are recreated from the review, so the stamp, points and
-- achievements that visit should have earned are given through the normal triggers.
do $$
declare rv record; vid uuid;
begin
  select ra.review_id, ra.user_id, r.venue_id, r.visit_date, r.visit_minute, r.visit_minutes into rv
    from public.review_authors ra join public.reviews r on r.id = ra.review_id
   where r.id = 'f99df5ed-9c47-449d-9974-993ae639d5b7' and ra.visit_id is null;
  if not found then return; end if;
  insert into public.visits (user_id, venue_id, started_at)
  values (rv.user_id, rv.venue_id, (rv.visit_date + make_interval(mins => rv.visit_minute)) at time zone 'Asia/Nicosia')
  returning id into vid;
  update public.visits set confirmed_at = started_at + make_interval(mins => greatest(30, rv.visit_minutes)),
                           expires_at = started_at + make_interval(mins => greatest(30, rv.visit_minutes)) + interval '7 days'
   where id = vid;
  update public.review_authors set visit_id = vid where review_id = rv.review_id;
end $$;
