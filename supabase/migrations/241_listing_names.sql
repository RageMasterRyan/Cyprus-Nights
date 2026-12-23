-- 241: a listing's place is recognised by its name, also when a street or town follows it
--
-- Event sites write "Markideio Theatre, Paphos, Andrea Geroudi 18, Paphos". The stored answers (the team's decisions and the
-- old names of merged places) were compared with that whole text only. So after 56 pairs of places became one each (237, 240),
-- an old name led nowhere as soon as an address came after it, and shows at places we do list were turned down.
--
-- 1. _place_answer(): the whole text first, as before; then the name in front of the street and town, whatever the punctuation,
--    unless the listing is clearly about another town.
-- 2. _venue_for_listing() uses it.
-- 3. _listing_save() looks again at a show it turned down once its place has an answer. A turned-down show used to be left
--    alone for good, so correcting a place never brought its shows back.
-- 4. Answers for the names event sites use for thirteen places we list. The turned-down shows there that we already have under
--    another title are marked as known; the others are added the way the daily check adds them.

create or replace function public._place_answer(p_place text, p_district text default null, out known boolean, out venue text)
language plpgsql stable set search_path to '' as $fn$
declare seg text[]; k text; a record; rest text; towns text[]; dn text := public._district_norm(p_district);
begin
  known := false;
  select x.venue_id into venue from public.listing_place_answers x where x.place_norm = public._place_norm(p_place);
  if found then known := true; return; end if;
  venue := null;
  select array_agg(btrim(u.x) order by u.o) into seg
    from unnest(string_to_array(left(coalesce(p_place, ''), 200), ',')) with ordinality u(x, o) where u.o <= 8;
  -- the longest name first: "ETHERS Rooftop, NYX Hotel" before "ETHERS Rooftop"
  for i in reverse least(3, coalesce(cardinality(seg), 0)) .. 1 loop
    k := public._sched_norm(array_to_string(seg[1:i], ' '));
    continue when length(k) < 5;
    for a in select x.venue_id, lower(v.district) vd from public.listing_place_answers x join public.venues v on v.id = x.venue_id
              where public._sched_norm(x.place_norm) = k order by x.decided_at desc loop
      rest := lower(array_to_string(seg[i + 1 : cardinality(seg)], ' '));
      towns := array(select distinct public._district_norm(m[1]) from regexp_matches(rest,
        '(nicosia|lefkosia|limassol|lemesos|larnaca|larnaka|paphos|pafos|ayia napa|agia napa|famagusta|ammochostos)', 'g') m);
      if dn is not null then towns := towns || dn; end if;
      if cardinality(towns) = 0 or a.vd = any (towns) then known := true; venue := a.venue_id; return; end if;
    end loop;
  end loop;
end $fn$;
revoke all on function public._place_answer(text, text) from public, anon, authenticated;
grant execute on function public._place_answer(text, text) to service_role;

do $do$
declare d text; n text;
begin
  d := pg_get_functiondef('public._venue_for_listing(text,double precision,double precision,text)'::regprocedure);
  n := replace(d, $a$  select * into ans from public.listing_place_answers where place_norm = public._place_norm(p_place);
  if found then
    if ans.venue_id is null then venue := null; score := 0; return; end if;
    venue := ans.venue_id; score := 1; sure := true; return;
  end if;$a$, $b$  select a.known, a.venue vid into ans from public._place_answer(p_place, p_district) a;
  if ans.known then
    if ans.vid is null then venue := null; score := 0; return; end if;
    venue := ans.vid; score := 1; sure := true; return;
  end if;$b$);
  if n = d then raise exception '_venue_for_listing changed shape'; end if;
  execute n;

  d := pg_get_functiondef('public._listing_save(text,jsonb)'::regprocedure);
  n := replace(d, $a$    -- Seen before. Only a left-out day that the event's own text now names ("sure") is looked at again.
    if old is not null and not (old = 'skipped' and coalesce((it->>'sure')::boolean, false)) then continue; end if;$a$,
$b$    -- Seen before. Looked at again only when the event's own text now names a day that was left out ("sure"), or when a show
    -- was turned down and its place has an answer by now (a merged place, or one the team linked).
    if old is not null and not (old = 'skipped' and coalesce((it->>'sure')::boolean, false))
       and not (old = 'rejected' and (select a.venue from public._place_answer(it->>'place', it->>'district') a) is not null) then continue; end if;$b$);
  if n = d then raise exception '_listing_save changed shape (1)'; end if;
  d := n;
  n := replace(d, $a$status = excluded.status, decided_at = now() where f.status = 'skipped';$a$,
                  $b$status = excluded.status, decided_at = now() where f.status in ('skipped', 'rejected');$b$);
  if n = d then raise exception '_listing_save changed shape (2)'; end if;
  execute n;
end $do$;

insert into public.listing_place_answers (place_norm, venue_id, label, decided_at)
select public._place_norm(x.name), x.vid, x.name, now()
  from (values
    ('Larnaca Municipal Theatre', 'georghios-lykourgos-municipal-theatre'),
    ('Markideio Theatre', 'markideio-theatre'),
    ('Monfik Venue – Event & Small Wedding Hall Limassol', 'monfik-venue'),
    ('ETKO Hangar', 'hangar'),
    ('Ayia Napa Marina', 'ayia-napa-marina'),
    ('Elysia Breeze All Day Lounge Bar', 'elysia-breeze'),
    ('Diamonds Show Bar', 'diamonds-show-bar'),
    ('MAZE Limassol', 'maze-venue'),
    ('MAZE, 22 Kanari Street', 'maze-venue'),
    ('Ravens Music Hall', 'ravens-music-hall'),
    ('Club Deep', 'club-deep'),
    ('360 Nicosia', '360-nicosia'),
    ('Picnic Social House', 'picnic'),
    ('Picnic + 1', 'picnic'),
    ('NAMMOS Limassol at Parklane', 'nammos-limassol')) x(name, vid)
  join public.venues v on v.id = x.vid
on conflict (place_norm) do nothing;

do $do$
declare o record; got int;
begin
  -- Already in our list under another title
  update public.listing_finds f set status = 'duplicate', venue_id = (select a.venue from public._place_answer(f.place, f.district) a), decided_at = now()
    from (values
      ('2026-12-23'::date, 'Fuzzy Colours Live'),
      ('2026-12-23', 'Festive Wreath Workshop'),
      ('2026-12-23', 'Taste of Christmas - Plateia'),
      ('2026-12-28', 'Christmas Around the Fire (Plateia)'),
      ('2026-12-23', 'The Marios Toumbas Trio Live'),
      ('2026-12-30', 'The Marios Toumbas Trio Live Jazz Night'),
      ('2026-12-24', 'SKY Novel Xmas Eve: Christmas Party in Nicosia'),
      ('2026-12-31', 'New Year club night with Pettis N and Apachee at DEEP'),
      ('2026-12-31', 'NYE at Diamonds Showbar: Cabaret & Countdown in Ayia Napa'),
      ('2026-12-31', '✨ NEW YEAR''S EVE 2027 | ELYSIA BREEZE – LIVE MUSIC, DINNER & DANCING ALL NIGHT 🥂'),
      ('2026-12-23', 'Paphos Municipality Christmas concert with the Paphos Music School'),
      ('2027-01-02', 'Mattia Saviolo at MAZE, Limassol, 2 January 2027'),
      ('2026-12-23', 'For You I Break Them: Christmas Night in Limassol'),
      ('2026-12-26', 'The Royal Christmas Ball in Limassol'),
      ('2027-01-02', '+TWO New Year''s Gala at Monfik'),
      ('2026-12-26', 'MS LEFKI at Picnic +1'),
      ('2027-01-02', 'Rotor Sports 002: DJ Deep & Socrates in Nicosia'),
      ('2027-01-02', 'Rotorsports Present DJ Deep & Socrates')) k(d, t)
   where f.status = 'rejected' and f.event_date = k.d and f.title = k.t
     and (select a.venue from public._place_answer(f.place, f.district) a) is not null;

  -- The rest at places with an answer: added the way the daily check does it
  for o in select f.*, a.venue vid from public.listing_finds f cross join lateral public._place_answer(f.place, f.district) a
            where f.status = 'rejected' and f.event_date >= (now() at time zone 'Asia/Nicosia')::date and a.venue is not null
            order by f.event_date loop
    got := public._sched_save(o.vid, jsonb_build_array(jsonb_build_object('date', o.event_date, 'title', o.title, 'time', o.time_text, 'url', o.url, 'acts', o.acts)), true, o.source);
    update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = o.vid, score = 1, decided_at = now() where id = o.id;
  end loop;
  -- the listing's own page gives the time its feed leaves out
  update public.events set time_text = '21:00–01:00' where venue_id = 'nammos-limassol' and event_date = '2026-12-31'
    and title = 'New Year gala with The Goldsingers at Parklane' and time_text = 'time not published';
end $do$;

-- A quick check of the rules themselves
do $do$
declare c record; got text;
begin
  for c in select * from (values
      ('Markideio Theatre, Paphos, Andrea Geroudi 18, Paphos', null, 'markideio-theatre'),
      ('Larnaca Municipal Theatre “G. Lykourgos”, Larnaca 6021', null, 'georghios-lykourgos-municipal-theatre'),
      ('SLLIP Club, Nicosia', 'nicosia', 's-ip'),
      ('SLLIP Club, Limassol', 'limassol', null),
      ('ETHERS Rooftop, NYX Hotel, Limassol', 'limassol', 'v1138'),
      ('Maze, Nicosia', 'nicosia', null),
      ('The Beach Bar, Larnaca', 'larnaca', null),
      ('Somewhere new, Paphos', 'paphos', null)) t(place, district, want) loop
    got := (select a.venue from public._place_answer(c.place, c.district) a);
    if got is distinct from c.want and exists (select 1 from public.venues where id = 's-ip') then
      raise exception 'place answer for "%" is %, should be %', c.place, coalesce(got, 'none'), coalesce(c.want, 'none');
    end if;
  end loop;
end $do$;
