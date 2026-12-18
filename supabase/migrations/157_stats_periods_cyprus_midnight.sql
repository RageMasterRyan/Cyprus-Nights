-- 157: Owner stats periods start at midnight Cyprus time (dev note 26 follow-up, 17 Dec 2026).
-- Applied as migration 'stats_periods_cyprus_midnight'.
-- "The last 7 days" means today and the 6 days before, in Cyprus. Most numbers already counted by Cyprus day (night,
-- day, event_date, deal codes), but follows, favourites, "going" and calendar adds compared a timestamp with the bare
-- period-start date, which Postgres reads as midnight UTC (2am in Cyprus in winter, 3am in summer). So a follow at 1am
-- on the first day of the period showed on the day-by-day chart but not in the total above it.
-- This patches every such comparison in owner_stats AND owner_detail in one go, because a tile (owner_stats) and the big
-- number on its page (owner_detail) must always match: never change one without the other.
--   x.created_at >= v_s0   becomes   x.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')
-- Same pattern as 081 and 084 (owner_stats has no single file with its whole text: read the live function first).
-- Safe to run again: text that is already patched no longer matches. 156_owner_detail.sql holds the patched text too.
do $do$
declare f text; g text;
begin
  f := pg_get_functiondef('public.owner_stats(text,text,integer)'::regprocedure);
  g := regexp_replace(f, '((?:[a-z]+\.)?created_at) (>=|<) (s0|p0)\M', '\1 \2 (\3::timestamp at time zone ''Asia/Nicosia'')', 'g');
  if g <> f then execute g; end if;
  if pg_get_functiondef('public.owner_stats(text,text,integer)'::regprocedure) ~ 'created_at (>=|<) (s0|p0)\M' then
    raise exception 'owner_stats edit did not apply'; end if;

  f := pg_get_functiondef('public.owner_detail(text,text,text,integer)'::regprocedure);
  g := regexp_replace(f, '((?:[a-z]+\.)?created_at) (>=|<) (v_s0|v_p0)\M', '\1 \2 (\3::timestamp at time zone ''Asia/Nicosia'')', 'g');
  if g <> f then execute g; end if;
  if pg_get_functiondef('public.owner_detail(text,text,text,integer)'::regprocedure) ~ 'created_at (>=|<) (v_s0|v_p0)\M' then
    raise exception 'owner_detail edit did not apply'; end if;
end $do$;
