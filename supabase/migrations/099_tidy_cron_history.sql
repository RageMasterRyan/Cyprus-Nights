-- 099: Keep only a week of the timers' own run log (cron.job_run_details grows ~3,000 rows a day from every-minute jobs).
select cron.schedule('tidy-cron-history', '41 4 * * *', $c$delete from cron.job_run_details where end_time < now() - interval '7 days'$c$);
