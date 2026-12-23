-- 256 (23 Dec 2026): tidying up after the first day with two more event sites.

-- 0. Two gaps in the check for doubles:
--    * "Agros Christmas Village 2026" / "Agros Christmas Village 2026–2027": only the year is different, so it's one title.
--    * a show place with a Greek word for tavern or grill in its name ("Kreatofageio") has one room, like any other tavern.
do $$
declare d text; n text;
begin
  d := pg_get_functiondef('public._title_rel(text,text,text)'::regprocedure);
  n := replace(d, $a$  if s1 = s2 and s1 <> '' then return 'same'; end if;
$a$, $b$  if s1 = s2 and s1 <> '' then return 'same'; end if;
  -- only the year is different, or one leaves it out: "Agros Christmas Village 2026" / "Agros Christmas Village 2026–2027"
  m1 := public._sound(regexp_replace(t1, '\m20\d\d(\s*[-–/]\s*(20)?\d\d)?\M', ' ', 'g')); m2 := public._sound(regexp_replace(t2, '\m20\d\d(\s*[-–/]\s*(20)?\d\d)?\M', ' ', 'g'));
  if m1 = m2 and m1 <> '' then return 'same'; end if;
$b$);
  if n = d then raise exception '_title_rel changed shape'; end if;
  execute n;

  d := pg_get_functiondef('public._one_room(text)'::regprocedure);
  n := replace(d, $a$|bistro|caf[eé]|grill|curry)\M'$a$, $b$|bistro|caf[eé]|grill|curry|kreatofag[a-z]*|psistaria|mezedop[a-z]*|ouzeri|estiatorio|kafen[a-z]*|κρεατοφαγ[α-ωά-ώ]*|ψησταρ[α-ωά-ώ]*|μεζεδοπ[α-ωά-ώ]*|ουζερ[ίι]|εστιατ[όο]ρι[α-ωά-ώ]*|ταβ[έε]ρν[α-ωά-ώ]*|καφεν[α-ωά-ώ]*|καφ[έε]|μπαρ)\M'$b$);
  if n = d then raise exception '_one_room changed shape'; end if;
  execute n;
end $$;

-- 1. Where Muse left the name of the site out, people read "a public listing (listing_site)". Now they read the site's own name.
--    (tools/muse_json_import.py does the same for new shows; Cyprus Events Map is recognised by its web address as well.)
do $$
declare d text := pg_get_functiondef('public._src_group(text)'::regprocedure); n text;
begin
  n := replace(d, '%cyprus events map%', '%cyprus%events%map%');
  if n = d then raise exception '_src_group changed shape'; end if;
  execute n;
end $$;

update public.events e set source = case
    when h.host is null then 'a public listing'
    when e.source like '%(venue_site)' then 'a public listing (venue''s website)'
    when h.host ~ '(^|\.)(facebook|fb)\.com$' then 'a public listing (Facebook post)'
    when h.host ~ '(^|\.)instagram\.com$' then 'a public listing (Instagram post)'
    when h.host = 'cypruseventsmap.com' then 'a public listing (Cyprus Events Map)'
    else 'a public listing (' || h.host || ')' end
  from (select x.id, regexp_replace(lower(substring(x.source_url from '^https?://([^/?#:]+)')), '^(www|m|en|web)\.', '') host from public.events x
         where x.source in ('a public listing (listing_site)', 'a public listing (other)', 'a public listing (venue_site)')) h
 where h.id = e.id;

-- ... and without Muse's note to itself: "Facebook group post (poster stored locally)"
update public.events e set source = x.s || case when position('(' in x.s) > 0 and position(')' in x.s) = 0 then ')' else '' end
  from (select id, btrim(regexp_replace(source, '\s*\(poster stored[^()]*\)?', '', 'g')) s from public.events where source ~* 'poster stored') x
 where x.id = e.id;

-- 2. THOC's theatre was on the map under the name of its big hall only. Its New Stage is in the same building, and most of what's on this winter is there.
update public.venues set name = 'THOC Theatre',
       bio = 'Home of the Cyprus Theatre Organisation (THOC), with two halls: the Main Stage “Evis Gavrielides” (397 seats) and the New Stage “Nikos Charalambous”. Box office: 77772717.',
       source = 'public listings, corrected by the Cyprus Nights team 23 Dec 2026'
 where id = 'thoc-theatre-evis-gavrilides-hall' and claimed_by is null;

-- 3. Names that event sites use for places we have. Each was checked on the listing's own page.
insert into public.listing_place_answers (place_norm, venue_id, label, decided_at)
select public._place_norm(x.label), v.id, x.label, now()
  from (values
    ('Cyprus Theatre Organisation', 'thoc-theatre-evis-gavrilides-hall'),
    ('THOC New Stage “Nikos Charalambous”', 'thoc-theatre-evis-gavrilides-hall'),
    ('THOC Theatre — Evis Gavrilides Hall', 'thoc-theatre-evis-gavrilides-hall'),
    ('G. Lykourgos Municipal Theatre', 'georghios-lykourgos-municipal-theatre'),
    ('Dimotiko Theatro Sotiras', 'sotira-municipal-theatre'),
    ('Synergatismou 27', 'psi-foundation'),
    ('Kanari 22', 'maze-venue'),
    ('Cafe Mercedes & Belvedere', 'cafe-mercedes'),
    ('Sarah''s Jazz and Blues Club', 'sarah-jazz-club'),
    ('The Agora Hotel, NOVÉL Restaurant', 'nov-l-the-agora'),
    ('Tis Kakomoiras', 'tis-kakomoiras-kreatofageio'),
    ('Film Etc.', 'film-etc-creative-space'),
    ('City of Dreams (Grand Ballroom)', 'city-of-dreams-mediterranean'),
    ('Phinikoudes', 'finikoudes-promenade'),
    ('Central Square of Polis Chrysochous', 'central-square'),
    ('Polis Town Square', 'central-square'),
    ('Polis Square', 'central-square'),
    ('Kaouras Square', 'agros-village'),
    ('Agros Christmas Village', 'agros-village'),
    ('Fairytale Christmas Village Kalopanayiotis', 'kalopanagiotis-village'),
    ('Paramythoypoli Christoygennon', 'paramythoupoli')) x(label, venue)
  join public.venues v on v.id = x.venue
on conflict (place_norm) do nothing;

-- 4. One listing had a night of a play that is really in Limassol that evening (on tour); the right one is in the app already.
update public.listing_finds set status = 'skipped', decided_at = now()
 where ref = 'lima:5264:2027-01-08' and status = 'rejected' and place ~* '^cyprus theatre organisation';

-- 5. Four listings of a night we have already, compared by hand: one says "Film Etc.: DJ Sets and Drag Show Until Dawn" and gives no time, the other
--    "New Year's Eve at Film Etc. Creative Space", 20:00. The rules would have asked the owner about each.
update public.listing_finds f set status = 'duplicate', venue_id = x.venue, score = 1, decided_at = now()
  from (values ('letsgo:1535:2026-12-31', 'city-of-dreams-mediterranean', 'gala'), ('letsgo:1537:2026-12-31', 'film-etc-creative-space', 'film etc'),
               ('letsgo:1526:2026-12-31', 'tis-kakomoiras-kreatofageio', 'kakomoiras'), ('letsgo:2369:2026-12-27', 'sarah-jazz-club', 'pitsillou')) x(ref, venue, ours)
 where f.ref = x.ref and f.status = 'rejected'
   and exists (select 1 from public.events e where e.venue_id = x.venue and e.event_date = f.event_date and e.cancelled_at is null and e.title ~* x.ours);

-- 6. Nights whose place is written too loosely to match by rule, checked by hand: "Limassol Marina" is Marina Breeze, a bar in the marina,
--    and "Panagia Square" in Deryneia is where Christmas Strawberry Land is.
do $$
declare o record; got int; vid text;
begin
  for o in select f.* from public.listing_finds f
            where f.status = 'rejected' and f.event_date >= (now() at time zone 'Asia/Nicosia')::date
              and ((f.ref like 'letsgo:171:%' and f.title ~* 'marina breeze') or (f.ref like 'onradar:1147:%' and f.title ~* 'deryneia'))
            order by f.event_date loop
    vid := case when o.ref like 'letsgo:171:%' then 'marina-breeze-lounge-bar' else 'christmas-strawberry-land' end;
    continue when not exists (select 1 from public.venues v where v.id = vid);
    got := public._sched_save(vid, jsonb_build_array(jsonb_build_object('date', o.event_date, 'title', o.title, 'time', o.time_text, 'url', o.url, 'acts', o.acts)), true, o.source);
    update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = vid, score = 1, decided_at = now() where id = o.id;
  end loop;
end $$;

-- 7. The Grand Ballroom is a hall inside City of Dreams (its own website has the 2 January concert there), so the two are one place.
--    "Grand Ballroom" alone isn't kept as a name for it: other hotels have one too.
--    Dylan Moran plays Nicosia once, on 17 March 2027 (his own tour page and the ticket seller say so). The second date came from a listing.
do $$
declare e record; had boolean;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);
  if exists (select 1 from public.venues where id = 'grand-ballroom' and district = 'Limassol' and claimed_by is null)
     and exists (select 1 from public.venues where id = 'city-of-dreams-mediterranean') then
    had := exists (select 1 from public.listing_place_answers where place_norm = 'grand ballroom');
    perform public.admin_merge('venue', 'city-of-dreams-mediterranean', 'grand-ballroom');
    if not had then delete from public.listing_place_answers where place_norm = 'grand ballroom' and venue_id = 'city-of-dreams-mediterranean'; end if;
    update public.events set source = 'venue website', source_url = 'https://www.cityofdreamsmed.com.cy/en/entertainment/ali-al-deek-and-hussein-al-deek'
     where venue_id = 'city-of-dreams-mediterranean' and event_date = '2027-01-02' and title ~* 'al deek';
  end if;
  for e in select id from public.events where venue_id = 'nicosia-municipal-theatre' and event_date = '2027-03-27' and title ~* 'dylan moran' and cancelled_at is null loop
    perform public.admin_show_remove(e.id, 'other', 'Wrong date: his own tour page says 17 March 2027 only');
  end loop;
  perform set_config('request.jwt.claims', '', true);
end $$;
