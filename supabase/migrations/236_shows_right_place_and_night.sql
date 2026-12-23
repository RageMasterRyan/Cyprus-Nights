-- 236: shows at the right place and on the right night.
--
-- Checked by hand on 22 Dec 2026 against the venues' own pages, ticket sites and the listing each show came from:
--   * shows attached to the wrong place. The old spreadsheets had blank or wrong place ids, so "Savino" concerts sat at
--     Savino Rock Bar instead of Savino Live next door, and places called "Hall", "Live" and "The Lounge Bar" picked up
--     shows that only had that word in their address;
--   * one-night parties and plays listed on extra days. onradar.events fills in every day between a start and an end,
--     and gives a tour's first theatre for every night;
--   * the same show listed twice: at two places, or by two websites (most of the past ones come from the Cyprus.bz
--     time mix-up fixed in migration 217).
-- Nobody had tapped Going on any of these and none had points. Moves use UPDATE, because inserting a show tells followers.
-- Nights that are taken off are kept in removed_shows, so the daily check and Muse can't add them again.

-- A show by the start of its id. Stops everything if the list below doesn't match the live data. ("stable" matters: without
-- it, "where id = pg_temp.ev(…)" runs the lookup once for every show in the table.)
create function pg_temp.ev(p text) returns uuid language plpgsql stable as $f$
declare r uuid; n int;
begin
  select (array_agg(id))[1], count(*) into r, n from public.events where id::text like p || '%';
  if n <> 1 then raise exception 'show % found % times', p, n; end if;
  return r;
end $f$;

-- Keeps where a show came from, and marks it so that Muse's next file can't put it back at the old place.
create function pg_temp.fixed(p text) returns text language sql as $f$
  select case when p !~ '^a public listing' or p like '%corrected by the Cyprus Nights team%' then p
              when p ~ '\)\s*$' then regexp_replace(p, '\)\s*$', '; place corrected by the Cyprus Nights team 22 Dec 2026)')
              else p || ' (corrected by the Cyprus Nights team 22 Dec 2026)' end $f$;

do $$
declare
  me uuid := (select id from public.profiles where username = 'CyprusNights');
  r record; k uuid; d uuid; ke public.events; de public.events;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  perform public._admin_log('listing_tidy', '{}'::jsonb, 'Tidied shows: wrong places, extra nights and doubles');

  ---------------------------------------------------------------- 1. Places that weren't listed yet
  insert into public.venues (id, name, area, district, lat, lng, phone, website, bio, tier, source, level, hours, hours_lines, links, tags, seed, kind, hours_note) values
   ('petrides-farm-park', 'Petrides Farm Park', 'Marki', 'Nicosia', 35.018757, 33.314771, null, null,
      'Open-air farm park in Marki that also hosts festivals.', '2', 'public listings, checked by the Cyprus Nights team 22 Dec 2026',
      'Opening hours not published', null, '{}', '[]', '{}', true, 'event_venue', null),
   ('notes-and-mezes', 'Notes & Mezes (Νότες και Μεζές)', 'Pyla, Dhekelia road', 'Larnaca', 34.97924, 33.69258, '+357 99 030364', null,
      'Meze taverna with live music evenings, on the Dhekelia road in Pyla.', '2', 'public listings, checked by the Cyprus Nights team 22 Dec 2026',
      'Opening hours not published', null, '{}', '["https://www.instagram.com/notes_kai_mezes/"]', '{}', true, 'taverna', null),
   ('faros-restaurant-latchi', 'Faros Restaurant', 'Latchi', 'Paphos', 35.0407263, 32.3941847, '+357 26 321304', 'https://www.faroslatchi.com/',
      'Restaurant in Latchi.', '2', 'public listings, checked by the Cyprus Nights team 22 Dec 2026',
      'Opening hours not published', null, '{}', '["https://www.facebook.com/FarosLatchi/"]', '{}', true, 'restaurant', null),
   ('athienou-theatre', 'Athienou Theatre', 'Athienou', 'Larnaca', null, null, null, null,
      null, '2', 'public listings, checked by the Cyprus Nights team 22 Dec 2026',
      'Opening hours not published', null, '{}', '[]', '{}', true, 'event_venue', null);

  ---------------------------------------------------------------- 2. Shows moved to the place they're really at
  for r in select * from (values
    ('b036ed63', 'secret-location-see-event-page'),          -- LUSTRA, 24 Dec
    ('9d54947c', 'secret-location-see-event-page'),          -- After-Dinner Red XMAS, 25 Dec
    ('53726df9', 'savino-live'),                             -- Kaaper, 20 Mar
    ('008fdecb', 'petrides-farm-park'),                      -- Fengaros Festival, 29 Jul
    ('7656de0d', 'notes-and-mezes'),                         -- meze nights: 24 Dec,
    ('e8fb6c4b', 'notes-and-mezes'),                         --   25 Dec
    ('79e63e77', 'notes-and-mezes'),                         --   and 31 Dec
    ('ed8af436', 'faros-restaurant-latchi'),                 -- New Year's Eve at Faros
    ('bd750ab8', 'leptos-kamares-club'),                     -- New Year's Eve with DJ Jezebel
    ('47dcb78c', '11-giannou-kranidioti-street-4534-limass'),-- Piano melodies at The Gallery, 25 Dec
    ('0ed7e7c2', 'bailemos-dance-school'),                   -- New Year Latin party, 2 Jan
    ('37803610', 'music-hall-limassol'),                     -- NUKI, 25 Feb
    ('716c0b13', 'closed-hall-municipal-elementary-school'), -- Vrysoulles Christmas event, 22 Dec
    ('5c81f2c7', '360-nicosia'),                             -- SKY Novel Christmas Eve party
    ('fa7224a6', 'public-nicosia-mall'),                     -- Akylas, 27 Dec
    ('5af2cad2', 'pantheon-theatre'),                        -- Rocky screening, 22 Dec
    ('f2b91157', 'kiklos-mousiki'),                          -- Sasha Dolgopolov, 18 Mar
    ('1b300777', 'hangar'),                                  -- S.V.E.T with Oliver Koletzki, 23 Jan
    ('85880763', 'athienou-theatre'),                        -- Mia Nyxta Ston Paradeiso, 3 Jan (a tour)
    ('1b235b12', 'savino-live'), ('afd9c36f', 'savino-live'), ('0883eaeb', 'savino-live'), ('6142bf5d', 'savino-live'), -- Savino Live's
    ('1f8db060', 'savino-live'), ('48e8c5ae', 'savino-live'), ('894e2c0b', 'savino-live'), ('bb590841', 'savino-live'), --   concerts
    ('ba590a19', 'plateia-minthis-resort'),                  -- Taste of Christmas, 23 Dec
    ('1c3003df', 'minthis-spa'), ('b6481125', 'minthis-spa'), ('4b4d1553', 'minthis-spa'), ('301560c7', 'minthis-spa'), -- the resort's
    ('7780309f', 'minthis-spa'), ('6567664a', 'minthis-spa'),                                                           --   spa classes
    ('127d6467', 'bottles-cava-minthis-resort'), ('bdb4e5c2', 'bottles-cava-minthis-resort')                            --   and tastings
  ) v(show, place) loop
    update public.events set venue_id = r.place, source = pg_temp.fixed(source) where id = pg_temp.ev(r.show);
  end loop;
  update public.events set title = regexp_replace(title, '\s*\(venue TBC\)', '', 'i') where id in (pg_temp.ev('7656de0d'), pg_temp.ev('e8fb6c4b'), pg_temp.ev('79e63e77'));
  update public.events set descr = 'The place for 2027 hasn’t been officially announced yet. The 2026 festival was here, at Petrides Farm Park in Marki.' where id = pg_temp.ev('008fdecb');
  update public.events set title = 'Taste of Christmas', time_text = '16:00–18:00', source_url = 'https://www.minthisresort.com/events/taste-of-christmas-plateia/',
    descr = 'Festive sandwiches, warm pastries, roasted chestnuts, hot chocolate and mulled wine, with soft Christmas music. Free entry; food and drinks to buy.' where id = pg_temp.ev('ba590a19');
  -- An empty stand-in for "venue to be confirmed": its only show has a place now.
  perform public.admin_remove_profile('venue', 'pattihio-theatre-area-venue-tbc-in-listi', 'Stand-in for a place that wasn’t confirmed. The show is at Kiklos Mousiki.');

  ---------------------------------------------------------------- 3. The same show listed twice: the first one stays
  for r in select * from (values
    ('d8dd9e4f','9d005a4b'), ('70135c2d','cf2c4edf'), ('66cf4dc6','f5895753'), ('f4fcf0fe','a3c1b6ac'), ('965064df','12bf45aa'), ('d8e3de3c','283918f1'),
    ('916e46e9','e2c26b70'), ('3f308869','533f8d96'), ('afc15e97','e631fb38'), ('ec7eec94','24a62bb0'), ('66490ab8','090c740e'), ('c1bc0d2c','d7b63a15'),
    -- on days that are over
    ('1e8b1160','d11aa2d5'), ('f12755bb','2f16225d'), ('9187f450','97383d15'), ('5ccd7518','79eb3b50'), ('96213676','e417f0bb'), ('42e65b69','1cf6ec46'),
    ('5425b036','9a3be0b3'), ('6946f64d','87ced15f'), ('6ec43cb4','8c2536e9'), ('c1067adb','cc7a1114'), ('c386e2fc','ec730ec4'), ('20b14709','8a887004'),
    -- Nicosia Christmas Market
    ('cad083e5','f611544e'), ('8fbcd71e','bc20b9de'),
    -- Minthis Resort: the copy at the bar, spa or pool stays, the copy at "the resort" goes
    ('113bcf31','d985cf48'), ('97e31cf1','124e8bed'), ('764a938c','75efdb4a'), ('edf97121','e2d3f4b8'), ('bdf309c8','771bb34a'), ('ce8096e4','a08983be'),
    ('9c03b7be','1a95ec07'), ('f18dc34f','086f9717'), ('681e247f','f3284fbf'), ('4f2825dd','4e2eba34'), ('1fdcd412','f667d9b4'), ('14f38e33','c4170f14'),
    ('44245f05','d4e22ca4'), ('763ca2e5','28f1f2b4'), ('0c0ffeb0','d3736720'), ('2f4a7a82','4c37a491'), ('01a9238e','5c49722f'), ('5a0a6dce','6a45ac6e'),
    ('b5797f6e','00fa56ea'), ('c893f2d7','c610fd3d'), ('3c627f67','411a0762'), ('3c06b1be','97f02289'), ('b8da4c10','8a69395d')
  ) v(keep, drop_) loop
    k := pg_temp.ev(r.keep); d := pg_temp.ev(r.drop_);
    select * into ke from public.events where id = k; select * into de from public.events where id = d;
    -- When both came from Muse only one of the two numbers can stay, so the other is remembered as taken off.
    if ke.muse_id is not null and de.muse_id is not null then
      insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, title_key, note, removed_by)
      values (de.id, de.muse_id, de.venue_id, de.event_date, de.title, public._show_key(de.title), 'The same show was listed twice', me);
    end if;
    perform public._merge_events(k, d);
    -- The resort's own page is the better source, and the Source link should open it.
    if de.source like 'Minthis%' then update public.events set source = de.source, source_url = coalesce(de.source_url, source_url) where id = k; end if;
  end loop;

  ---------------------------------------------------------------- 4. Right night or time
  for r in select * from (values
    ('b9760640', '2027-01-09', null), ('d375dead', '2027-01-16', null), ('552ad6e5', '2027-01-17', null), -- Honey I'm Home!: 11, 14, 21, 28 Dec, 2, 9, 16, 17 Jan
    ('2e1f1143', '2026-12-27', '11:00–20:00'),                                                            -- Nicosia Christmas Market
    ('f822b7ee', null, '17:00–21:00'), ('cad083e5', null, '17:00–21:00'), ('8fbcd71e', null, '17:00–21:00'),
    ('164b15e4', null, '11:00–20:00'), ('ced28f4b', null, '11:00–20:00'),
    ('17db7920', null, '21:30'),                                                                          -- Miltos Paschalidis, 28 Dec
    ('70135c2d', null, '19:00'), ('915e974d', null, '12:30'),                                             -- Paris-Brest & Opéra tasting
    ('ce8096e4', null, '16:00–19:00'), ('01a9238e', null, '16:00–19:00'), ('1c3003df', null, '14:30–18:00'), -- end times from Minthis's calendar
    ('b6481125', null, '12:00–13:00'), ('4b4d1553', null, '09:00–10:00'), ('301560c7', null, '17:00–18:00'), ('7780309f', null, '11:00–12:00'),
    ('6567664a', null, '17:00–18:00'), ('bdb4e5c2', null, '18:00–20:00'), ('127d6467', null, '18:00–20:00')
  ) v(show, on_day, at_time) loop
    update public.events set event_date = coalesce(r.on_day::date, event_date), time_text = coalesce(r.at_time, time_text), source = pg_temp.fixed(source) where id = pg_temp.ev(r.show);
  end loop;

  ---------------------------------------------------------------- 5. Nights and entries that don't exist
  for r in select unnest(string_to_array(regexp_replace(v.ids, '\s', '', 'g'), ',')) show, v.why from (values
    ('ee7c6633, c885d1a8, d1c8148c, 79758779, 42c134c6', 'No place published for it, or not an evening out'),
    ('81492b94, 9ffec58a', 'In the north, which the app doesn’t cover'),
    ('e21be35c', 'This was on 14 February 2026, not 2027'),
    ('e0139c1e, ef3a422a, 71c740b2, 3b9347a2, 6053e0b8', 'Listed at the wrong place'),
    ('e134769e, 33e76ad3', 'A joke event'),
    ('431d94f3, b2487168, 73632223, 1b94ce18, 9ca3936b, 90640665, 1c1fbca0, f4309590, 2f7f450b, 95f18ea4, 27fda6a2, 1b5d1600', 'No performance on this night: 11, 14, 21, 28 December, 2, 9, 16 and 17 January only'),
    ('5bfe8608, 07d24814, fb70ce02, 66bd7a38, 0236b781, 0bcbce2a, 121e645e, 5e74f365, 00f863f3, 8ed8fea9, befbb44d, e547a558, 3d0f9630, 28d46758, bfdd0cfe, ac36f204, c1ff5426', 'One party only, on 25 December'),
    ('12b492fe, 541a4f86, 81b57b4c, 0f16614c, 055dc129, c7cf07aa, f51ca0c9', 'Closed on this day: open 18–20, 24–27, 31 December, 1–3 and 6 January'),
    ('0d1de911, a6a978b6, cac359af, 09a96c36, 19857bd5, 96fce3fd, 7c5aab04, 730bbccc, b61967ba, 2364f904, 44ac2bd6', 'A one-night show listed again on the next day'),
    ('aa6e9fb2, 85faeeb9', 'A touring show: another theatre on this night'),
    ('0b7e127d, e0dab05c, 56c12141, f1fabf60, da9a1cdb', 'A one-night show listed again on the next day'),
    ('c3147203', 'This Christmas village is in Episkopi')
  ) v(ids, why) loop
    select * into de from public.events where id = pg_temp.ev(r.show);
    insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, title_key, note, removed_by)
    values (de.id, de.muse_id, de.venue_id, de.event_date, de.title, public._show_key(de.title), r.why, me);
    delete from public.events where id = de.id;
  end loop;

  ---------------------------------------------------------------- 6. Acts named in the title or the listing, but not tagged
  perform public.admin_restore_profile('act', 'act-penny-k');  -- both were taken off for never having had a show
  perform public.admin_restore_profile('act', 'act-pourekka');
  for r in select * from (values ('f61075c4', array['act-andrez-p']), ('d3415f02', array['act-dru-chapman-motown-dru-and-soul-convicti']),
      ('7c4edfde', array['act-loukas-yorkas']), ('89b8cd23', array['act-penny-k','act-pourekka'])) v(show, tags) loop
    if (select count(*) from public.acts where id = any(r.tags) and not hidden) <> cardinality(r.tags) then raise exception 'act missing for %', r.show; end if;
    update public.events set act_ids = (select array_agg(distinct x) from unnest(coalesce(act_ids, '{}') || r.tags) x) where id = pg_temp.ev(r.show);
  end loop;

  ---------------------------------------------------------------- 7. Where the resort's next events go
  update public.listing_place_answers set venue_id = 'bar-m' where place_norm = public._place_norm('BAR-M, Minthis Resort, Minthis Street, 8540');
  if not found then raise exception 'no Bar-M answer'; end if;
  insert into public.listing_place_answers (place_norm, venue_id, decided_at, decided_by, label)
  values (public._place_norm('PLATEIA, Minthis Resort, Minthis Street, 8540'), 'plateia-minthis-resort', now(), me, 'PLATEIA, Minthis Resort, Minthis Street, 8540')
  on conflict (place_norm) do update set venue_id = excluded.venue_id;
end $$;
drop function pg_temp.ev(text);
drop function pg_temp.fixed(text);
