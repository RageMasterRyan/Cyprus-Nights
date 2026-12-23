-- 237 (22 Dec 2026): places that were listed twice become one, and the last details that belonged to another business.
--
-- Every pair below was looked at by hand: same business, same spot (or one of the two only had a street address or no pin).
-- Branches of a chain and places that only share a building or a phone stay separate. Anything not certain is left for the
-- owner in Admin > Duplicates. Merging keeps everything from both (migration 235) and old links and QR codes keep working.
--
-- Also: shows that came without a place had been attached to the first Greek-named place of the district, and a few places had
-- the phone and opening hours of a different business that Muse matched by a word in its name.

---------------------------------------------------------------- The merge tool
do $$
declare d text; o text;
begin
  -- If either of the two was on the map, the merged one is too.
  d := pg_get_functiondef('public.admin_merge(text,text,text)'::regprocedure); o := d;
  d := replace(d, 'hours_note = coalesce(v.hours_note, d.hours_note)', 'hours_note = coalesce(v.hours_note, d.hours_note), hidden = coalesce(v.hidden, false) and coalesce(d.hidden, false)');
  if d = o then raise exception 'admin_merge: places changed shape'; end if; o := d;
  d := replace(d, 'links = public._join_links(a.links, d.links), claimed_by', 'hidden = coalesce(a.hidden, false) and coalesce(d.hidden, false), links = public._join_links(a.links, d.links), claimed_by');
  if d = o then raise exception 'admin_merge: acts changed shape'; end if; o := d;
  d := replace(d, E'  return jsonb_build_object(''kept'', p_keep', E'  if k.hidden and not coalesce(d.hidden, false) then -- so it isn''t "removed" any more\n'
    || E'    update public.removed_profiles set restored_at = now(), restored_by = auth.uid() where kind = p_kind and target_id = p_keep and restored_at is null;\n  end if;\n'
    || E'  return jsonb_build_object(''kept'', p_keep');
  if d = o then raise exception 'admin_merge: end changed shape'; end if;
  execute d;
  -- Two copies of a show from Muse: only one number can stay on the show, so the other is remembered and can't add it again.
  d := pg_get_functiondef('public._merge_events(uuid,uuid)'::regprocedure); o := d;
  d := replace(d, E'  update public.events set muse_id = null, fixture_id = null where id = p_drop;\n', E'  if k.muse_id is not null and d.muse_id is not null and k.muse_id <> d.muse_id then\n'
    || E'    insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, note, removed_by)\n'
    || E'    values (d.id, d.muse_id, d.venue_id, d.event_date, d.title, ''The same show was listed twice'', auth.uid());\n  end if;\n'
    || E'  update public.events set muse_id = null, fixture_id = null where id = p_drop;\n');
  if d = o then raise exception '_merge_events changed shape'; end if;
  execute d;
end $$;

-- A show by the start of its id. Stops everything if the list below doesn't match the live data.
create function pg_temp.ev(p text) returns uuid language plpgsql stable as $f$
declare r uuid; n int;
begin
  select (array_agg(id))[1], count(*) into r, n from public.events where id::text like p || '%';
  if n <> 1 then raise exception 'show % found % times', p, n; end if;
  return r;
end $f$;

-- Keeps where a show came from, and marks it so that Muse's next file can't undo the correction.
create function pg_temp.fixed(p text) returns text language sql as $f$
  select case when p !~ '^a public listing' or p like '%corrected by the Cyprus Nights team%' then p
              when p ~ '\)\s*$' then regexp_replace(p, '\)\s*$', '; corrected by the Cyprus Nights team 22 Dec 2026)')
              else p || ' (corrected by the Cyprus Nights team 22 Dec 2026)' end $f$;

do $$
declare
  me uuid := (select id from public.profiles where username = 'CyprusNights');
  hand constant text := 'public listings, corrected by the Cyprus Nights team 22 Dec 2026';
  r record; de public.events; own record; nm text; n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  perform public._admin_log('listing_tidy', '{}'::jsonb, 'Tidied places: listed twice, and details of another business');

  ---------------------------------------------------------------- 1. Shows that came without a place
  for r in select unnest(string_to_array('68a4163c,e3d182ce,3f14ff1a,7f62d6b6,1c5a9a19,92cfa4f7,6f76a955,2e6c3877,dc8697f5,9ebe675d,5909eb36', ',')) show loop
    select * into de from public.events where id = pg_temp.ev(r.show);
    if de.event_date > date '2026-12-20' then raise exception 'show % is not over', r.show; end if;
    insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, title_key, note, removed_by)
    values (de.id, de.muse_id, de.venue_id, de.event_date, de.title, public._show_key(de.title), 'Listed at the wrong place: it came without one', me);
    delete from public.events where id = de.id;
  end loop;
  update public.events set venue_id = 'crowne-plaza-limassol', source = pg_temp.fixed(source) where id = pg_temp.ev('f9ab81e8'); -- Santa Challenge, 19 Dec

  ---------------------------------------------------------------- 2. Places listed twice: the first one stays
  update public.venues set lat = null, lng = null where id = '25-timiou-stavrou'; -- its pin was nowhere near the street
  for r in select * from (values
    ('bailemos-dance-school','bailemos-dance-school-nicosia'), ('the-bowling-boutique','the-bowling-boutique-bar-grill'),
    ('glasshouse-lounge-restaurant','glasshouse'), ('kiklos-mousiki','kyklos-mousiki'), ('kiklos-mousiki','kiklos-music-venue'), ('kiklos-mousiki','kiklos-music'),
    ('maze-venue','maze'), ('mojito-restaurant','mojito'), ('pig-n-whistle','the-pig-whistle'), ('pig-n-whistle','the-pig-whistle-kapparis'),
    ('v787','sash'), ('v1067','tzar'), ('v204','tipsy-o-turtle'), ('v1138','ethers-rooftop-nyx-hotel'), ('satiriko-theatro','satiriko-theatre'),
    ('seanatra-lounge-bar-and-restaurant','seanatra-lounge-bar'), ('start-caf-larnaca','start-caf'), ('zonkey-bar-nicosia','zonkey'),
    ('s-ip','s-ip-slip-nightclub'), ('stories-cocktail-wine-bar','stories-day-night'), ('zazza-music-theater','zazza-music-theatre'),
    ('pattihio-municipal-theatre','pattichio-municipal-theatre'), ('pattihio-municipal-theatre','pattichio-theatre'), ('hunters-cafe','the-hunter-cafe-bar'),
    ('kakopetria','kakopetria-village'), ('lofou-old-school','lofou-primary-school'),
    ('georghios-lykourgos-municipal-theatre','larnaca-municipal-theatre-g-lykourgos'), ('georghios-lykourgos-municipal-theatre','larnaca-municipal-theatre-georgios-lykou'),
    ('skali-aglantzia','to-skali'), ('hangar','hangar-etko'), ('tree-of-life-centre','tree-of-life-centre-markou-drakou-9'), ('kavo-ayia-napa','k-vo-kavo-ayia-napa'),
    ('pirates-inn-ayia-napa','v189'), ('nusa-beach-bar','v566'), ('v403','harat-s-pub'), ('palia-kai-simera','v337'), ('markideio-theatre','markideio-municipal-theatre'),
    ('phil-s-bar-grill','phils-grill-and-bar'), ('v289','bono-bar-and-restaurant'), ('nov-l-the-agora','25-timiou-stavrou'),
    ('music-hall-limassol','georgiou-a-ave-89-4046-yermasoyia-cyprus'), ('chalkies','coral-bay-strip-peyia-cyprus-2'), ('chalkies','coral-bay-strip-peyia-cyprus'),
    ('marathasa-wines','marathasa-wines-winery'), ('vinylio-wine-etc','angyras-34-limassol-limassol'), ('fusion4-lounge-bar','poseidonos-avenue-52-p-fos-cyprus'),
    ('castle-club','v132'), ('thea-by-the-sea','thea-beach-bar'), ('chia','verano-lounge-bar'), ('sonnys-restaurant','sonny-s-restaurant'),
    ('v1680','ethos-vin-soir-e'), ('v301','lithos-bar-grill-bingo'), ('kyperounta-village','kyperounta-christmas-village'),
    ('parklane-resort-spa','11-giannou-kranidioti-street-4534-limass') -- the resort's own street address
  ) v(keep, drop_) loop
    select name into nm from public.venues where id = r.drop_;
    perform public.admin_merge('venue', r.keep, r.drop_);
    insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_pair, kept_id, dropped_label, decided_at)
    values ('venue', least(r.keep, r.drop_), greatest(r.keep, r.drop_), 1, 'the same place, checked by hand 22 Dec 2026', true, 'auto_merged', 'checked by hand', r.keep, nm, now())
    on conflict (kind, a_id, b_id) do update set status = 'auto_merged', certain = true, score = 1, reason = excluded.reason, src_pair = excluded.src_pair,
      kept_id = excluded.kept_id, dropped_label = excluded.dropped_label, decided_at = now();
  end loop;

  -- The better name, area or type of the two
  update public.venues set name = 'Satiriko Theatre', source = hand where id = 'satiriko-theatro';
  update public.venues set name = 'The Hunter Cafe Bar', source = hand where id = 'hunters-cafe';
  update public.venues set name = 'Sonny''s Restaurant', source = hand where id = 'sonnys-restaurant';
  update public.venues set name = 'Lithos Bar & Grill', tags = array_remove(tags, 'sea_view'), source = hand where id = 'v301';
  update public.venues set area = 'Coral Bay', source = hand where id = 'phil-s-bar-grill';
  update public.venues set area = 'Yeroskipou (Agapinoros, seafront)', source = hand where id = 'thea-by-the-sea';
  update public.venues set bio = 'All-day bar and restaurant right outside the Sunrise Pearl Hotel, on the main Protaras strip.',
    links = '["https://www.sunrise.com.cy/en/restaurants/chia-all-day-bar-restaurant"]'::jsonb, source = hand where id = 'chia'; -- not the page of its old name
  update public.venues set kind = 'cafe', source = hand where id = 'start-caf-larnaca';
  update public.venues set lat = 34.711606, lng = 33.17335, area = 'Pyrgos', source = hand where id = 'parklane-resort-spa';

  -- What listings call them from now on. A street with several bars, and names other places could have, are left to the normal matching.
  delete from public.listing_place_answers where place_norm in (public._place_norm('Coral Bay Strip, Peyia, Cyprus'), public._place_norm('Mojito'), public._place_norm('Glasshouse'))
    and venue_id in ('chalkies', 'mojito-restaurant', 'glasshouse-lounge-restaurant');
  for r in select * from (values ('Kiklos Music Venue', 'kiklos-mousiki'), ('Satiriko Theatro', 'satiriko-theatro'), ('Hunters Cafe', 'hunters-cafe'), ('Sonnys Restaurant', 'sonnys-restaurant')) v(label, place) loop
    insert into public.listing_place_answers (place_norm, venue_id, decided_at, decided_by, label) values (public._place_norm(r.label), r.place, now(), me, r.label)
      on conflict (place_norm) do update set venue_id = excluded.venue_id;
  end loop;

  ---------------------------------------------------------------- 3. Their shows that are still there twice
  for r in select * from (values
    ('cb660e6f','7ddc0b35'), ('68d1f9c5','badbe3d6'),  -- Karaoke with Jim the Music Man at Chalkies, 18 and 19 Dec
    ('3bbab643','c1067adb'),                           -- Time Surfers at Kiklos, 20 Dec
    ('767ed69c','bd163b2d'),                           -- Sto Kabare at the Pattihio, 21 Dec
    ('37020239','7f903490'),                           -- UNWRAPPED at S//IP, 26 Dec: two kinds of ticket, one party
    ('22503212','2780aaa2')                            -- New Year's Eve at Music Hall
  ) v(keep, drop_) loop
    perform public._merge_events(pg_temp.ev(r.keep), pg_temp.ev(r.drop_));
  end loop;
  update public.events set act_ids = array['act-jim-outram-jim-the-music-man'] where id in (pg_temp.ev('cb660e6f'), pg_temp.ev('68d1f9c5'), pg_temp.ev('6d329cb5'))
    and cardinality(coalesce(act_ids, '{}')) = 0; -- from his own page
  update public.events set title = 'Sto Kabare (In the Cabaret)' where id = pg_temp.ev('767ed69c');
  update public.events set title = 'UNWRAPPED: Santa Nosha x Rhythmic Pulse x Deadline', time_text = '23:00–06:00', source_url = 'https://santanosha.com', source = pg_temp.fixed(source),
    descr = 'The main party, with TSIAN, African Stevenson and Waverunner. It follows the pre-party at Deadline Studio in The Capital Center, from 4pm. Tickets: €15, or €20 for both parties.'
    where id = pg_temp.ev('37020239');
  update public.events set title = 'Оливье под шубой (Olivier Under a Fur Coat): New Year’s Eve show', time_text = '22:00', source = pg_temp.fixed(source),
    descr = 'See out the old year with dinner, dancing, gifts and live hits from the 90s and 2000s.' where id = pg_temp.ev('22503212');

  ---------------------------------------------------------------- 4. Phone, hours, links or text of another business
  -- "Red" had the Cyprus Red Cross's phone and office hours, the Larnaca club had a laser-tag centre's.
  update public.venues set phone = null, hours = null, hours_lines = '{}', level = 'Opening hours not published', source = hand where id in ('red', 'live');
  update public.venues set name = '(Τρ)ελληνάδικο + Live' where id = 'live';
  -- A pub in Aglandjia with the text, links and hours of Indigo Bar in the north
  update public.venues set name = 'Indigo', bio = null, links = '[]'::jsonb, phone = null, hours = null, hours_lines = '{}', level = 'Opening hours not published', source = hand where id = 'indigo';
  -- The page of Katoi in Omodos under another name, with the phone and hours of a "Platia" 80 km away. Details from Katoi's own website.
  update public.venues set name = 'Katoi Restaurant & Special Events', kind = 'restaurant', area = 'Omodos (Linou Street)', phone = '+357 99 674444', website = 'https://www.omodosevents.com/',
    hours = '[[720, 960], null, [720, 960], [720, 960], [720, 960], [720, 960], [720, 960]]'::jsonb, hours_lines = array['Mon closed', 'Tue–Sun noon–4pm'],
    hours_note = 'Hours can change, so call first.', level = 'Opening hours published', source = hand where id = 'platia-bar-restaurant';
  -- A restaurant review from Athens, an Airbnb flat, and a demo copy of a directory
  update public.venues set website = null, source = hand where id in ('harry-s-kitchen', 'mythical-sands-bar', 'diner-on-air');
  -- A quarter's name in Turkish, given to places in different parts of town
  update public.venues set area = case id when 'the-duke-coffee-co' then 'Ayios Andreas' when 'souvlakia-lampros' then 'Ayios Andreas' when 'nicosia-municipal-theatre' then 'Museum Street'
      when 'pallas-theater' then 'Old town, Paphos Gate' when 'chateau-status-nomad' then 'Ledra Palace' when 'the-home-caf' then 'Ledra Palace, in the buffer zone' end
    where area = 'Karamanzade Mahallesi';
  get diagnostics n = row_count;
  if n <> 6 or exists (select 1 from public.venues where area is null and id in ('the-duke-coffee-co','souvlakia-lampros','nicosia-municipal-theatre','pallas-theater','chateau-status-nomad','the-home-caf'))
    then raise exception 'areas: % changed', n; end if;
  perform public.admin_remove_profile('venue', 'acrobat-bar', 'In the north, which the app doesn’t cover');
  perform public.admin_remove_profile('venue', 'de-irmenlik-ba-p-nar-restaurant', 'In the north, which the app doesn’t cover');
  perform public.admin_remove_profile('venue', 'phc-franchised-restaurants-public-ltd-me', 'The head office of a restaurant company, not a place to go out');

  ---------------------------------------------------------------- 5. Acts listed twice (the second of each pair was already off the list)
  perform public.admin_merge('act', 'act-andy-quiz-host', 'act-andy-quiz-host-the-sheep');
  select links, tags into own from public.acts where id = 'siobhan'; -- run by the act herself: what's on her page stays as she left it
  perform public.admin_merge('act', 'siobhan', 'act-emma-siobhan-emma-siobhan-williams');
  update public.acts set links = own.links, tags = own.tags where id = 'siobhan';

  ---------------------------------------------------------------- 6. What the duplicate check should know
  for r in select * from (values
    ('act', 'act-andy-quiz-host', 'act-andy-quiz-host-the-sheep', 'auto_merged', 'the same act, checked by hand 22 Dec 2026', 'act-andy-quiz-host', 'Andy (quiz host, The Sheep)'),
    ('act', 'act-emma-siobhan-emma-siobhan-williams', 'siobhan', 'auto_merged', 'the same act, checked by hand 22 Dec 2026', 'siobhan', 'Emma Siobhan (Emma Siobhan Williams)'),
    ('venue', 'ktima-camelot', 'ktima-camelot-stone-warehouse', 'not_dup', 'two parts of the same estate, checked by hand 22 Dec 2026', null, null),
    ('venue', 'faros-restaurant-latchi', 'molos-restaurant', 'not_dup', 'neighbours, checked by hand 22 Dec 2026', null, null),
    -- for the owner to decide
    ('venue', 'apple-restaurant-ayia-napa', 'joker-square-ayia-napa', 'pending', 'same Facebook page, phone and opening hours, 34 m apart: probably a new name', null, null),
    ('venue', 'cozy-cafe-lounge-bar', 'v461', 'pending', 'same phone number, 17 m apart', null, null),
    ('act', 'act-leo-romero', 'teddy', 'pending', 'same songs on the same night: third Saturday, 8pm at The Meeting Bar', null, null)
  ) v(kind, a, b, status, reason, kept, label) loop
    insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, src_a, src_b, src_pair, kept_id, dropped_label, decided_at)
    values (r.kind, least(r.a, r.b), greatest(r.a, r.b), case r.status when 'auto_merged' then 1 when 'pending' then 0.8 else 0 end, r.reason, r.status = 'auto_merged', r.status,
      case when r.status = 'pending' then public._dup_src(r.kind, least(r.a, r.b)) end, case when r.status = 'pending' then public._dup_src(r.kind, greatest(r.a, r.b)) end,
      'checked by hand', r.kept, r.label, case when r.status <> 'pending' then now() end)
    on conflict (kind, a_id, b_id) do nothing;
  end loop;
end $$;
drop function pg_temp.ev(text);
drop function pg_temp.fixed(text);
