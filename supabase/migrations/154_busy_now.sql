-- 154: Busy now map layer: a rough busy level for each place from check-ins in the last 2 hours, never who or an exact count (dev note 3, 17 Dec 2026).
-- Applied as migration 'busy_now'. Saved afterwards from the database's migration history; the text below is exactly what ran.
-- Busy now map (dev note 3): how many people checked in at each place in the last 2 hours and haven't left.
-- Only a rough level is returned (1 = a few, 2 = busy, 3 = packed), never who or an exact count. Banned members' visits are already removed.
create or replace function public.busy_now() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_object_agg(venue_id, case when n >= 10 then 3 when n >= 4 then 2 else 1 end), '{}')
  from (select v.venue_id, count(distinct v.user_id) n
          from public.visits v join public.venues ve on ve.id = v.venue_id
         where v.started_at > now() - interval '2 hours' and (v.left_at is null or v.left_at > now())
           and (not ve.test_only or public.is_admin())
         group by v.venue_id) x
$$;
grant execute on function public.busy_now() to anon, authenticated;
select public.busy_now();
