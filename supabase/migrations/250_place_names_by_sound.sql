-- 250: which of our places does a public listing mean? Names are compared by how they sound, word by word, in any alphabet:
--   "Δημοτικό Θέατρο Λευκωσίας" is Nicosia Municipal Theatre, "Kafeneio Prozac" is Prozak Kafeneio, "Παλλαία Ελιά" is Palea Elia.
-- A match is "sure" (the show is added without asking) only when
--   * the name is the same, no second place here could be meant, and nothing speaks against it: not the town, not the site's own
--     map pin, not the kind of place (a square isn't a hotel); or
--   * the pin is on our place and one name is the other with a word more ("Hangar" / "Hangar ETKO").
-- Names of villages and areas ("Alona", "Mesa Geitonia") are never a place by themselves. Short names (Kesh, Poly) need the town.
-- Everything else stays unsure, as before. tests/places.sql holds real names with the right answer: run it after changing this.
-- After changing _sound, _place_word or the lists, the stored names must be made again:
--   alter table public.venues alter column name_keys set expression as (public._place_keys(name) || public._place_keys(public._place_no_area(name))), alter column name_fulls set expression as (public._place_fulls(name));

do $do$
declare g jsonb := '{}'; k text; v text; s text; r record;
begin
  -- common words of place names, whatever language they're in: the first word stands for all of them
  for r in select regexp_split_to_array(btrim(l), '\s+') w from regexp_split_to_table($w$
    theatre theater theatro teatro θέατρο θεάτρου θέατρον театр
    amphitheatre amphitheater αμφιθέατρο amfitheatro
    municipal municipality δημοτικό δημοτικού δημοτική dimotiko dimotikou dimotiki δήμος δήμου dimos dimou
    square plateia platia πλατεία πλατείας plaza piazza площадь
    hotel hotels ξενοδοχείο ξενοδοχείου xenodocheio xenodochio отель
    village χωριό χωριού chorio horio community κοινότητα κοινότητας koinotita
    taverna tavern taverns tavernas ταβέρνα ταβερνάκι tavernaki tavernio
    restaurant restaurants resto restobar restorant εστιατόριο estiatorio ресторан
    cafe caffe coffee kafe kafes καφέ καφές kafeneio kafenio kafeneion καφενείο καφενείον cafeteria kafeteria καφετέρια coffeeshop кафе
    bar bars μπαρ pub pubs παμπ taproom taphouse barroom бар
    club clubs κλαμπ nightclub nightclubs клуб
    music musical μουσική μουσικό μουσικής mousiki mousiko
    stage σκηνή skini skene stages
    centre center κέντρο κέντρον kentro kentron
    cultural culture πολιτιστικό πολιτιστικός politistiko politistikos
    hall halls αίθουσα aithousa ethousa ballroom
    park πάρκο parko
    church εκκλησία ekklisia ναός naos cathedral monastery
    school σχολείο scholeio sxoleio schools
    museum μουσείο mouseio
    stadium στάδιο stadio
    arena athletic athletics αθλητικό athlitiko
    beach παραλία paralia
    winery wineries οινοποιείο oinopoieio oinopoiio
    street str οδός odos
    avenue ave av λεωφόρος leoforos
    garden gardens κήπος κήποι kipos kipoi
    saint st ag agios agia ayios ayia άγιος αγία αγίου αγίας agiou agias ayiou ayias agioi ayioi άγιοι
    limassol lemesos lemesou lemeso λεμεσός λεμεσού λεμεσό лимассол
    nicosia lefkosia lefkosias λευκωσία λευκωσίας никосия
    larnaca larnaka larnakas λάρνακα λάρνακας ларнака
    paphos pafos pafou πάφος πάφου πάφο пафос
    protaras πρωταράς πρωταρά
    paralimni paralimniou παραλίμνι παραλιμνίου
    famagusta ammochostos ammochostou αμμόχωστος αμμοχώστου
    cyprus kypros kyprou κύπρος κύπρου κύπρο кипр
    strovolos strovolou στρόβολος στροβόλου
    latsia latsion λατσιά λατσιών
    aglantzia aglantzias aglandjia αγλαντζιά αγλαντζιάς
    lakatamia lakatameia lakatamias λακατάμια λακατάμιας
    germasogeia yermasoyia yermasogeia germasogia γερμασόγεια γερμασόγειας
    sotira sotiras σωτήρα σωτήρας
    ypsonas ypsona ύψωνας ύψωνα
    aradippou αραδίππου
  $w$, '\n') l where btrim(l) <> '' loop
    k := public._sound(r.w[1]);
    foreach v in array r.w[2:] loop s := public._sound(v); if s <> k and s <> '' then g := g || jsonb_build_object(s, k); end if; end loop;
  end loop;
  execute format('create or replace function public._place_word(w text) returns text language sql immutable parallel safe set search_path to '''' as $f$ select replace(coalesce(%L::jsonb->>w, w), ''x'', ''ks'') $f$', g);
end $do$;

-- Word lists, in the same spelling:
--   loose  words a listing adds or leaves out as it likes ("Savino live music venue")
--   kinds  words that say what sort of place it is; a few are "hard": a listing's square is not our hotel
--   towns  compared separately
--   areas  villages and parts of town: not a place by themselves
do $do$
declare loose text[]; kinds text[]; hard text[]; towns text[]; areas text[];
begin
  select array_agg(distinct public._place_word(s) order by public._place_word(s)) into loose from regexp_split_to_table($w$
    bar club night lounge cafe restaurant taverna bistro brasserie grill venue events event space live music stage all day dinner lunch brunch party parties show shows
    weddings wedding small catering cocktail cocktails drinks food kitchen gastropub gastrobar eatery experience social sports resto bufet snack rooftop terrace garden $w$, '\s+') x, regexp_split_to_table(public._sound(x), ' ') s where s <> '';
  select array_agg(distinct public._place_word(s) order by public._place_word(s)) into kinds from regexp_split_to_table($w$
    beach hotel resort spa theatre amphitheatre hall square village winery brewery steakhouse steak house centre cultural municipal arena stadium park museum
    mall church school street avenue central main marina port harbour castle library university college pool pier shop $w$, '\s+') x, regexp_split_to_table(public._sound(x), ' ') s where s <> '';
  select array_agg(distinct public._place_word(s) order by public._place_word(s)) into hard from regexp_split_to_table($w$
    theatre amphitheatre square hotel resort village church school park stadium arena museum mall beach street avenue winery library university college castle marina port harbour $w$, '\s+') x, regexp_split_to_table(public._sound(x), ' ') s where s <> '';
  select array_agg(distinct public._place_word(s) order by public._place_word(s)) into towns from regexp_split_to_table('limassol nicosia larnaca paphos aianapa protaras paralimni famagusta cyprus district', '\s+') x, regexp_split_to_table(public._sound(x), ' ') s;
  select array_agg(distinct a order by a) into areas from (select unnest(array[a, replace(a, 'x', 'ks')]) a from (
    select public._sound(split_part(x, ',', 1)) a from (
      select area x from public.venues where area !~ '[0-9(]'
      union all select regexp_split_to_table($w$alona, agros, omodos, platres, pano platres, kato platres, kyperounta, lofou, vouni, statos, statos agios fotios, kalopanagiotis, kalopanayiotis, kakopetria, galata, prodromos, pedoulas, moutoullas, oikos, lefkara, pano lefkara, kato lefkara,
        lania, laneia, silikou, koilani, kilani, arsos, malia, vasa, vasa koilaniou, pissouri, peyia, pegeia, polis, polis chrysochous, latchi, latsi, drouseia, droushia, kathikas, ineia, inia, arodes, pano arodes, kato arodes, salamiou, panagia, pano panagia, kannaviou, choulou, lemona, tsada,
        letymbou, polemi, stroumbi, psathi, fyti, simou, goudi, argaka, pomos, kato pyrgos, trachonas, temvria, evrychou, astromeritis, peristerona, akaki, kokkinotrimithia, paliometocho, dali, nisou, pera chorio, lympia, alambra, mosfiloti, kornos, psevdas, kiti, pervolia, tersefanou,
        zygi, mari, maroni, psematismenos, kalavasos, tochni, choirokoitia, skarinou, lageia, lagia, vavatsinia, agioi vavatsinias, ora, melini, odou, avgorou, frenaros, liopetri, sotira, xylofagou, ormideia, achna, dasaki achnas, deryneia, acheritou, troodos, episkopi, erimi, kolossi, akrotiri,
        germasogeia, agios tychonas, mouttagiaka, parekklisia, pyrgos, moni, kapparis, pernera, cape greco, ayia thekla, coral bay, tala, tremithousa, mesogi, chloraka, emba, lemba, kissonerga, yeroskipou, geroskipou, timi, mandria, kouklia, mackenzie, finikoudes, dhekelia, oroklini, voroklini, pyla,
        livadia, aradippou, engomi, egkomi, strovolos, latsia, geri, lakatamia, aglantzia, kaimakli, pallouriotissa, ledra, old town, old port, city centre, town centre, seafront, promenade$w$, ',\s*')) q(x)) y) z where length(a) >= 3;
  execute format('create or replace function public._place_loose() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', loose);
  execute format('create or replace function public._place_kinds() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', kinds);
  execute format('create or replace function public._place_hard() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', hard);
  execute format('create or replace function public._place_towns() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', towns);
  execute format('create or replace function public._place_areas() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', areas);
end $do$;

-- a name's words, in order, in the rough spelling
create or replace function public._place_words(t text) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select coalesce(array_agg(public._place_word(w) order by n), '{}')
    from regexp_split_to_table(regexp_replace(regexp_replace(public._sound(replace(coalesce(t, ''), '&', ' ')), '\magia napa\M', 'eanapa', 'g'), '\m(nigt|nihter) klub\M', 'klub', 'g'), ' ') with ordinality x(w, n)
   where w <> '' and w not in ('te', 'ad', 'of', 'bi', 'at', 'in', 'on', 'ke', 'tu', 'tis', 'ton', 'to', 'i', 'o', 'for')
$f$;

-- The names a place goes by: "Island Restaurant / Galini by Island (all-day Bar)" has two, "Ταβέρνα Φίλιππος - Philippos tavern" too.
-- What stands behind a comma, in brackets or is a hotel around it isn't its name ("Amaracus, Minthis Resort" is Amaracus).
create or replace function public._place_names(t text) returns text[] language plpgsql immutable parallel safe set search_path to '' as $f$
declare p text; h text[]; r text[] := '{}';
begin
  for p in select btrim(q) from regexp_split_to_table(btrim(regexp_replace(split_part(coalesce(t, ''), ',', 1), '\s*[(\[][^)\]]*[)\]]?\s*', ' ', 'g')), '\s*[/|]\s+|\s+[/|]\s*') q loop
    continue when p = '';
    if p !~ '\s[–—-]\s' then r := r || p; continue; end if;
    h := regexp_match(p, '^(.*?)\s+[–—-]\s+(.*)$');
    if p !~* '\s[–—-]\s.*\m(hotel|resort|mall|spa)\M' then r := r || p; end if;
    r := r || btrim(h[1]);
    -- the second half is a second name only when it's the name in the other alphabet
    if (h[1] ~ '[α-ωΑ-Ω]') <> (h[2] ~ '[α-ωΑ-Ω]') then r := r || btrim(h[2]); end if;
  end loop;
  return array_remove(r, '');
end $f$;

-- the words that make a name this place's own, sorted; '' when there are none ("The Bar", "Music Hall Limassol")
create or replace function public._place_key(t text) returns text language plpgsql immutable parallel safe set search_path to '' as $f$
declare w text[] := public._place_words(t);
begin
  return coalesce((select string_agg(distinct x, ' ' order by x) from unnest(w) x where length(x) > 1 and x <> all (public._place_loose()) and x <> all (public._place_kinds()) and x <> all (public._place_towns())), '');
end $f$;
-- all its words but the town, sorted
create or replace function public._place_full(t text) returns text language plpgsql immutable parallel safe set search_path to '' as $f$
declare w text[] := public._place_words(t);
begin
  return coalesce((select string_agg(distinct x, ' ' order by x) from unnest(w) x where x <> all (public._place_towns())), '');
end $f$;
-- For each name its key, and the name written together: "Rock Star Climbing" / "Rockstar Climbing", "The Grand Resort" / "The GrandResort"
create or replace function public._place_keys(t text) returns text[] language plpgsql immutable parallel safe set search_path to '' as $f$
declare p text; w text[]; k text; r text[] := '{}';
begin
  foreach p in array public._place_names(t) loop
    w := public._place_words(p);
    k := (select string_agg(distinct x, ' ' order by x) from unnest(w) x where length(x) > 1 and x <> all (public._place_loose()) and x <> all (public._place_kinds()) and x <> all (public._place_towns()));
    continue when k is null;
    if k <> all (r) then r := r || k; end if;
    k := '=' || (select string_agg(x, '' order by n) from unnest(w) with ordinality y(x, n) where x <> all (public._place_towns()));
    if k <> all (r) then r := r || k; end if;
  end loop;
  return r;
end $f$;
create or replace function public._place_fulls(t text) returns text[] language plpgsql immutable parallel safe set search_path to '' as $f$
declare p text; k text; r text[] := '{}';
begin
  foreach p in array public._place_names(t) || coalesce(t, '') loop
    k := public._place_full(p);
    if k <> '' and k <> all (r) then r := r || k; end if;
  end loop;
  return r;
end $f$;
-- a name without the part of town at its end: "Jubilee Hotel Troodos" is Jubilee Hotel, and a cafe with two branches has the same key twice
create or replace function public._place_no_area(t text) returns text language plpgsql immutable parallel safe set search_path to '' as $f$
declare s text := public._sound((public._place_names(t))[1]); a text;
begin
  if s is null or position(' ' in s) = 0 then return ''; end if;
  select x into a from unnest(public._place_areas()) x where right(s, length(x) + 1) = ' ' || x order by length(x) desc limit 1;
  return coalesce(left(s, length(s) - length(a) - 1), '');
end $f$;

create or replace function public._place_word_same(a text, b text) returns boolean language sql immutable parallel safe set search_path to '' as $f$
  select a = b or (length(a) >= 5 and length(b) >= 5 and a !~ '\d' and b !~ '\d' and (a || 's' = b or b || 's' = a
    or (extensions.levenshtein_less_equal(left(a, 60), left(b, 60), 2) <= case when least(length(a), length(b)) >= 11 then 2 else 1 end
        and (least(length(a), length(b)) >= 8 or translate(a, 'aeiou', '') = translate(b, 'aeiou', '')))))
$f$;
create or replace function public._place_key_same(a text, b text) returns boolean language sql immutable parallel safe set search_path to '' as $f$
  select a = b or (left(a, 1) = '=') = (left(b, 1) = '=') and case when left(a, 1) = '='
      then least(length(a), length(b)) >= 9 and extensions.levenshtein_less_equal(left(a, 80), left(b, 80), 1) <= 1
      else cardinality(string_to_array(a, ' ')) = cardinality(string_to_array(b, ' '))
       and not exists (select 1 from unnest(string_to_array(a, ' ')) x where not exists (select 1 from unnest(string_to_array(b, ' ')) y where public._place_word_same(x, y)))
       and not exists (select 1 from unnest(string_to_array(b, ' ')) y where not exists (select 1 from unnest(string_to_array(a, ' ')) x where public._place_word_same(x, y))) end
$f$;

alter table public.venues
  add column if not exists name_keys text[] generated always as (public._place_keys(name) || public._place_keys(public._place_no_area(name))) stored,
  add column if not exists name_fulls text[] generated always as (public._place_fulls(name)) stored;

-- the two triggers that compare a place before and after a change leave the new columns out, like name_core
do $do$
declare d text;
begin
  d := pg_get_functiondef('public._admin_edit_log()'::regprocedure);
  if position('name_keys' in d) = 0 then
    d := replace(d, '''name_core_full'', ''hours_changed_at''', '''name_core_full'', ''name_keys'', ''name_fulls'', ''hours_changed_at''');
    if position('name_keys' in d) = 0 then raise exception '_admin_edit_log changed shape'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('public._catalog_touch()'::regprocedure);
  if position('name_keys' in d) = 0 then
    d := replace(d, ' - ''name_core_full''', ' - ''name_core_full'' - ''name_keys'' - ''name_fulls''');
    if position('name_keys' in d) = 0 then raise exception '_catalog_touch changed shape'; end if;
    execute d;
  end if;
end $do$;

-- the kind words in a name: {hall} for "Pavilion Hall", {} for "Kesh"
create or replace function public._place_kind_words(t text) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select coalesce(array_agg(distinct w), '{}') from unnest(public._place_words((public._place_names(t))[1])) w where w = any (public._place_kinds())
$f$;
create or replace function public._place_town_words(t text) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select coalesce(array_agg(distinct d), '{}') from (select case w when 'limasol' then 'limassol' when 'nikosia' then 'nicosia' when 'larnaka' then 'larnaca' when 'pafos' then 'paphos'
      when 'eanapa' then 'ayia napa' when 'protaras' then 'ayia napa' when 'paralimni' then 'ayia napa' when 'famagusta' then 'ayia napa' end d from unnest(public._place_words(t)) w) q where d is not null
$f$;

-- the team said this isn't a place for the app, whether it's written exactly the same or a little differently
create or replace function public._place_said_no(p_place text) returns boolean language sql stable set search_path to '' as $f$
  select exists (select 1 from public.listing_place_answers a where a.venue_id is null and (a.place_norm = public._place_norm(p_place)
    or (length(a.place_norm) >= 10 and public._place_full(split_part(a.place_norm, ',', 1)) = public._place_full(split_part(coalesce(p_place, ''), ',', 1)))))
$f$;

-- a pin that isn't in Cyprus: a tour's London night, for example (0, 0 only means "not known")
create or replace function public._pin_abroad(p_lat double precision, p_lng double precision) returns boolean language sql immutable parallel safe set search_path to '' as $f$
  select coalesce((p_lat <> 0 or p_lng <> 0) and (p_lat not between 34.4 and 35.8 or p_lng not between 32.1 and 34.8), false)
$f$;

create or replace function public._venue_for_listing(p_place text, p_lat double precision, p_lng double precision, p_district text default null, out venue text, out score real, out sure boolean)
returns record language plpgsql stable set search_path to '' as $function$
declare
  pl text := lower(coalesce(p_place, '')); ans record; r record; c record; hint text; dn text := public._district_norm(p_district); tw text[];
  seg text[]; p1 text; nm text[]; ks text[]; fs text[]; kw text[]; hw text[]; hk text[]; kc text[]; box text; ids text[]; generic boolean; is_area boolean; long_name boolean; in_village boolean; ok boolean;
begin
  sure := false; score := 0;
  if public._pin_abroad(p_lat, p_lng) then return; end if;
  if p_lat = 0 and p_lng = 0 then p_lat := null; p_lng := null; end if;
  select a.known, a.venue vid into ans from public._place_answer(p_place, p_district) a;
  if ans.known then
    if ans.vid is null then return; end if;
    venue := ans.vid; score := 1; sure := true; return;
  end if;

  seg := array(select btrim(u.x) from unnest(string_to_array(left(coalesce(p_place, ''), 200), ',')) with ordinality u(x, o) where u.o <= 8 order by u.o);
  p1 := coalesce(seg[1], '');
  if public._place_said_no(p_place) then return; end if;
  if dn is null then
    tw := public._place_town_words(array_to_string(seg[2:], ' '));
    if cardinality(tw) = 0 then tw := public._place_town_words(p1); end if;
    if cardinality(tw) = 1 then dn := tw[1]; end if;
  end if;
  -- "Novel at The Agora Hotel" is Novel, "Zero Hour by Amnesia" may be listed as Zero Hour
  nm := array[p1] || case when p1 ~* '\s(at|by)\s|\s*@\s*' then array[btrim(regexp_replace(p1, '(\s+(at|by)\s+|\s*@\s*).*$', '', 'i'))] else '{}' end;
  select array_agg(distinct k) into ks from unnest(nm) x, unnest(public._place_keys(x)) k;
  select array_agg(distinct k) into fs from unnest(nm) x, unnest(public._place_fulls(x)) k;
  ks := coalesce(ks, '{}'); fs := coalesce(fs, '{}'); kw := public._place_kind_words(p1);
  hw := array(select w from unnest(kw) w where w = any (public._place_hard()));
  generic := cardinality(ks) = 0;
  is_area := public._sound(p1) = any (public._place_areas()) or exists (select 1 from unnest(ks) k where k = any (public._place_areas()));
  long_name := exists (select 1 from unnest(ks) k where position(' ' in k) > 0 or length(replace(k, '=', '')) >= 5);

  -- the places with this name; when there's none, those spelled nearly the same
  if generic then select array_agg(v.id) into ids from public.venues v where v.name_fulls && fs;
  else
    select array_agg(v.id) into ids from public.venues v where v.name_keys && ks and not coalesce(v.test_only, false) and not coalesce(v.hidden, false);
    if ids is null then
      select array_agg(distinct x.id) into ids from (select v.id, a, b from public.venues v cross join lateral unnest(v.name_keys) a cross join unnest(ks) b
        where length(a) >= 5 and length(b) >= 5 and abs(length(a) - length(b)) <= 2 and extensions.levenshtein_less_equal(left(a, 80), left(b, 80), 2) <= 2) x where public._place_key_same(x.a, x.b);
    end if;
  end if;

  for c in
    with m as (
      select v.id, v.name, lower(v.district) vd, v.kind, v.name_fulls && fs as full_same, public._sound(v.name) = public._sound(p1) as spelled, public._sound(v.name) = public._sound(p1) or public._place_full(v.name) = public._place_full(p1) as whole,
             v.name_keys && array(select k from unnest(ks) k where left(k, 1) = '=') as together,
             exists (select 1 from unnest(v.name_fulls) k where k = any (fs) and position(' ' in k) > 0) full_two, exists (select 1 from unnest(v.name_keys) k where k = any (ks) and position(' ' in k) > 0) key_two,
             -- "Megaro Xylofagou", filed under Ayia Napa: the village is in its name, and that's where ours is
             coalesce(lower(v.district) <> dn and public._place_words(v.area) <@ public._place_words(p_place) and not public._place_words(v.area) <@ public._place_towns()
               and not exists (select 1 from public.venues o where o.area = v.area and o.district <> v.district), false) in_area,
             case when p_lat is null or p_lng is null or v.lat is null then null else public._venue_dist(v.id, v.lat, v.lng, p_lat, p_lng) end dist,
             public._place_kind_words(v.name) kinds
        from public.venues v
       where v.id = any (ids) and not coalesce(v.test_only, false) and not coalesce(v.hidden, false)),
    t as (select m.*, whole or together as exact, dist is not null and dist <= 300 near, dn is null or vd = dn or in_area town_ok,
                 cardinality(array(select unnest(kinds) intersect select unnest(kw))) both_kinds from m)
    , u as (select t.*, (case when whole then 32 when together then 16 when full_same then 8 else 0 end) + both_kinds fit from t)
    select u.*, count(*) over () n_all, count(*) filter (where town_ok) over () n_town, count(*) filter (where exact) over () n_exact, count(*) filter (where full_same) over () n_full, count(*) filter (where spelled) over () n_spelled, min(vd) over () = max(vd) over () one_town, count(*) filter (where near) over () n_near,
           max(fit) filter (where town_ok) over () top_town, max(fit) filter (where near) over () top_near,
           count(*) filter (where near) over (partition by fit) n_near_fit, count(*) filter (where town_ok) over (partition by fit) n_town_fit
      from u order by near desc, case when near or town_ok then fit end desc nulls last, dist nulls first, id
  loop
    hk := array(select w from unnest(c.kinds) w where w = any (public._place_hard()));
    -- the main square of a village is where that village's nights are
    in_village := is_area and c.kind = 'event_venue' and cardinality(hw) > 0 and cardinality(hk) > 0 and hw || hk <@ public._place_words('village square');
    if c.near then
      ok := (c.town_ok or c.dist <= 100)
        and (not is_area or c.full_same or c.dist <= 100 or in_village)
        and (hw && hk or cardinality(hw) = 0 or cardinality(hk) = 0 or c.dist <= 60)
        and (c.n_near = 1 or (c.fit > 0 and c.n_near_fit = 1));
    elsif c.dist is not null then
      -- Their pin is somewhere else. That's another branch, unless there's only one: these sites guess pins from the address, kilometres off,
      -- and one gives every municipal theatre the same pin.
      ok := c.town_ok and dn is not null
        and ((c.full_two and c.dist <= 10000 and ((c.spelled and c.n_spelled = 1 and (not is_area or cardinality(kw) > 0)) or (not generic and not is_area and c.n_full = 1 and (c.n_town = 1 or c.whole))))
          or (c.key_two and c.n_all = 1 and c.dist <= 1500 and not is_area and (hw && hk or cardinality(hw) = 0 or cardinality(hk) = 0))
          or (c.full_two and c.n_all = 1 and c.kinds && array(select public._place_word(public._sound(x)) from unnest(array['theatre', 'amphitheatre', 'hall', 'arena', 'stadium', 'museum']) x)));
    else
      ok := c.town_ok and (dn is not null or c.n_all = 1 or (c.exact and c.n_exact = 1 and c.one_town))
        and (c.n_town = 1 or (c.fit >= 8 and c.n_town_fit = 1))
        and case when generic then c.exact and (dn is not null or public._sound(c.name) = public._sound(p1)) and length(fs[1]) >= 3
                 when is_area then (c.full_same and cardinality(kw) > 0) or in_village
                 else (long_name or (dn is not null and (c.full_same or c.n_all = 1))) and (c.exact or hw <@ hk) end;
    end if;
    if ok then
      venue := c.id; score := 1; sure := true;
      -- "Minthis Resort, Amaracus Restaurant": the place inside it, when we have that one too
      if cardinality(seg) >= 2 and not generic then
        select v.id into hint from public.venues v
         where v.id <> c.id and not coalesce(v.test_only, false) and not coalesce(v.hidden, false) and v.name_keys && (public._place_keys(seg[2]) || public._place_keys(seg[3]))
           and not v.name_keys && ks and string_to_array(public._place_key(p1), ' ') <@ string_to_array(public._place_full(v.name), ' ') limit 1;
        venue := coalesce(hint, venue);
      end if;
      return;
    end if;
    hint := c.id; exit;
  end loop;

  -- "Pente Efkaliptoi Mezedopoleio, Limassol, 5 Eucalyptus": a later part is one of our places by name, and the pin is on it.
  if p_lat is not null and p_lng is not null and cardinality(seg) >= 2 then
    select array_agg(distinct v.id) into ids from unnest(seg[2:]) x, public.venues v
     where public._place_key(x) <> '' and public._sound(x) <> all (public._place_areas()) and not public._place_words(x) && public._place_words('street avenue square beach port marina village park harbour')
       and v.name_fulls && public._place_fulls(x) and v.lat is not null and not coalesce(v.test_only, false) and not coalesce(v.hidden, false) and public._venue_dist(v.id, v.lat, v.lng, p_lat, p_lng) <= 100;
    if cardinality(ids) = 1 then venue := ids[1]; score := 0.9; sure := true; return; end if;
  end if;

  -- The pin is on one of our places, and one name is the other with a word more: "Hangar" / "Hangar ETKO".
  if p_lat is not null and p_lng is not null and not generic and not is_area then
    for c in
      select v.id, count(*) over () n
        from public.venues v, lateral (select k from unnest(v.name_keys) k where left(k, 1) <> '=') vk, lateral (select k from unnest(ks) k where left(k, 1) <> '=') lk
       where v.lat between p_lat - 0.0008 and p_lat + 0.0008 and v.lng between p_lng - 0.001 and p_lng + 0.001
         and not coalesce(v.test_only, false) and not coalesce(v.hidden, false)
         and public._venue_dist(v.id, v.lat, v.lng, p_lat, p_lng) <= 60
         and (string_to_array(vk.k, ' ') <@ string_to_array(lk.k, ' ') or string_to_array(lk.k, ' ') <@ string_to_array(vk.k, ' '))
         and exists (select 1 from unnest(string_to_array(vk.k, ' ')) w where w = any (string_to_array(lk.k, ' ')) and length(w) >= 4 and w <> all (public._place_areas()))
         and (cardinality(hw) = 0 or hw && public._place_kind_words(v.name) or not public._place_kind_words(v.name) && public._place_hard())
       limit 2
    loop
      if c.n = 1 then venue := c.id; score := 0.9; sure := true; return; end if;
      hint := coalesce(hint, c.id); exit;
    end loop;
  end if;
  -- Another listing had this same name with a pin on one of our places.
  if not generic and not is_area and (long_name or dn is not null) then
    for c in select f.venue_id id, min(lower(v.district)) vd, min(case when p_lat is null or p_lng is null or v.lat is null then 0 else public._venue_dist(v.id, v.lat, v.lng, p_lat, p_lng) end) dist, count(*) over () n
               from public.listing_finds f join public.venues v on v.id = f.venue_id and not coalesce(v.test_only, false) and not coalesce(v.hidden, false)
              where f.status in ('added', 'duplicate') and lower(btrim(split_part(f.place, ',', 1))) = lower(p1)
                and string_to_array(public._place_key(v.name), ' ') && string_to_array(public._place_key(p1), ' ') group by 1 loop
      if c.n = 1 and (dn is null or c.vd = dn) and c.dist <= 300 then venue := c.id; score := 0.9; sure := true; return; end if;
    end loop;
  end if;
  -- "Aura, City of Dreams": not on our map itself, but the hotel or centre it's in is.
  if hint is null and not is_area then
    foreach box in array array_remove(seg[2:3] || array[substring(p1 from '\(([^)]{5,})\)')], null) loop
      kc := public._place_keys(box);
      continue when cardinality(kc) = 0 or length(kc[1]) < 6 or public._sound(box) = any (public._place_areas())
        or public._place_words(box) && public._place_words('street avenue square beach port marina village park harbour');
      select array_agg(v.id) into ids from public.venues v where v.name_keys && kc and not coalesce(v.test_only, false) and not coalesce(v.hidden, false);
      select v.id, lower(v.district) vd, case when p_lat is null or p_lng is null or v.lat is null then 0 else public._venue_dist(v.id, v.lat, v.lng, p_lat, p_lng) end dist into r
        from public.venues v where v.id = ids[1] and cardinality(ids) = 1 and (v.kind in ('event_venue', 'hotel') or v.tags && array['hotel_bar']) and public._place_full(v.name) = public._place_full(box);
      if r.id is not null and (dn is null or r.vd = dn) and r.dist <= 300 then venue := r.id; score := 0.9; sure := true; return; end if;
    end loop;
  end if;
  if hint is not null then venue := hint; score := 1; return; end if;

  -- Nothing certain: the closest guess, as a hint for the team.
  if p_lat is not null and p_lng is not null then
    select v.id, 6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) dist,
           extensions.word_similarity(lower(v.name), pl) ws
      into r from public.venues v
     where v.lat between p_lat - 0.002 and p_lat + 0.002 and v.lng between p_lng - 0.0025 and p_lng + 0.0025 and not coalesce(v.test_only,false) and not coalesce(v.hidden,false)
     order by (extensions.word_similarity(lower(v.name), pl) >= 0.5) desc, 2 limit 1;
    if r.id is not null and r.dist <= 150 and r.ws >= 0.4 then venue := r.id; score := r.ws; return; end if;
  end if;
  select v.id, extensions.word_similarity(lower(v.name), pl) ws into r from public.venues v
   where length(v.name) >= 5 and not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and lower(v.name) operator(extensions.<%) pl
   order by 2 desc, length(v.name) desc limit 1;
  if r.id is null or r.ws < 0.6 then return; end if;
  venue := r.id; score := r.ws;
end $function$;

do $do$
declare f text;
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('_place_word', '_place_loose', '_place_kinds', '_place_hard', '_place_towns', '_place_areas',
      '_place_words', '_place_names', '_place_key', '_place_full', '_place_keys', '_place_fulls', '_place_no_area', '_place_word_same', '_place_key_same', '_place_kind_words', '_place_town_words', '_place_said_no', '_pin_abroad', '_venue_for_listing') loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $do$;
