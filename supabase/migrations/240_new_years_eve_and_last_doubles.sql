-- 240: New Year's Eve on the right night, and the last doubles.
--
-- 1. New Year's Eve parties from 00:30 on 1 January belong to the night of 31 December: the app counts a start before 6am as
--    part of the night before, so five of them showed up a day late. The readers do this by themselves now (nightOf).
-- 2. SLLIP club is S//IP (the listing's own pin is 60 m from it, and one party was listed under both names); Club Teez was
--    listed twice. G-Bar has closed for good, and its nine shows are Mason Bar's.
-- 3. Titles that repeat their own date (migration 239 does this for new ones).
-- Moves use UPDATE, because inserting a show tells followers. Nobody had tapped Going on any of these.

-- One show by place, night and the start of its title. Stops everything if the live data isn't what's described here.
create function pg_temp.ev(v text, d date, t text) returns uuid language plpgsql as $f$
declare r uuid; n int;
begin
  select (array_agg(e.id))[1], count(*) into r, n from public.events e where e.venue_id = v and e.event_date = d and starts_with(e.title, t);
  if n <> 1 then raise exception 'show % % "%" found % times', v, d, t, n; end if;
  return r;
end $f$;
-- Changes what's given and nothing else. The source stays, marked so that Muse's next file can't change the show back.
create function pg_temp.fix(v text, d date, t text, c jsonb) returns void language plpgsql as $f$
declare k uuid := pg_temp.ev(v, d, t);
begin
  update public.events e set title = coalesce(c->>'title', e.title), event_date = coalesce((c->>'date')::date, e.event_date),
      time_text = coalesce(c->>'time', e.time_text), descr = coalesce(c->>'descr', e.descr), source_url = coalesce(c->>'url', e.source_url),
      source = case when e.source !~ '^a public listing' or e.source like '%corrected by the Cyprus Nights team%' then e.source
                    when e.source ~ '\)\s*$' then regexp_replace(e.source, '\)\s*$', '; corrected by the Cyprus Nights team 23 Dec 2026)')
                    else e.source || ' (corrected by the Cyprus Nights team 23 Dec 2026)' end
    where e.id = k;
end $f$;

do $$
declare r record; n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);
  perform public._admin_log('listing_tidy', '{}'::jsonb, 'Tidied shows: New Year''s Eve on the right night, the last doubles, dates in titles');

  ---------------------------------------------------------------- Places listed twice
  perform public.admin_merge('venue', 's-ip', 'sllip-club');
  perform public.admin_merge('venue', 'v747', 'club-teez');  -- joins its two "DJ 359" entries too
  update public.venues set name = 'Club Teez' where id = 'v747';

  ---------------------------------------------------------------- After midnight is still the night before
  perform pg_temp.fix('rock-city', '2027-01-01', 'New Year''s Eve at Rock City', '{"date":"2026-12-31","title":"New Year''s Eve at Rock City"}');
  perform pg_temp.fix('v502', '2027-01-01', 'Zero Hour', '{"date":"2026-12-31"}');
  perform pg_temp.fix('v329', '2027-01-01', 'BORDELLO BAR - New Years Eve', '{"date":"2026-12-31"}');
  perform pg_temp.fix('zebra-beer-garden', '2027-01-01', 'New Year Eve at ZEBRA', '{"date":"2026-12-31","title":"New Year''s Eve at Zebra: DJ night"}');
  perform pg_temp.fix('s-ip', '2027-01-01', 'New Year''s Eve at S//IP Club',
    '{"date":"2026-12-31","descr":"With K.atou, Outermost and Argy K. €25 at the door, or €15 for the first 100 tickets (in before 1:30)."}');
  perform pg_temp.fix('residence-venue', '2026-12-31', 'NYE 2027 at Residence', '{"time":"00:01"}');
  update public.schedule_finds set event_date = '2026-12-31' where venue_id = 'v329' and event_date = '2027-01-01' and title like 'BORDELLO BAR - New Years Eve%';
  update public.listing_finds set event_date = '2026-12-31'
    where event_date = '2027-01-01' and ref like '%2027-01-01' and time_text > '00:00' and time_text < '06:00' and time_text ~ '^0\d:';

  ---------------------------------------------------------------- The same show twice: keep, drop
  -- G-Bar's (closed for good) are Mason Bar's, word for word.
  n := 0;
  for r in select a.id keep, b.id drop_ from public.events b join public.events a on a.venue_id = 'mason-bar' and a.event_date = b.event_date and a.title = b.title
           where b.venue_id = 'v352' and b.event_date >= '2026-12-18' loop
    perform public._merge_events(r.keep, r.drop_); n := n + 1;
  end loop;
  if n <> 9 then raise exception 'G-Bar: % shows instead of 9', n; end if;
  for r in select * from (values
    ('mason-bar', date '2026-12-23', '2Sides x Mason', '2Sides Limassol'),
    ('v502', date '2026-12-31', 'Zero Hour', 'New Year''s Eve at Pavilion'),              -- the promoter's own post, without a time
    ('v329', date '2026-12-31', 'BORDELLO BAR - New Years Eve', 'New Years Eve Party at Bordello'), -- the bar's own website wins
    ('v329', date '2027-01-10', 'MR GREEK - DJ Vasilis', 'Mr Greek: Greek music night'),  -- the Sunday night, with its DJ
    ('s-ip', date '2026-12-24', 'XMASS EVE with VSSLS', 'XMAS Eve Special'),              -- "doors open at 23:00", the club says
    ('sacred-garden', date '2026-12-24', 'Woofer Weekend', 'Dayborn'),
    ('clubhouse-minthis-resort', date '2026-12-26', 'Boxing Day Brunch', 'Brunch at the Clubhouse')) x(place, on_day, keep, drop_) loop
    perform public._merge_events(pg_temp.ev(r.place, r.on_day, r.keep), pg_temp.ev(r.place, r.on_day, r.drop_));
  end loop;

  ---------------------------------------------------------------- Right details and plain titles
  perform pg_temp.fix('mason-bar', '2026-12-23', '2Sides x Mason', '{"time":"21:00–03:00",
    "url":"https://eventor.com.cy/events/limassol/2sides-limassol-raif-alfandi-x-razz-at-mason-14364",
    "descr":"Christmas edition with DJs Raif, Alfandi and Razz: Afro House, melodic and Afro-Latin sounds."}');
  perform pg_temp.fix('music-hall-limassol', '2027-01-03', 'Linkin Park Tribute Show', '{"title":"Linkin Park tribute show by The Champions","time":"20:00",
    "descr":"Tribute band from Kazakhstan with a long set: hits from every album, and new songs. Doors open at 19:00."}');
  perform pg_temp.fix('sacred-garden', '2026-12-24', 'Woofer Weekend', '{"title":"Woofer Weekend: Dayborn Edition","time":"21:00–03:00",
    "descr":"Hypnotic techno: a DJ set by AK85, and live sets by DAHUNPAO and PEJEDED. There’s no bar, on purpose.\nPlease check with the organiser, NOROOF, before you go: some event sites say this night has been cancelled."}');
  perform pg_temp.fix('s-ip', '2026-12-24', 'XMASS EVE with VSSLS', '{"title":"XMASS EVE with VSSLS (GR), OUST & Pesha Jones"}');
  perform pg_temp.fix('v747', '2026-12-26', 'DJ 359 in Nicosia', '{"title":"DJ 359"}');
  perform pg_temp.fix('v329', '2026-12-24', 'BORDELLO BAR - Jingle', '{"title":"Jingle & Mingle: early Xmas Eve party"}');
  perform pg_temp.fix('v329', '2026-12-26', 'BORDELLO BAR - Dj Chris', '{"title":"DJ Chris Kotsimpos"}');
  perform pg_temp.fix('v329', '2026-12-27', 'MR GREEK - DJ Paris', '{"title":"Mr Greek with DJ Paris Skordakis"}');
  perform pg_temp.fix('v329', '2026-12-31', 'BORDELLO BAR - New Years Eve', '{"title":"New Year''s Eve: Rewind Event"}');
  perform pg_temp.fix('v329', '2027-01-10', 'MR GREEK - DJ Vasilis', '{"title":"Mr Greek with DJ Vasilis Koutonias"}');

  update public.events set title = public._title_without_date(title, event_date)
    where posted_by is null and title is distinct from public._title_without_date(title, event_date);
end $$;
drop function pg_temp.fix(text, date, text, jsonb);
drop function pg_temp.ev(text, date, text);
