-- 234 (22 Dec 2026): places in the wrong district, pinned in the wrong spot, or showing another place's details.
-- "corrected by the Cyprus Nights team" in the source keeps the old spreadsheets from putting the mistakes back.

-- Pinned in Nicosia (Agios Dimitrios is a quarter of Strovolos) but filed under Limassol
update public.venues set district = 'Nicosia', source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where claimed_by is null and district = 'Limassol' and id = any (array['moma-italian-gourmet-street-food','texas-smokehouse','holy-shot-express','nebia-espresso-boutique',
   'souvlaki-sthn-pitta-mas','pizza-mine-aglatzia','caffe-vero-armenias','zeen-lebanese-sweets','loca-cafe','folia-cafe','armenaki','kawacom-s-ifigenias','lala-cafe']);
-- Kakopetria and Kalopanagiotis go with the rest of Troodos (Limassol), and Giannou Kranidioti Street is in Limassol
update public.venues set district = 'Limassol', source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where claimed_by is null and id = any (array['corner-mill-cafe-and-bar','kakopetria','kakopetria-village','kalopanagiotis-village','medieval-bridge-kalopanagiotis','11-giannou-kranidioti-street-4534-limass']);
update public.venues set district = 'Larnaca', source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026' where id = 'lefkara-historic-center' and claimed_by is null;

-- Wrong or missing pins
update public.venues v set lat = t.la, lng = t.ln, area = t.a, source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
  from (values
    ('kohili-beach-bar', 34.894478, 32.323414, 'Peyia (Cap St Georges resort, Kafizis beach)'),               -- was near Protaras, 150 km away
    ('ouranos-lounge-bar', 34.7552807, 32.4174452, 'Kato Paphos (Annabelle Hotel rooftop, 10 Poseidonos Ave)'), -- was in the old town
    ('kiklos-mousiki', 34.6740161, 33.0416465, 'Irinis 90, Limassol'),                                         -- was in Paramytha
    ('nov-l-the-agora', 34.8665334, 33.3067529, 'Pano Lefkara (25 Timiou Stavrou)'),
    ('savino-live', 34.9120691, 33.6373530, 'Watkins Street, Laiki Geitonia')
  ) t(id, la, ln, a) where v.id = t.id and v.claimed_by is null;

-- Another place's links, phone or picture
update public.venues set links = '["https://www.facebook.com/kohilibeachloungebar/"]' where id = 'kohili-beach-bar' and claimed_by is null;
update public.venues set links = '[]' where id = 'ouranos-lounge-bar' and claimed_by is null;                  -- were Benjamin Lounge's
update public.venues set website = null, links = '["https://m.facebook.com/bellsbarprotaras/"]', source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where id = 'bell-s-cocktail-bar' and claimed_by is null;                                                      -- were Waves Cocktail Bar's
update public.venues set links = '[]', bio = null, source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where id = 'the-belfry-larnaca' and claimed_by is null;                                                       -- were The Brewery's
update public.venues set website = null, source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where id = 'corallo-restaurant' and website like '%andriacoralbay%' and claimed_by is null;                   -- was Andria's
update public.venues set website = 'https://musichall.cy/', links = '["https://www.facebook.com/376374912229648","https://www.instagram.com/music_hall_limassol"]',
       area = 'Germasogeia (Georgiou A’ 89A)', source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where id = 'music-hall-limassol' and claimed_by is null;
-- Red Square had the details of the Square Bar, a few streets away
update public.venues s set name = 'The Square Bar', website = 'https://squarebar-ayianapa.com/', links = '["https://www.facebook.com/squarebarayianapa/","https://www.instagram.com/squarebarayianapa/"]',
       hours = r.hours, hours_lines = r.hours_lines, pic_url = r.pic_url, source = r.source
  from public.venues r where s.id = 'square-pub' and r.id = 'v49' and r.website like '%squarebar%' and s.claimed_by is null and r.claimed_by is null;
update public.venues set phone = '+357 23 721556', website = null, links = '["https://www.facebook.com/redsquarenapa/"]', bio = 'Russian-themed dance bar in the centre of Ayia Napa.',
       tags = array['cocktails','dancing'], hours = null, hours_lines = '{}', level = 'Opening hours not published', pic_url = null, area = 'Ayia Napa',
       source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026'
 where id = 'v49' and website like '%squarebar%' and claimed_by is null;

-- Where they are, in words
update public.venues v set area = t.a from (values ('jubilee-hotel-troodos', 'Troodos'), ('pendeli-resort', 'Pano Platres'), ('the-bay-tree-bar-pissouri', 'Pissouri Bay')) t(id, a)
 where v.id = t.id and v.claimed_by is null and v.area = 'Limassol';
update public.venues set name = 'Hangar ETKO', source = 'public listings, corrected by the Cyprus Nights team 22 Dec 2026' where id = 'hangar' and claimed_by is null;
-- 180 or so places had their own name again as the area, so it was printed twice; the app then says "Nicosia district"
update public.venues set area = null where claimed_by is null and public._sched_norm(name) <> '' and public._sched_norm(area) = public._sched_norm(name);
