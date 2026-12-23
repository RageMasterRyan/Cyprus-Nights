-- Real pairs of listings, and what the rules for doubles (migrations 248, 249, 255 and 256) must say about them.
-- It only reads, so it can run anywhere: a private copy (tools/localdb) or the live database.
-- No rows back = all good. Each row back is a pair that is judged wrongly.
with
-- 1. two names: _title_rel(first, second, the place's name)
names(want, place, t1, t2) as (values
  ('same', 'Downtown Live Nicosia', 'Etismos: Live Rap in Nicosia 2026', 'Ethismos'),
  ('same', 'Downtown Live Nicosia', 'Etismos: Live Rap in Nicosia', 'ΕΘΙΣΜΟΣ'),
  ('same', 'Radisson Blu Hotel Larnaca', 'EGKLIMATA: Christmas DJ night in Larnaca', 'EGLIMATA rooftop party'),
  ('same', 'Music Hall Limassol', '"SALTYKOVA KLYOVAYA"', 'Салтыкова Клёвая'),
  ('same', 'Music Hall Limassol', 'Cute But Loud & Burn Me Not', 'CUTE BUT LOUD & BURN ME NOT'),
  ('same', 'Kiklos Mousiki Limassol', 'Time Surfers Live at Kyklos Music 🎄', 'Time Surfers live'),
  ('same', 'Kiklos Mousiki Limassol', 'Dantis & Evridiki in Limassol', 'Christos Dantis live'),
  ('same', 'Kiklos Mousiki Limassol', 'Χρήστος Δάντης', 'Christos Dantis live'),
  ('same', 'Mason Bar Limassol', '2Sides x Mason', '2SIDES LIMASSOL'),
  ('same', 'Downtown Live Nicosia', 'Miltos Paschalidis live in Nicosia with songs from a long journey', 'Miltos Paskalidis second concert in Nicosia after the sold-out first show'),
  ('same', 'Opus Events Venue Limassol', 'Aspro Pato Let It Glow', 'Aspro Pato in Limassol'),
  ('same', 'Maestro Limassol', 'Retro Kaseta NYE Party in Limassol', 'Retro Kaseta (80s/90s/00s party)'),
  ('same', 'Bor Dello Limassol', 'Mr Greek with DJ Paris Skordakis', 'Mr Greek: Greek music night'),
  ('same', 'Pattihio Municipal Theatre Limassol', 'Sto Kabare (In the Cabaret)', 'Sto Kabare (Cabaret) at Pattichio'),
  ('same', 'Palaia Pineza Nicosia', 'Goodbye 2026 Early Party in Nicosia', 'Palaia Pineza says goodbye to 2026'),
  ('same', 'Pavilion Hall Nicosia', 'Zero Hour: the party after midnight', 'New Year''s Eve Zero Hour 2027'),
  ('same', 'Antonakis Music Hall Nicosia', 'Monsieur Doumani with Cemre Arca & DJ Radio Pangea', 'Monsieur Doumani — Xmas Fiesta'),
  ('same', 'Monara Paphos', 'New Year''s Day Tony''s Carvery at Monara', 'NEW YEAR TONY CARVERY'),
  ('same', '', 'PLYNTIRIO', 'PLYNTERIO live'),
  ('same', '', 'Ellinomperdemata', 'Ellinoberdemata live'),
  ('same', '', 'Manolis Nephytou', 'Manolis Neophytou live'),
  ('same', '', 'The Rolling Clones', 'Rolling Clones - Stones tribute'),
  ('same', 'Theatro Ena Nicosia', 'Mi sou tychi: A comedy of errors at Theatro Ena with a hitman and an unpredictable neighbour', 'A Pain in the Ass! (Μη σου τύχει)'),
  ('same', 'Theatro Dentro Nicosia', 'Wild Seed (Άγριος Σπόρος)', 'Agrios Sporos'),
  ('same', 'Agros village Limassol', 'Agros Christmas Village 2026', 'Agros Christmas Village 2026–2027'),
  ('same', '', 'Nicosia Christmas Market 2026', 'Nicosia Christmas Market'),
  ('alike', 'Maze Venue Limassol', 'Christmas Eve party', 'XMAS EVE night Party in Limassol'),
  ('alike', 'Hilton Nicosia', 'Christmas at Hilton Nicosia', 'Christmas at Hilton Nicosia with a festive buffet and Constantinos Christofurou'),
  ('alike', 'Monara Paphos', 'NYE Party', 'New Year''s Eve party'),
  ('alike', 'Monara Paphos', 'Karaoke', 'Karaoke night with Jim'),
  ('alike', 'Latsia Municipal Theatre', 'Let''s Sing Christmas Together – Choir Concert', 'Christmas Choir Concert in Latsia'),
  ('near', 'Glasshouse Limassol', 'New Year''s Eve Dinner at Glasshouse', 'New Year''s Eve Celebration'),
  ('near', 'Downtown Live Nicosia', 'Papazó: Without Wings in Nicosia', 'Papazó — 4YOU(th) Music Festival'),
  ('other_part', 'Pallas Theater Nicosia', 'Candlelight: Christmas Classics', 'Candlelight: Coldplay vs. Ed Sheeran'),
  ('other_part', 'Pallas Theater Nicosia', 'Candlelight: Queen', 'Candlelight: Vivaldi'),
  ('differ', 'Downtown Live Nicosia', 'Deep Soul', '"Psichi Vathia": Antonis Mitzelos in Nicosia'),
  ('differ', 'Downtown Live Nicosia', 'Marina Spanou - Downtown Live', '15 Years of Zivanished & Infected Syren: Metal Anniversary at DownTown Live'),
  ('differ', 'Markideio Municipal Theatre Paphos', 'Murder on the Orient Express', 'Home Alone at Christmas'),
  ('differ', 'The Meeting Bar Paphos', 'Christmas show: Danny Dubbz and Emma Adler', 'Chris Andre'),
  ('differ', '', 'Kostas Makedonas live', 'Kostas Tournas live'),
  ('differ', '', 'Quiz night', 'Karaoke night'),
  ('differ', '', 'Christmas Day lunch', 'Christmas Day dinner'),
  ('differ', '', 'English Conversation Club', 'Painting workshop'),
  ('none', 'Ayia Napa Marina', 'Ayia Napa Marina Santa Run', 'Ayia Napa Marina Christmas Market'),
  ('none', 'Monara Paphos', 'Afternoon Jam and Open Mic Session', 'Sunday Carvery'),
  ('none', 'Eleftheria Square Nicosia', 'Nicosia Christmas Market 2026', 'Nicosia Celebrates Christmas: City-Wide Festive Programme 2026')
),
-- 2. two listings on one night. "bar" is a place with one stage, "hall" a theatre, "hotel" a hotel; nobody has answered questions about them.
place(kind, id) as (
  select 'bar', (select v.id from public.venues v where v.kind = 'bar' and public._one_room(v.id) and not exists (select 1 from public.dup_checks c where c.venue_id = v.id) order by v.id limit 1)
  union all select 'hall', (select v.id from public.venues v where v.kind = 'event_venue' and v.name ilike '%theatre%' and not exists (select 1 from public.dup_checks c where c.venue_id = v.id) order by v.id limit 1)
  union all select 'hotel', (select v.id from public.venues v where v.name ilike '%hotel' and 'hotel_bar' = any (v.tags) and not exists (select 1 from public.dup_checks c where c.venue_id = v.id) order by v.id limit 1)
),
pairs(want, kind, t1, tm1, src1, t2, tm2, src2) as (values
  ('slot',  'bar',  'Friday Social Club', '20:00', 'onradar', 'Sean Lynch', '20:00', 'Cyprus.bz'),
  ('slot',  'bar',  'Live music', '20:00', 'a public listing (Facebook post)', 'SO DRIVE', '8pm–11pm', 'info.cy'),
  ('ask',   'hall', 'Murder on the Orient Express', '20:00', 'onradar', 'Frost/Nixon', '20:00', 'Cyprus.bz'),
  ('ask',   'bar',  'Quiz night', '20:00', 'onradar', 'Karaoke night', '20:00', 'Cyprus.bz'),
  ('ask',   'bar',  'Deep Soul', '21:30', 'onradar', 'Marina Spanou', '20:30', 'Cyprus.bz'),
  ('same',  'bar',  'Time Surfers', '19:30', 'onradar', 'Time Surfers live', '21:00', 'Cyprus.bz'),
  ('ask',   'bar',  'Time Surfers', '18:00', 'onradar', 'Time Surfers live', '21:00', 'Cyprus.bz'),
  ('same',  'hall', 'Cinderella', '18:00', 'onradar', 'Cinderella', '18:00', 'info.cy'),
  ('apart', 'hall', 'Cinderella', '11:00', 'onradar', 'Cinderella', '16:00', 'onradar'),
  ('apart', 'hall', 'The Addams Family', '17:00', 'onradar', 'The Addams Family', '20:30', 'info.cy'),
  ('apart', 'bar',  'K-POP FEVER', '15:00', 'onradar', 'K-POP FEVER', '19:00', 'onradar'),
  ('same',  'bar',  'Etismos', 'Time to be confirmed', 'a public listing (Facebook post)', 'ΕΘΙΣΜΟΣ', '22:00', 'onradar'),
  ('same',  'bar',  'Christmas Eve party', 'Time to be confirmed', 'a public listing (Facebook post)', 'Xmas Eve Party', '22:00', 'onradar'),
  ('no',    'bar',  'Kapparis Christmas Fair', 'Time to be confirmed', 'a public listing (Facebook post)', 'Xmas Eve DJ night', '20:30', 'onradar'),
  ('same',  'bar',  'Christmas Eve party', '19:00', 'a public listing (Facebook post)', 'Xmas Eve Party', '22:00', 'onradar'),
  ('apart', 'bar',  'Danny Dubbz and Emma Adler', '1:30–3:30pm', 'venue website', 'Chris Andre', '2pm', 'venue website'),
  ('no',    'bar',  'Christmas Day lunch party', '13:00', 'onradar', 'Christmas Day dinner', '21:00', 'Cyprus.bz'),
  ('ask',   'bar',  'Swing into Old Athens', 'time not published', 'LetsGo Cyprus', 'Have Yourself a Swinging Christmas Night', '20:30', 'a public listing (Cyprus Events Map)'),
  ('no',    'bar',  'Kaaper', 'time not published', 'LetsGo Cyprus', 'Una Pettiford', '14:00', 'onradar'),
  ('ask',   'bar',  'Our birthday', '20:00', 'owner', 'Our birthday', '20:15', 'act'),
  ('slot',  'bar',  'Our birthday', '20:00', 'owner', 'Zed Blackwood', '20:00', 'onradar'),
  ('apart', 'bar',  'Showing: Monza vs AC Milan', '21:45', 'owner', 'DJ night', '21:45', 'onradar'),
  ('apart', 'hall', 'Candlelight: Queen', '18:00', 'onradar', 'Candlelight: Vivaldi', '18:00', 'LetsGo Cyprus'),
  ('same',  'hall', 'Christmas Concert 2026: Works by Strauss & Robert Stolz', '20:30', 'Cyprus.bz', 'Viennese Christmas Programme by Cyprus Symphony Orchestra', '20:30', 'LetsGo Cyprus'),
  ('same',  'hotel', 'Gala Dinner with Live Music and Fireworks', '20:00', 'LetsGo Cyprus', 'New Year''s Eve Gala', '19:30–03:00', 'a public listing (Cyprus Events Map)'),
  ('same',  'hall', 'Christmas Concert: Strauss and more', '20:00', 'onradar', 'Cyprus Symphony Orchestra: Christmas concert in Strovolos', '20:00', 'LetsGo Cyprus'),
  ('ask',   'hall', 'Christmas Eve party', 'Time to be confirmed', 'a public listing (Facebook post)', 'Xmas Eve Party', '21:00', 'onradar')
),
-- 3. nights that come once a year: one stage has one New Year's Eve party
feasts(want, kind, d, t1, tm1, src1, t2, tm2, src2) as (values
  ('same',  'bar',  date '2026-12-31', 'New Year''s Eve party', '22:00', 'onradar', 'House and afro house until morning', '01:00', 'LetsGo Cyprus'),
  ('same',  'bar',  date '2026-12-31', 'New Year''s Eve party', '23:00', 'onradar', 'NYE Countdown with free shots', '22:00', 'Lima Events'),
  ('same',  'bar',  date '2026-12-31', 'New Year''s Eve with Mid Life Crisis', '21:00', 'a public listing (Facebook post)', 'New Year''s Eve: 3 live acts', '19:00', 'onradar'),
  ('same',  'bar',  date '2026-12-31', 'Πρωτοχρονιάτικο πάρτι', 'Time to be confirmed', 'onradar', 'New Year''s Eve party', '22:00', 'LetsGo Cyprus'),
  ('same',  'bar',  date '2026-12-24', 'Christmas Eve with DJ Paris', '22:00', 'onradar', 'Xmas Eve party', '20:00', 'Lima Events'),
  ('no',    'bar',  date '2026-12-31', 'Una Pettiford', '15:00', 'onradar', 'New Year''s Eve Neon Party', '21:00', 'LetsGo Cyprus'),
  ('no',    'bar',  date '2026-12-31', 'Afternoon Jam', '14:00', 'onradar', 'New Year''s Eve with Mid Life Crisis', '19:00', 'LetsGo Cyprus'),
  ('no',    'bar',  date '2026-12-24', 'Christmas by the Sea', '16:30', 'onradar', 'Christmas Eve party', '21:00', 'Lima Events'),
  ('ask',   'bar',  date '2026-12-31', 'New Year''s Eve with Kostas Makedonas', '22:00', 'onradar', 'New Year''s Eve with Marina Spanou', '23:00', 'LetsGo Cyprus'),
  ('same',  'hall', date '2026-12-31', 'Larnaca welcomes the New Year', '23:00', 'onradar', 'New Year''s Eve on the promenade', '23:00', 'LetsGo Cyprus'),
  ('ask',   'hotel', date '2026-12-31', 'New Year''s Eve Gala Dinner', '20:00', 'onradar', 'NYE in the lobby bar', '20:00', 'LetsGo Cyprus')
),
judged as (
  select 'names' part, n.want, public._title_rel(n.t1, n.t2, n.place) got, n.t1, n.t2, '' why from names n
  union all
  select 'listings, ' || p.kind, p.want, m.verdict, p.t1 || ' ' || p.tm1, p.t2 || ' ' || p.tm2, m.why
    from pairs p join place on place.kind = p.kind
    cross join lateral public._show_match(place.id, date '2027-03-05', p.t1, p.tm1, p.src1, null, null, '{}', p.t2, p.tm2, p.src2, null, null, '{}') m
  union all
  select 'once a year, ' || p.kind, p.want, m.verdict, p.t1 || ' ' || p.tm1, p.t2 || ' ' || p.tm2, m.why
    from feasts p join place on place.kind = p.kind
    cross join lateral public._show_match(place.id, p.d, p.t1, p.tm1, p.src1, null, null, '{}', p.t2, p.tm2, p.src2, null, null, '{}') m
)
select * from judged where want <> got;
