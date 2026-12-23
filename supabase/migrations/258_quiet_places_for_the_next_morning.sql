-- 258: the list of quiet places is made for Muse's next morning
--
-- Muse's daily check starts at 05:30 Cyprus time and reads the lists that GitHub wrote before then (tools/muse_export.py). GitHub starts
-- timed jobs hours late (5 to 6 in December 2026: the 03:41 export ran at about 09:50), so it now has two starting times, in the
-- afternoon and in the evening. The list used to be the one of the day it was written, so a list written at 23:00 was for the day that
-- was ending: some places would be sent twice and others skipped. From noon on it's now the next day's list, however late the job runs.
-- Nothing else in the function changed (252).

CREATE OR REPLACE FUNCTION public.muse_quiet_places()
 RETURNS TABLE(venue_id text, name text, district text, usually text[], last_show date, last_title text, look_at text[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with v as (
    select v.id, v.name, v.district, array(select t from unnest(v.tags) t where t in ('live_music', 'dj', 'karaoke', 'quiz', 'dancing') order by 1) us,
           array(select x from (select v.website x where v.website is not null union select jsonb_array_elements_text(case when jsonb_typeof(v.links) = 'array' then v.links else '[]' end)) l
                  where x ~ '^https?://' and x !~* 'tripadvisor|foursquare|google\.' order by 1) lk
      from public.venues v
     where not coalesce(v.hidden, false) and not coalesce(v.test_only, false) and v.claimed_by is null and v.kind <> 'event_venue'
       and v.tags && array['live_music', 'dj', 'karaoke', 'quiz', 'dancing']
       -- the script reads these every morning: the bar's own website, or its calendar
       and v.id <> all (public._own_site_bars()) and not exists (select 1 from public.sched_feeds s where s.venue_id = v.id and s.enabled)
       and not exists (select 1 from public.closures c where c.kind = 'venue' and c.target = v.id and public.cy_today() + 7 between c.from_date and c.to_date)
       and not exists (select 1 from public.events e where e.venue_id = v.id and e.fixture_id is null and e.cancelled_at is null
                        and e.event_date between public.cy_today() and public.cy_today() + 13)),
  p as (select v.*, l.event_date, l.title from v left join lateral (select e.event_date, e.title from public.events e where e.venue_id = v.id and e.fixture_id is null
          and e.cancelled_at is null and e.event_date between public.cy_today() - 60 and public.cy_today() - 1 order by e.event_date desc limit 1) l on true)
  -- everyone's turn comes every 12 days; every 4 days where the app has known a show in the last two months.
  -- From noon on it's the turn of the next day's places, because Muse reads the list early the next morning.
  select p.id, p.name, p.district, p.us, p.event_date, p.title, p.lk from p
   where cardinality(p.lk) > 0
     and (('x' || substr(md5(p.id), 1, 6))::bit(24)::int + (((now() at time zone 'Asia/Nicosia') + interval '12 hours')::date - date '2026-01-01')) % (case when p.event_date is null then 12 else 4 end) = 0
   order by p.event_date desc nulls last, p.name
$function$;
