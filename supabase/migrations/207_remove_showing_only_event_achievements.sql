-- 207: take back the two monthly event achievements (vm_host8 "host 8 events", vm_other8) and their points (10 + 25)
-- that Neos sports bar (v221), Pit Stop Pub and TAPS unlocked on 21 Dec 2026 purely from sports showings, before 206.
delete from public.biz_points where kind = 'venue' and reason = 'achievement' and ref in ('vm_host8','vm_other8') and target in ('v221','pitstop','taps');
delete from public.biz_achievements where kind = 'venue' and code in ('vm_host8','vm_other8') and target in ('v221','pitstop','taps');
