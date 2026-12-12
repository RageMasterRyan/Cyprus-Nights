-- 139: birthday and anniversary gifts arrive at midnight Cyprus time.
-- Runs at 21:00 and 22:00 UTC so one of them is 00:00 in Cyprus in both
-- summer (UTC+3) and winter (UTC+2). _send_gifts() uses the Cyprus date and
-- sends at most one gift per person per year, so the other run does nothing.
select cron.unschedule('daily-gifts');
select cron.schedule('daily-gifts', '0 21,22 * * *', $c$select public._send_gifts()$c$);
