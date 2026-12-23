-- 245: shows at places we list, turned down because the event site wrote only an address, another spelling or the wrong town
--
-- 1. _venue_for_listing(): when the site's own pin is on our place (within 100 m) and the name is the same, a wrong town in the
--    listing no longer turns the show down. EventOr puts Neverland, Kerasi Bar and Savino Live in the wrong town.
-- 2. Three places get their real name: Faces Night Club, Prozak Kafeneio (the Common Room is its room next door) and the
--    square in Polis Chrysochous. Dionysos in Coral Bay is one bar again: it had a second entry pinned at the harbour hotel.
-- 3. Answers for the names and street addresses event sites use for places we list.
-- 4. The turned-down shows there: the ones we already have are marked as known, the 16 missing ones are added. Every date and
--    time was read in the event's own text. Three start times put right (Maze 26 Dec, Patio 24 Dec, Neverland 24 Dec).
-- 5. Two nights this morning's check listed again under another title are one show again.

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public._venue_for_listing(text,double precision,double precision,text)'::regprocedure);
  n := replace(d, $a$    if dn is not null and c.vd is distinct from dn then return; end if;$a$,
$b$    -- Another town than ours: not sure, unless the site's own pin is on our place. Then the site has the town wrong.
    if dn is not null and c.vd is distinct from dn and (c.dist is null or c.dist > 100) then return; end if;$b$);
  if n = d then raise exception '_venue_for_listing changed shape'; end if;
  execute n;
end $do$;

do $do$
declare me uuid := (select id from public.profiles where username = 'CyprusNights');
        fixed text := 'public listings, corrected by the Cyprus Nights team 23 Dec 2026';
        o record; pair record; got int; bad text;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);

  ---------------------------------------------------------------- 2. Names and details
  update public.venues set name = 'Faces Night Club', phone = '+35726222731', source = fixed where id = 'faces-club' and name = 'Faces Club';
  if not found then raise exception 'faces-club has changed'; end if;
  update public.venues set name = 'Prozak Kafeneio', kind = 'cafe', area = 'Medontos 3A, Nicosia old town', tags = '{live_music}',
      links = '["https://www.facebook.com/prozak.kafeneio"]', source = fixed,
      bio = 'Laid-back café-bar just off Stasinou Avenue. Live music, open mic nights, exhibitions and readings, many of them in the Common Room next door.'
    where id = 'common-room-prozak' and kind = 'event_venue';
  if not found then raise exception 'common-room-prozak has changed'; end if;
  update public.venues set name = 'Central Square, Polis Chrysochous', area = 'Polis Chrysochous', source = fixed where id = 'central-square' and name = 'Central Square';
  if not found then raise exception 'central-square has changed'; end if;

  perform public.admin_restore_profile('venue', 'dionysos-coral-bay');  -- taken off for having no pin and no shows
  update public.venues set name = 'Dionysos Cocktail Sports Bar', kind = 'bar', lat = 34.853492, lng = 32.376796, area = 'Coral Bay Avenue 63, Peyia',
      phone = '+35799189797', website = 'https://www.dionysosbar.com/', tags = '{sports,cocktails,dj}', source = fixed,
      links = '["https://www.dionysosbar.com/", "https://www.instagram.com/dionysoscocktailsportsbar"]',
      bio = 'Cocktail and sports bar in Coral Bay, with DJ nights and themed parties.'
    where id = 'dionysos-coral-bay';
  update public.venues set lat = null, lng = null where id = 'dionysos';  -- its pin was a hotel at the harbour, never this bar: not kept as an old address
  perform public.admin_merge('venue', 'dionysos-coral-bay', 'dionysos');
  insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_pair, kept_id, dropped_label, decided_at)
  values ('venue', 'dionysos', 'dionysos-coral-bay', 1, 'the same bar, checked by hand 23 Dec 2026', true, 'auto_merged', 'checked by hand', 'dionysos-coral-bay', 'Dionysos', now())
  on conflict (kind, a_id, b_id) do update set status = 'auto_merged', certain = true, score = 1, reason = excluded.reason, src_pair = excluded.src_pair,
    kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now();

  ---------------------------------------------------------------- 3. What event sites call these places
  insert into public.listing_place_answers (place_norm, venue_id, label, decided_at)
  select public._place_norm(x.name), x.vid, x.name, now()
    from (values
      ('Sarah''s Jazz & Blues Club', 'sarah-jazz-club'), ('Faneromenis 63', 'sarah-jazz-club'),
      ('BordelloBar Limassol', 'v329'), ('Bordello Bar', 'v329'),
      ('Sentimiento (Above Epic Makariou 1st Floor)', 'sentimiento'),
      ('Alkamenous 5', 'rock-city'),
      ('77-79 makariou str. Limanaki', 'isaac-tavern'),
      ('Pinias 59', 'mouflon-coffee-co'),
      ('Xanthis Xenierou 23', 'brasserie-au-bon-plaisir'),
      ('Neverland Rock Bar', 'neverland-rock-bar'), ('Neverland Rock Bar, Limassol', 'neverland-rock-bar'), ('Neverland Bar, Limassol', 'neverland-rock-bar'),
      ('Dionysos Cocktails Sports Bar', 'dionysos-coral-bay'),
      ('Faces Night Club', 'faces-club'),
      ('Prozak', 'common-room-prozak'), ('Kafeneio Prozak', 'common-room-prozak'), ('Common Room, Prozak', 'common-room-prozak'),
      ('3A Medondos Str.', 'common-room-prozak'), ('Medondos 3A', 'common-room-prozak'),
      ('Antonakis Hall', 'antonakis-music-hall'), ('Antonakis Bar Restaurant', 'antonakis-music-hall'), ('Κοσμικό Κέντρο Αντωνάκης', 'antonakis-music-hall'),
      ('Juego Restaurant Bar', 'v461'),
      ('Promachon Eleftherias 2', 'crowne-plaza-limassol'),
      ('NYX Hotel Limassol Rooftop', 'v1138'),
      ('Central Square, Polis Chrysochous', 'central-square'),
      ('5 Platia Militides Stylianou', 'martika-s-kitchen'),
      ('Platonos Street 8', 'plato-s'),
      ('22, Iassonos Str.', 'curry-house'),
      ('Kolonakiou 29', 'v1067'),
      ('5 Ikarou Street', 'phoenix-social-club-pafos'),
      ('Pente Eykalyptoi Mezedopoleio', '5-eucalyptus'),
      ('Pallaia Elia', 'palea-elia'),
      ('Mousiki Skini Kyklos', 'kiklos-mousiki'),
      ('Colosseum Restaurant Live Shows & Weddings', 'colosseum-restaurant-paphos-weddings'),
      ('Lofou School', 'lofou-old-school'),
      ('Kapı', 'kapi'), ('Kapı Nicosia', 'kapi')) x(name, vid)
    join public.venues v on v.id = x.vid
  on conflict (place_norm) do nothing;

  ---------------------------------------------------------------- 4. The shows
  -- Already in our list, mostly under another title
  update public.listing_finds f set status = 'duplicate', venue_id = k.vid, decided_at = now()
    from (values
      (3323, 'plato-s'), (3949, 'plato-s'), (3426, 'phoenix-social-club-pafos'), (3550, 'palea-elia'), (3545, 'barking-cats-radio-station'),
      (3973, 'barking-cats-radio-station'), (3624, 'martika-s-kitchen'), (3996, '5-eucalyptus'), (3716, 'treladiko-the-reboot'), (3794, 'curry-house'),
      (3840, 'poseidonia-beach-hotel'), (3790, 'colosseum-restaurant-paphos-weddings'), (3769, 'sarah-jazz-club'), (3885, 'sarah-jazz-club'),
      (4022, 'sarah-jazz-club'), (3842, 'kapi'), (3803, 'kapi'), (3793, 'fusion4-lounge-bar'), (4042, 'v1067'), (4017, 'lofou-old-school'),
      (4053, 'kiklos-mousiki'), (3864, 'v329'), (3893, 'sentimiento'), (3894, 'sentimiento'), (3431, 'rock-city'), (3477, 'rock-city'),
      (3978, 'rock-city'), (3427, 'mouflon-coffee-co'), (3951, 'mouflon-coffee-co'), (3476, 'brasserie-au-bon-plaisir'),
      (3737, 'dionysos-coral-bay'), (3917, 's-ip'), (3972, 'maze-venue'), (3967, 'stasikratous-street'),
      (3911, 'neverland-rock-bar'), (4096, 'mouflon-coffee-co')) k(n, vid)
   where f.status = 'rejected' and f.url = 'https://onradar.events/en/event/' || k.n;
  update public.listing_finds set status = 'duplicate', venue_id = 'plefsis-hall-old-port', decided_at = now()
   where status = 'rejected' and url = 'https://info.cy/events/limassol-jazz-syndicate-limassol-2026';
  update public.listing_finds set status = 'duplicate', venue_id = 'isaac-tavern', decided_at = now()
   where status = 'rejected' and url = 'https://onradar.events/en/event/1739' and event_date = '2026-12-23';

  -- Missing: added the way the daily check adds a show
  for o in select * from (values
      ('neverland-rock-bar', '2026-12-23'::date, 'Christmas Greek rock on vinyl with DJ Charitos', null, 3902, null, null, 3862),
      ('common-room-prozak', '2026-12-23', 'Panagiotis Loizou live', '20:30', 4015, null, null, null),
      ('central-square', '2026-12-24', 'Scrooge – A Christmas Story', '12:00', 3387, null, null, null),
      ('v461', '2026-12-24', 'Greekllover Christmas party with DJ Grout', '18:00', 3590, null, 'DJ Grout', null),
      ('crowne-plaza-limassol', '2026-12-24', 'Christmas Eve dinner with live piano', '19:00–22:00', 3401, null, null, null),
      ('faces-club', '2026-12-24', 'DJ Thanos Moraitis live from Athens', '22:00', 3907, null, null, null),
      ('sentimiento', '2026-12-26', 'SBKZ Christmas Latin Night', '16:40–20:00', 3542, null, null, null),
      ('antonakis-music-hall', '2026-12-26', 'Four Voices, One Era: classic Greek songs', '21:30', 3698, 'https://ticketmaster.cy/showEventInformation.html?idEvent=8820', null, 4032),
      ('isaac-tavern', '2026-12-30', 'Wednesday Live Music at Isaac Tavern', '19:00', 1739, 'https://stayhappening.com/e/wednesday-live-music-at-isaac-tavern-E2IT03YLGGS', null, null),
      ('isaac-tavern', '2027-01-06', 'Wednesday Live Music at Isaac Tavern', '19:00', null, 'https://stayhappening.com/e/wednesday-live-music-at-isaac-tavern-E2IT03YLGGS', null, null),
      ('isaac-tavern', '2027-01-13', 'Wednesday Live Music at Isaac Tavern', '19:00', null, 'https://stayhappening.com/e/wednesday-live-music-at-isaac-tavern-E2IT03YLGGS', null, null),
      ('isaac-tavern', '2027-01-20', 'Wednesday Live Music at Isaac Tavern', '19:00', null, 'https://stayhappening.com/e/wednesday-live-music-at-isaac-tavern-E2IT03YLGGS', null, null),
      ('isaac-tavern', '2027-01-27', 'Wednesday Live Music at Isaac Tavern', '19:00', null, 'https://stayhappening.com/e/wednesday-live-music-at-isaac-tavern-E2IT03YLGGS', null, null),
      ('dionysos-coral-bay', '2026-12-31', 'New Year''s Eve party with DJ Mike', '21:00', 3775, 'https://stayhappening.com/e/new-year-party-E2IT088M27D', null, null),
      ('v1138', '2026-12-31', 'New Year''s Eve rooftop party with violin and DJ', '21:00–02:00', 3811, null, null, null),
      ('rock-city', '2027-01-02', 'Alternative Altitude with DJ Angie', '21:00', 4016, null, null, null)) s(vid, day, title, start, radar, link, act, twin) loop
    got := public._sched_save(o.vid, jsonb_build_array(jsonb_build_object('date', o.day, 'title', o.title, 'time', o.start,
             'url', coalesce(o.link, 'https://onradar.events/en/event/' || o.radar), 'acts', case when o.act is null then '[]'::jsonb else jsonb_build_array(o.act) end)),
             true, case when o.link like '%ticketmaster%' then 'a public listing (Ticketmaster)' when o.link like '%stayhappening%' then 'a public listing (Stay Happening)'
                        else 'the onradar.events listing' end);
    if got <> 1 then raise exception 'not added: % % %', o.vid, o.day, o.title; end if;
    update public.listing_finds set status = 'added', venue_id = o.vid, score = 1, decided_at = now()
     where status = 'rejected' and event_date = o.day and url = 'https://onradar.events/en/event/' || o.radar;
    update public.listing_finds set status = 'duplicate', venue_id = o.vid, decided_at = now()
     where status = 'rejected' and event_date = o.day and url = 'https://onradar.events/en/event/' || o.twin;
  end loop;

  update public.events set time_text = '21:00' where venue_id = 'maze-venue' and event_date = '2026-12-26' and time_text = '09:00' and title like 'Maze X Delirium%';
  if not found then raise exception 'Maze show has changed'; end if;
  update public.events set time_text = '12:00–18:00', source_url = 'https://onradar.events/en/event/3394'
   where venue_id = 'patio-cocktail-bar' and event_date = '2026-12-24' and title = 'Loukas Yorkas Christmas Eve live' and time_text = 'Time to be confirmed';
  if not found then raise exception 'Patio show has changed'; end if;
  -- This one the daily check found by itself on 23 Dec, from a listing that puts 20:00 on every bar night
  update public.events set time_text = '22:00', source_url = 'https://onradar.events/en/event/3911'
   where venue_id = 'neverland-rock-bar' and event_date = '2026-12-24' and time_text = '20:00' and title like 'Tribute to Greek Hip-Hop%';
  if not found then raise exception 'Neverland show has changed'; end if;

  ---------------------------------------------------------------- 5. Same club, same night, same start time: one show
  for o in select * from (values
      ('s-ip', '2026-12-24'::date, 'XMASS EVE with VSSLS%', 'Christmas Eve at S//IP'),
      ('sarah-jazz-club', '2026-12-26', 'Boxing Day Jazz Night ft.%', 'Boxing Day Show ft%')) t(vid, day, keep_title, drop_title) loop
    select k.id as keep, d.id as gone, d.title into pair from public.events k join public.events d on d.venue_id = k.venue_id and d.event_date = k.event_date
      and d.time_text = k.time_text and d.title like o.drop_title and d.cancelled_at is null
     where k.venue_id = o.vid and k.event_date = o.day and k.title like o.keep_title and k.cancelled_at is null;
    if pair.keep is null then raise exception 'double has changed: %', o.vid; end if;
    perform public._merge_events(pair.keep, pair.gone);
    update public.dup_checks set status = 'auto_merged', certain = true, reason = 'the same night, checked by hand 23 Dec 2026', kept_id = pair.keep::text, dropped_label = pair.title, decided_at = now()
     where kind = 'overlap' and status = 'pending' and pair.gone::text in (a_id, b_id);
  end loop;

  -- Nothing may be left that the next daily check would list a second time
  select string_agg(f.event_date || ' ' || f.title || ' @ ' || f.place, '; ') into bad
    from public.listing_finds f cross join lateral public._place_answer(f.place, f.district) a
   where f.status = 'rejected' and a.venue is not null and f.event_date >= (now() at time zone 'Asia/Nicosia')::date;
  if bad is not null then raise exception 'left over: %', bad; end if;
end $do$;

-- A quick check of the rules themselves
do $do$
declare c record; got record;
begin
  for c in select * from (values
      ('Kerasi Bar', 'limassol', 'kerasi-bar-nicosia', true, 'kerasi-bar-nicosia'),          -- right name, right pin, wrong town
      ('Savino Live', 'nicosia', 'savino-live', true, 'savino-live'),
      ('Kerasi Bar', 'limassol', null, false, null),                                       -- no pin: not sure
      ('Alkamenous 5,Agios Antonios, Nicosia', 'nicosia', null, true, 'rock-city'),
      ('Coral Bay Ave, 8560 Peyia, Cyprus', 'paphos', null, false, null),                  -- a street without a number is no place
      ('Neverland Rock Bar', 'limassol', null, true, 'neverland-rock-bar')) t(place, district, pin_of, sure, want) loop
    select x.* into got from (select v.lat, v.lng from public.venues v where v.id = c.pin_of union all select null, null limit 1) p
      cross join lateral public._venue_for_listing(c.place, p.lat, p.lng, c.district) x;
    if got.sure is distinct from c.sure or (c.sure and got.venue is distinct from c.want) then
      raise exception 'listing at "%" (%): % sure %, should be % sure %', c.place, c.district, coalesce(got.venue, 'none'), got.sure, coalesce(c.want, 'none'), c.sure;
    end if;
  end loop;
end $do$;
