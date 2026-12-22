-- 229 (22 Dec 2026): Muse's import now comes in through the muse-import function instead of a direct database login, and calls made
-- that way are stopped after 8 seconds. The slowest file so far took 1.5 seconds; give a big one room.
alter function public._muse_run(jsonb) set statement_timeout = '60s';
