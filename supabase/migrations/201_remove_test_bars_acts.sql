-- 201: remove the five TEST bars and five TEST acts (migrations 026 and 111) and everything tied to them.
-- Owner asked for this on 20 Dec 2026, so the beta shows only real places. Checked first: no real show uses a
-- test act, no real act has a test bar as home, and the only claims on them were the admin's own test claims.
-- Tables that point at venues/acts/events with ON DELETE CASCADE are cleared by the last two deletes; the rest
-- hold the ids as plain text, so they are cleared by hand here.
do $$
declare
  tv text[] := array['test-bar','test-bar-2','test-bar-3','test-bar-4','test-bar-5'];
  ta text[] := array['test-act','test-act-2','test-act-3','test-act-4','test-act-5'];
  t  text[] := tv || ta;
begin
  if exists (select 1 from public.events where act_ids && ta and not venue_id = any (tv)) then
    raise exception 'a real show uses a test act: stop and look';
  end if;
  delete from public.events where venue_id = any (tv) or act_ids && ta;   -- going, calendars, comments etc. cascade
  delete from public.booking_requests where venue_id = any (tv) or act_id = any (ta);
  delete from public.notifications where venue_id = any (tv) or act_id = any (ta);
  delete from public.claims where target_id = any (t);
  delete from public.follows where target_id = any (t);
  delete from public.profile_views where target_id = any (t);
  delete from public.profile_stats where target_id = any (t);
  delete from public.reports where context::text ~ '"test-(bar|act)(-[2-5])?"';
  delete from public.biz_achievements where target = any (t);
  delete from public.biz_points where target = any (t);
  delete from public.closures where target = any (t);
  delete from public.activity_log where target_id = any (t);
  delete from public.dup_checks where a_id = any (t) or b_id = any (t);
  delete from public.acts where id = any (ta);
  delete from public.venues where id = any (tv);                            -- the rest cascade
end $$;
