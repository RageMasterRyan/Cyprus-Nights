-- 248: rules that recognise the same show listed twice. Nothing uses them yet: 249 switches the app over.
-- (owner, 23 Dec 2026: "catch as many shows as possible and filter out all duplicates")
--
--  1. Names are compared by how they sound: Etismos / Ethismos / ΕΘΙΣΜΟΣ, Салтыкова / SALTYKOVA, Psichi / PSYHI.
--  2. A bar, taverna, restaurant or cafe has one stage. Two listings with the same start time there are one show, whatever they are
--     called (the owner said "same show" to 41 of the 42 pairs like that). Theatres, hotels, malls, squares and villages have several
--     things on at once, so those still ask.
--  3. Two shows of one series (Candlelight: Queen / Candlelight: Vivaldi) and a quiz next to a karaoke night are never one show.
--     That check existed but never worked, because the titles had already lost their spaces.
--  4. The owner's answer about two names at a place is remembered for every other date, so each pair is asked about once.
-- tests/doubles.sql holds real pairs with the right answer. Run it after changing anything here.

-- ---------------------------------------------------------------- names, by sound

create or replace function public._sound(t text) returns text language plpgsql immutable parallel safe set search_path to '' as $f$
declare x text := lower(coalesce(t, ''));
begin
  if x = '' then return ''; end if;
  if x ~ '[\U0001D400-\U0001D7FF\uFF01-\uFF5E\U0001F130-\U0001F149]' then x := lower(public._plain_letters(x)); end if;
  x := regexp_replace(normalize(x, NFD), '[\u0300-\u036f''’‘`´ʼ]', '', 'g');
  if x ~ '[α-ω]' then
    x := regexp_replace(x, '([αεη])υ(?=[θκξπσςτφχψ]|$|[^[:alpha:]])', '\1φ', 'g');
    x := regexp_replace(x, '([αεη])υ', '\1β', 'g');
    x := replace(replace(replace(replace(replace(x, 'ου', 'u'), 'αι', 'e'), 'ει', 'i'), 'οι', 'i'), 'υι', 'i');
    x := replace(replace(replace(replace(replace(x, 'μπ', 'b'), 'ντ', 'd'), 'γκ', 'g'), 'γγ', 'g'), 'ψ', 'ps');
    x := translate(x, 'αβγδεζηθικλμνξοπρσςτυφχω', 'avgdezitiklmnxoprsstifho');
  end if;
  if x ~ '[а-яіє]' then
    x := replace(replace(replace(replace(replace(x, 'ц', 'ts'), 'ю', 'iu'), 'я', 'ia'), 'ъ', ''), 'ь', '');
    x := translate(x, 'абвгдежзиклмнопрстуфхчшщыэіє', 'abvgdezziklmnoprstufhhssieie');
  end if;
  x := replace(replace(replace(replace(replace(x, 'yi', 'gi'), 'shch', 's'), 'sch', 's'), 'tch', 'h'), 'ch', 'h');
  x := replace(replace(replace(replace(replace(x, 'kh', 'h'), 'ph', 'f'), 'th', 't'), 'dh', 'd'), 'gh', 'g');
  x := replace(replace(replace(replace(replace(x, 'sh', 's'), 'zh', 'z'), 'ck', 'k'), 'gk', 'g'), 'ng', 'g');
  x := replace(replace(replace(replace(replace(x, 'mp', 'b'), 'mb', 'b'), 'nt', 'd'), 'nd', 'd'), 'ks', 'x');
  x := translate(x, 'yqc', 'ikk');
  x := replace(replace(replace(replace(replace(replace(x, 'ou', 'u'), 'oo', 'u'), 'ee', 'i'), 'ei', 'i'), 'oi', 'i'), 'ai', 'e');
  x := regexp_replace(x, '([a-z])\1+', '\1', 'g');
  return btrim(regexp_replace(x, '[^a-z0-9]+', ' ', 'g'));
end $f$;

-- Three word lists, written here as people write them and stored in the rough spelling of _sound():
--   filler words say nothing, generic words say what kind of night it is, first names are shared by many performers.
do $do$
declare p text[]; w text[]; n text[];
begin
  select array_agg(distinct s order by s) into p from (select regexp_split_to_table(public._sound(x), ' ') s from regexp_split_to_table($w$
  a an and the of in on at to for from with by vs versus feat featuring ft presents presenting pres present is are your our my his her its it this that all over out into under up down back again once more most very only just
  limassol lemesos nicosia lefkosia paphos pafos larnaca larnaka ayia agia napa protaras famagusta paralimni polis troodos kyrenia cyprus
  και με στο στη στην στον στις στους στα από για του της των τον την το τα οι ένα μια ένας σε ως μας σας λεμεσό λεμεσός λευκωσία πάφο πάφος λάρνακα κύπρος κύπρο
  на со из от до для по под над при об за это как все кипр кипре лимассол лимассоле никосия никосии пафос пафосе ларнака ларнаке
  $w$, '\s+') x) q where s <> '';
  select array_agg(distinct s order by s) into w from (select regexp_split_to_table(public._sound(x), ' ') s from regexp_split_to_table($w$
  live lives music musical musica show shows showtime concert concerts gig gigs set sets session sessions act acts band bands dj djs artist artists singer singers performance performances performing performer stage tour tribute tributes cover covers acoustic unplugged duo trio quartet quintet choir
  party parties partying night nights nightlife evening evenings afternoon morning day days week weekend weekends tonight today late early midnight sunset sunrise time hour hours year years new
  club clubs clubbing pub bar bars cafe restaurant taverna tavern lounge venue room hall house garden rooftop terrace beach pool poolside city town centre center square
  event events festival festivals fest fiesta celebration celebrations celebrate celebrates celebrating special specials edition vol volume part episode season opening closing grand official annual anniversary birthday takeover candlelight programme program schedule wide
  christmas xmas mas noel santa eve nye countdown boxing epiphany easter halloween valentines valentine carnival holiday holidays festive winter summer spring autumn merry happy magic magical
  january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec
  monday tuesday wednesday thursday friday saturday sunday mon tue tues wed thu thur thurs fri sat sun mondays tuesdays wednesdays thursdays fridays saturdays sundays
  dinner dinners lunch lunches brunch breakfast buffet carvery roast menu food drinks drink cocktail cocktails wine gala feast meal tasting bbq
  quiz trivia bingo karaoke open mic mike jam comedy standup stand film movie cinema screening market markets fair bazaar workshop workshops class classes lesson
  dance dances dancing dancer dancers jazz rock blues soul funk pop metal techno house trance disco rnb hip hop rap reggae latin salsa bachata kizomba swing country folk irish greek cypriot russian english british italian spanish arabic balkan afro oriental laika laiko rebetiko rebetika entehno entexno opera classical classic classics indie punk retro vintage electronic oldies hits best greatest
  big free entry entrance ticket tickets door doors reservation limited guest guests friends family kids children adults ladies gents welcome join come enjoy fun great amazing
  municipal municipality theatre theater association orchestra symphony philharmonic group company society academy school institute foundation church university cultural culture art arts community national international state royal youth students
  song songs story stories world love star stars dream dreams life golden works work journey taste flavour flavor residency resident residents lineup line release album launch warmup warm after afterparty pre preparty indoor outdoor air first second third additional extra matinee
  ζωντανή ζωντανά μουσική μουσικές μουσικό μουσικός συναυλία συναυλίες βραδιά βραδιές βράδυ νύχτα πάρτι πάρτυ γιορτή γιορτές εορταστική εορταστικό παράσταση παρουσιάζει παρουσιάζουν χριστούγεννα χριστουγεννιάτικο χριστουγεννιάτικη χριστουγέννων πρωτοχρονιά πρωτοχρονιάτικο παραμονή ρεβεγιόν νέο νέου έτος έτους χρόνος χρόνια ελληνικά λαϊκά έντεχνα χορός χορό τραγούδι τραγούδια θέατρο δημοτικό ορχήστρα
  живая музыка концерт концерты шоу вечер вечера вечеринка ночь новый год новогодняя новогодний нового года рождество рождественский рождественская праздник праздничный дискотека диджей караоке квиз бар ресторан клуб
  $w$, '\s+') x) q where s <> '';
  select array_agg(distinct s order by s) into n from (select regexp_split_to_table(public._sound(x), ' ') s from regexp_split_to_table($w$
  giorgos yiorgos george kostas costas konstantinos constantinos yiannis giannis ioannis andreas nikos nicos nicolas nikolas nicholas christos christoforos christophoros chris dimitris dimitrios demetris michalis michael marios mario antonis anthony tony panayiotis panagiotis pavlos paul petros peter stelios stavros savvas loizos lefteris eleftherios eleftheria thanasis thodoris theodoros vasilis vassilis alexandros alexis alex alexander alexandra sotiris spyros stathis manolis makis takis sakis lakis pantelis evagoras evangelos vangelis iakovos kyriakos charis harris maria marina eleni elena helen helena anna katerina ekaterina christina kristina sofia sophia ioanna joanna despina irini eirini natasa natalia georgia panayiota vasiliki stella androula angela angelos aggelos marianna olga
  sergey sergei ivan dmitry dmitri vladimir alexey aleksei andrey andrei mikhail nikolay tatiana svetlana irina natalya yulia julia oleg igor maxim pavel roman
  john johnny mike mick steve steven stephen dave david mark andy andrew james jim jimmy jack joe bob bill billy will rob robert richard rick nick tom tommy tim sam ben dan danny daniel kevin keith gary barry terry phil neil ian sean shaun ryan lee luke matt matthew martin simon stuart scott sarah jane kate katie emma lisa linda karen susan julie kelly amy jenny jennifer laura lucy rachel rebecca
  $w$, '\s+') x) q where s <> '';
  execute format('create or replace function public._filler_words() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', p);
  execute format('create or replace function public._generic_words() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', (select array_agg(distinct x order by x) from unnest(w || p) x));
  execute format('create or replace function public._first_names() returns text[] language sql immutable parallel safe set search_path to '''' as $f$ select %L::text[] $f$', n);
end $do$;

-- The names in a title: who or what is on, without the generic words and without the place's own name.
create or replace function public._title_words(t text, p_place text default null) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select coalesce(array_agg(distinct w), '{}') from regexp_split_to_table(public._sound(t), ' ') w
   where length(w) >= 3 and w !~ '^\d+$' and w !~ '^\d+(st|d|rd|t|am|pm|h)$' and w <> all (public._generic_words())
     and not array[w, w || 's', regexp_replace(w, 's$', '')] && regexp_split_to_array(public._sound(coalesce(p_place, '')), ' ')
$f$;

-- What kind of night a title describes, for titles that name nobody. "nie" is NYE and "hristma" is Christmas in the rough spelling.
create or replace function public._title_rest(t text, p_place text default null) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select coalesce(array_agg(distinct w), '{}') from (
    select case when w in ('xma', 'ma', 'mas') then 'hristma' else w end w
      from (select case when length(w) >= 4 then regexp_replace(w, 's$', '') else w end w
              from regexp_split_to_table(regexp_replace(public._sound(t), '\mnie\M', 'new iear eve', 'g'), ' ') w
             where length(w) >= 2 and w !~ '^\d+$' and w <> all (public._filler_words())
               and not array[w, w || 's', regexp_replace(w, 's$', '')] && regexp_split_to_array(public._sound(coalesce(p_place, '')), ' ')) a) b
$f$;

-- How many words of the shorter list are also in the other one. Long words may differ by a letter or two.
create or replace function public._words_shared(a text[], b text[]) returns int language sql immutable parallel safe set search_path to '' as $f$
  select count(*)::int from unnest(case when cardinality(a) <= cardinality(b) then a else b end) x
   where exists (select 1 from unnest(case when cardinality(a) <= cardinality(b) then b else a end) y
     where x = y or (length(x) >= 4 and length(y) >= 4 and regexp_replace(x, 's$', '') = regexp_replace(y, 's$', '')) or (length(x) >= 5 and length(y) >= 5 and (starts_with(x, y) or starts_with(y, x)))
        or (length(x) >= 6 and length(y) >= 6 and extensions.levenshtein(left(x, 60), left(y, 60)) <= case when least(length(x), length(y)) >= 9 then 2 else 1 end))
$f$;

create or replace function public._title_kinds(t text) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select array_remove(array[
    case when l ~ 'quiz|trivia|κου[ιί]ζ|квиз' then 'quiz' end,
    case when l ~ 'bingo|μπ[ιί]νγκο|бинго' then 'bingo' end,
    case when l ~ 'karaoke|καρα[οό]κε|караоке' then 'karaoke' end,
    case when l ~ 'open mi(c|ke)|jam (session|night)' then 'open mic' end,
    case when l ~ 'comedy|stand.?up|κωμωδ[ιί]α|стенд.?ап' then 'comedy' end,
    case when l ~ 'cinema|\mfilm|screening|\mmovie|κινηματογρ|ταιν[ιί]α' then 'film' end,
    case when l ~ 'market|bazaar|\mfair\M|παζ[αά]ρι' then 'market' end,
    case when l ~ 'workshop|\mclass(es)?\M|lesson|painting|pilates|\myoga' then 'class' end], null)
  from (select lower(coalesce(t, '')) l) q
$f$;

-- Do two titles share a word that settles it, when they start together at a place with several rooms? An orchestra or choir can't be on
-- twice at once, whatever else the titles say. A holiday or a kind of music counts when neither title names somebody else.
do $do$
declare g text[]; h text[];
begin
  select array_agg(distinct regexp_replace(s, '(?<=...)s$', '') order by regexp_replace(s, '(?<=...)s$', '')) into g from (select public._sound(x) s from regexp_split_to_table(
    'orchestra symphony philharmonic philharmonia choir ballet χορωδία ορχήστρα συμφωνική φιλαρμονική μπαλέτο оркестр хор балет', '\s+') x) q;
  select array_agg(distinct regexp_replace(s, '(?<=...)s$', '') order by regexp_replace(s, '(?<=...)s$', '')) into h from (select public._sound(x) s from regexp_split_to_table(
    'christmas easter halloween valentines carnival epiphany boxing jazz rock blues soul funk metal techno trance disco rnb hip rap reggae latin salsa bachata kizomba swing opera classical laika rebetika rebetiko entehno entexno gala buffet', '\s+') x) q;
  execute format($f$create or replace function public._title_together(t1 text, t2 text, p_place text, p_rel text) returns boolean language sql immutable parallel safe set search_path to '' as $b$
    select exists (select 1 from unnest(public._title_rest(t1, p_place)) x where x = any (public._title_rest(t2, p_place)) and (x = any (%L::text[]) or (p_rel = 'none' and x = any (%L::text[])
      and (public._title_kinds(t1) && public._title_kinds(t2) or cardinality(public._title_kinds(t1)) + cardinality(public._title_kinds(t2)) = 0))))
  $b$ $f$, g, h);
end $do$;

-- The holidays a title names, and the one night of the year it's about: a place with one stage has one New Year's Eve party.
create or replace function public._title_feasts(t text) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select array_remove(array[
    case when l ~ 'christmas|\mx-?mas|χριστο[υύ]γ|рождеств|\msanta\M' then 'christmas' end,
    case when l ~ 'new ?year|\mnye\M|n\.y\.e|countdown|s[iy]l[vw]ester|πρωτοχρονι|нов(ый|ого) год|новогодн' then 'new year' end,
    case when l ~ '\measter|π[αά]σχα|пасх' then 'easter' end,
    case when l ~ 'hal+owe+n|χαλογου' then 'halloween' end,
    case when l ~ 'valentine|βαλεντ[ίι]ν' then 'valentine' end,
    case when l ~ 'carnival|καρναβ' then 'carnival' end], null)
  from (select lower(coalesce(t, '')) l) q
$f$;
create or replace function public._one_night(t text, p_date date) returns text language sql immutable parallel safe set search_path to '' as $f$
  select case when 'new year' = any (f) or (l ~ 'ρεβεγι' and extract(month from p_date) = 12 and extract(day from p_date) = 31) then 'new year'
              when l ~ '(christmas|x-?mas+) eve|παραμον[ήη] χριστουγ|ρεβεγι' then 'christmas eve'
              when 'halloween' = any (f) then 'halloween' when 'valentine' = any (f) then 'valentine' end
    from (select lower(coalesce(t, '')) l, public._title_feasts(t) f) q
$f$;

create or replace function public._title_meals(t text) returns text[] language sql immutable parallel safe set search_path to '' as $f$
  select array_remove(array[case when l ~ 'breakfast' then 'breakfast' end, case when l ~ 'brunch' then 'brunch' end, case when l ~ '\mlunch|carvery|roast' then 'lunch' end,
    case when l ~ 'dinner|supper|δε[ιί]πνο|ужин' then 'dinner' end], null) from (select lower(coalesce(t, '')) l) q
$f$;

-- How two titles relate:
--   same        the same name in both ("Etismos: Live Rap" / "Ethismos")
--   alike       at least one names nobody and they describe the same night ("Christmas Eve party" / "XMAS EVE night Party in Limassol")
--   near        the same, a little less sure ("New Year's Eve Dinner" / "New Year's Eve Celebration")
--   other_part  two shows of one series ("Candlelight: Queen" / "Candlelight: Vivaldi")
--   differ      different names, or different kinds of night
--   none        nothing to go by
create or replace function public._title_rel(t1 text, t2 text, p_place text default null) returns text language plpgsql immutable parallel safe set search_path to '' as $f$
declare n1 text := public._sched_norm(t1); n2 text := public._sched_norm(t2); s1 text; s2 text; w1 text[]; w2 text[]; r1 text[]; r2 text[]; k1 text[]; k2 text[]; e1 text[]; e2 text[];
        h1 text[]; h2 text[]; pl text[]; m int; lo int; i int := 0; nm boolean := false;
begin
  if n1 = '' or n2 = '' then return 'none'; end if;
  if n1 = n2 then return 'same'; end if;
  s1 := public._sound(t1); s2 := public._sound(t2);
  if s1 = s2 and s1 <> '' then return 'same'; end if;

  h1 := regexp_match(t1, '^(.{3,}?)(?:\s*:\s+|\s+[–—-]\s+)(.{3,})$'); h2 := regexp_match(t2, '^(.{3,}?)(?:\s*:\s+|\s+[–—-]\s+)(.{3,})$');
  if h1 is not null and h2 is not null and public._sound(h1[1]) = public._sound(h2[1]) then
    w1 := public._title_words(h1[2], p_place); w2 := public._title_words(h2[2], p_place);
    if public._words_shared(w1, w2) = 0 and ((cardinality(w1) > 0 and cardinality(w2) > 0)
       or (cardinality(w1) + cardinality(w2) > 0 and cardinality(public._title_words(h1[1], p_place)) = 0 and not public._title_rest(h1[2], p_place) && public._title_rest(h2[2], p_place))) then
      return case when cardinality(public._title_words(h1[1], p_place)) = 0 then 'other_part' else 'near' end;  -- "Papazó: A" / "Papazó - B" is one artist
    end if;
  end if;

  -- Both begin with the same short name: "Mr Greek with DJ Paris" / "Mr Greek: Greek music night"
  w1 := regexp_split_to_array(s1, ' '); w2 := regexp_split_to_array(s2, ' '); pl := regexp_split_to_array(public._sound(coalesce(p_place, '')), ' ');
  while i < least(cardinality(w1), cardinality(w2)) and w1[i + 1] = w2[i + 1] loop
    i := i + 1; nm := nm or (length(w1[i]) >= 2 and w1[i] !~ '^\d+$' and w1[i] <> all (public._generic_words()) and w1[i] <> all (pl));
  end loop;
  if i >= 2 and nm then
    r1 := public._title_words(array_to_string(w1[i + 1:], ' '), p_place); r2 := public._title_words(array_to_string(w2[i + 1:], ' '), p_place);
    if cardinality(r1) = 0 or cardinality(r2) = 0 or public._words_shared(r1, r2) > 0 then return 'same'; end if;
  end if;

  -- "Christmas at Hilton Nicosia" / "Christmas at Hilton Nicosia with a festive buffet and …"
  if length(s1) >= 15 and length(s2) >= 15 and cardinality(regexp_split_to_array(case when length(s1) < length(s2) then s1 else s2 end, ' ')) >= 3
     and (starts_with(s2, s1 || ' ') or starts_with(s1, s2 || ' ')) then return 'alike'; end if;

  w1 := public._title_words(t1, p_place); w2 := public._title_words(t2, p_place);
  if cardinality(w1) > 0 and cardinality(w2) > 0 then
    m := public._words_shared(w1, w2); lo := least(cardinality(w1), cardinality(w2));
    -- one shared word is enough when it is half of a name, but not when it is only a first name (Kostas Makedonas / Kostas Tournas)
    return case when m >= 2 or m = lo or (m * 2 >= lo and exists (select 1 from unnest(w1) x where length(x) >= 5 and x <> all (public._first_names()) and public._words_shared(array[x], w2) = 1))
                then 'same' else 'differ' end;
  end if;

  k1 := public._title_kinds(t1); k2 := public._title_kinds(t2); e1 := public._title_meals(t1); e2 := public._title_meals(t2);
  if (cardinality(k1) > 0 and cardinality(k2) > 0 and not k1 && k2) or (cardinality(e1) > 0 and cardinality(e2) > 0 and not e1 && e2) then return 'differ'; end if;
  if array_remove(k1, 'class') && k2 or e1 && e2 then return 'alike'; end if;
  r1 := public._title_rest(t1, p_place); r2 := public._title_rest(t2, p_place);
  lo := least(cardinality(r1), cardinality(r2));
  if lo = 0 then return 'none'; end if;
  m := (select count(*) from unnest(r1) x where x = any (r2));
  return case when lo >= 2 and m = lo then 'alike' when m >= 2 and m >= lo * 0.6 then 'near' else 'none' end;
end $f$;

-- ---------------------------------------------------------------- the owner's answers

alter table public.dup_checks add column if not exists venue_id text, add column if not exists title_key text, add column if not exists undo jsonb;
comment on column public.dup_checks.title_key is 'the two show names, so an answer counts for every date at that place (_dup_key)';
comment on column public.dup_checks.undo is 'what the merged show looked like, for "Undo" in Admin; emptied after 30 days';

-- by their words, whatever the order: "Berlin meets Berlin beats" is "BERLIN BEATS AT BERLIN MEET"
create or replace function public._dup_key(t1 text, t2 text) returns text language sql immutable parallel safe set search_path to '' as $f$
  select least(a, b) || '|' || greatest(a, b) from (select max(k) filter (where n = 1) a, max(k) filter (where n = 2) b from (
    select x.n, coalesce((select string_agg(distinct w, ' ' order by w) from (select case when length(w) >= 4 then regexp_replace(w, 's$', '') else w end w from regexp_split_to_table(public._sound(x.t), ' ') w where length(w) >= 3 and w !~ '^\d+$') q),
                         public._sched_norm(x.t)) k from (values (1, t1), (2, t2)) x(n, t)) y) z
$f$;

-- answers given before today
update public.dup_checks c set venue_id = e.venue_id,
       title_key = public._dup_key(e.title, case when c.reason like 'Merged by hand%' then regexp_replace(c.dropped_label, ' · [^·]* · [^·]*$', '') else c.dropped_label end)
  from public.events e where c.kind in ('show', 'overlap') and c.status = 'merged' and c.dropped_label is not null and e.id::text = c.kept_id;
update public.dup_checks c set venue_id = a.venue_id, title_key = public._dup_key(a.title, b.title)
  from public.events a, public.events b where c.kind in ('show', 'overlap') and c.status in ('not_dup', 'pending') and a.id::text = c.a_id and b.id::text = c.b_id;
create index if not exists dup_checks_answers on public.dup_checks (venue_id, title_key) where decided_by is not null;

create or replace function public._dup_answer(p_venue text, t1 text, t2 text) returns text language sql stable set search_path to '' as $f$
  select c.status from public.dup_checks c where c.venue_id = p_venue and c.title_key = public._dup_key(t1, t2) and c.decided_by is not null
     and c.kind in ('show', 'overlap') and c.status in ('merged', 'not_dup') order by c.decided_at desc, c.id desc limit 1
$f$;

-- Which pairs of sources are nearly always copies (1) or nearly always different (-1). A question about two shows at once counts too.
create or replace function public._dup_weight(p_kind text, p_pair text) returns integer language sql stable set search_path to '' as $f$
  select case when count(*) >= 5 and avg((status in ('merged', 'auto_merged'))::int) >= 0.9 then 1
              when count(*) >= 5 and avg((status = 'not_dup')::int) >= 0.8 then -1 else 0 end
    from public.dup_checks where (kind = p_kind or (p_kind in ('show', 'overlap') and kind in ('show', 'overlap'))) and src_pair = p_pair and status in ('merged', 'not_dup', 'auto_merged') $f$;

-- ---------------------------------------------------------------- one stage or several

create or replace function public._one_room(p_venue text) returns boolean language sql stable set search_path to '' as $f$
  select coalesce((select
      (case when v.kind = 'event_venue' then
             -- "Amaracus, Minthis Resort" is one spot in a resort
             (v.n ~* '\m(live|venue|music house|warehouse|club|bar|lounge|pub|cellar|basement|restaurant|tavern|taverna|kitchen|bistro|caf[eé]|grill|curry)\M' or v.name ~* ',.*(hotel|resort)')
             and v.n !~* 'theat|θ[εέ]ατρο|\mhall\M|square|πλατε[ιί]α|\mpark|π[αά]ρκο|avenue|street|\mport\M|marina|village|χωρι[οό]|market|\mmall\M|cent(re|er)|κ[εέ]ντρο|museum|μουσε[ιί]ο|school|church|εκκλησ[ιί]α|stadium|palace|hotel|resort|casino|beach|garden|library|castle|fort|municipal|community|campus|gallery|arena|university|wellness|sport|golf|tennis|fitness|yoga'
           when v.n ~* '\m(bar|pub|inn|tavern|taverna|restaurant|kitchen|bistro|caf[eé]|lounge|grill)\M' then true
           when v.kind <> 'bar' then v.n !~* 'hotel|resort|casino'
           -- "Kathikas Square Gin Bar" and "Captain's Bar, St. Raphael Resort" are one bar; "Annabelle Hotel" and "Joker Square" are not
           else v.n !~* 'hotel|resort|hilton|crowne|radisson|casino|\mmall\M|marina|village|\mspa\M|suites|apartments|theat|cultural|\msquare\M|parklane|four seasons' end
      -- a theatre where the owner said "one show" twice about two listings for the same time, and never "two shows": it has one stage
      or 2 <= (select count(*) filter (where c.status = 'merged' and c.reason ~ 'same (start )?time') - 9 * count(*) filter (where c.status = 'not_dup')
                 from public.dup_checks c where c.venue_id = v.id and c.kind in ('show', 'overlap') and c.decided_by is not null))
      -- the owner once said that two shows with the same start here are both on: this place has room for two
      and not exists (select 1 from public.dup_checks c join public.events a on a.id::text = c.a_id join public.events b on b.id::text = c.b_id
                       where c.status = 'not_dup' and c.kind in ('show', 'overlap') and a.venue_id = v.id and b.venue_id = v.id and a.fixture_id is null and b.fixture_id is null
                         and public._show_start(a.event_date, a.time_text) = public._show_start(b.event_date, b.time_text))
    from (select w.*, split_part(w.name, ',', 1) n from public.venues w where w.id = p_venue) v), false)
$f$;

-- ---------------------------------------------------------------- one show or two?

--   same   one show                            slot   other name, same start time, one stage: one show
--   ask    the owner decides                   apart  two shows, nothing to ask           no   nothing to say
-- (an early draft was on the database from testing, with one answer column less; nothing used it)
drop function if exists public._show_match(text, date, text, text, text, uuid, uuid, text[], text, text, text, uuid, uuid, text[]);
create or replace function public._show_match(p_venue text, p_date date, t1 text, tm1 text, src1 text, post1 uuid, fx1 uuid, acts1 text[],
  t2 text, tm2 text, src2 text, post2 uuid, fx2 uuid, acts2 text[], out verdict text, out why text, out rel text, out gap int, out score real)
language plpgsql stable set search_path to '' as $f$
declare s1 timestamptz := public._show_start(p_date, tm1); s2 timestamptz := public._show_start(p_date, tm2); r1 int := public._show_src_rank(src1, post1); r2 int := public._show_src_rank(src2, post2);
        g1 text := public._src_group(src1); g2 text := public._src_group(src2); nm text; shared boolean := coalesce(acts1 && acts2, false); one boolean; own boolean; loose boolean; careful boolean;
        la text; k1 text[] := public._title_kinds(t1); k2 text[] := public._title_kinds(t2); f1 text[] := public._title_feasts(t1); f2 text[] := public._title_feasts(t2);
        n1 text := public._one_night(t1, p_date); n2 text := public._one_night(t2, p_date); h1 int; h2 int; hotel boolean; mus text := 'concert|recital|orchestra|symphon|philharmon|\mchoirs?\M|συναυλ|ορχ[ήη]στρ|χορωδ|концерт|оркестр'; exact boolean := public._sched_norm(t1) = public._sched_norm(t2);
begin
  score := 0;
  if s1 is not null and s2 is not null then gap := abs(extract(epoch from s1 - s2))::int / 60; end if;
  if fx1 is not null and fx2 is not null then
    if fx1 = fx2 then verdict := 'same'; why := 'the same match'; rel := 'same'; score := 1; else verdict := 'apart'; why := 'two matches'; rel := 'differ'; end if;
    return;
  end if;
  select concat_ws(' ', v.name, v.area, v.district), v.name ~* 'hotel|resort|hilton|casino|marina|\mmall\M|\mport\M' or 'hotel_bar' = any (coalesce(v.tags, '{}')) into nm, hotel from public.venues v where v.id = p_venue;
  rel := public._title_rel(t1, t2, nm);

  la := public._dup_answer(p_venue, t1, t2);
  if la = 'not_dup' then verdict := 'apart'; why := 'you said these are two shows'; return; end if;
  if la = 'merged' and (gap is null or gap <= 60) then verdict := 'same'; why := 'you said these are the same show'; score := 1; return; end if;

  -- a match on the screens and a show on the stage can go together
  if fx1 is not null or fx2 is not null or t1 ~* '^\s*showing\M' or t2 ~* '^\s*showing\M' then
    if rel = 'same' and coalesce(gap, 0) <= 45 then verdict := 'same'; why := 'the same match'; score := 1; else verdict := 'apart'; end if;
    return;
  end if;

  one := public._one_room(p_venue); own := r1 <= 1 and r2 <= 1;
  loose := g1 in ('Facebook / Instagram', 'Muse (other listings)');  -- a heading for many pages, so two of them can still be two sources

  if rel = 'same' or (shared and coalesce(gap, 0) <= 45) then
    if gap is null or gap <= (case when g1 = g2 then 45 when one then 120 else 60 end) then
      verdict := case when r1 = 0 and r2 = 0 then 'ask' else 'same' end; score := case when exact then 1 else 0.95 end;
      why := concat_ws(', ', case when exact then 'same title' when rel = 'same' then 'same name in both' end, case when shared then 'same act' end,
                       case when gap is null then 'start time missing on one' when gap <= 15 then 'same start time' else 'starts ' || gap || ' minutes apart' end);
    elsif (g1 <> g2 and (gap = 720 or gap <= (case when one then 240 else 100 end))) or (g1 = g2 and loose and one and gap <= 120) then
      verdict := 'ask'; score := 0.7; why := case when exact then 'same title' else 'same name in both' end || ', starts ' || gap || ' minutes apart';
    else verdict := 'apart'; why := 'two performances'; end if;
    return;
  end if;

  careful := public._dup_weight('show', public._src_pair(src1, src2)) = -1;
  if rel = 'other_part' then verdict := 'apart'; why := 'two shows of one series'; return; end if;

  -- New Year's Eve, Christmas Eve, Halloween, Valentine's: two parties for that night on one stage are one party, unless they name
  -- different people. On 31 December one title is enough ("New Year's Eve at Mason Bar" / "House and afro house after midnight").
  h1 := extract(hour from s1 at time zone 'Asia/Nicosia'); h2 := extract(hour from s2 at time zone 'Asia/Nicosia');  -- null: start not known
  if one and (g1 <> g2 or loose) and not own and rel <> 'differ' and coalesce(gap, 0) <= 240 and (t1 ~* 'after.?party') = (t2 ~* 'after.?party')
     and coalesce(h1 >= 17 or h1 < 6, true) and coalesce(h2 >= 17 or h2 < 6, true)
     and (n1 = n2 or (extract(month from p_date) = 12 and extract(day from p_date) = 31
          and ((n1 = 'new year' and cardinality(f2) = 0 and coalesce(h2 >= 20 or h2 < 6, true)) or (n2 = 'new year' and cardinality(f1) = 0 and coalesce(h1 >= 20 or h1 < 6, true))))) then
    verdict := case when careful then 'ask' else 'same' end; score := 0.75;
    why := case coalesce(n1, n2) when 'new year' then 'one New Year''s Eve party' when 'christmas eve' then 'one Christmas Eve party' when 'halloween' then 'one Halloween party' else 'one Valentine''s night' end
      || case when gap is null then ', start time missing on one' when gap <= 15 then ', same start time' else ', starts ' || gap || ' minutes apart' end;
    return;
  end if;

  if gap is null then
    if not one and g1 <> g2 and not own and (rel in ('alike', 'near') or (t1 ~* '\mgala\M' and t2 ~* '\mgala\M')) then verdict := 'ask'; score := 0.6; why := 'similar title, start time missing on one';
    elsif one and (g1 <> g2 or loose) and not own and rel in ('alike', 'near') then
      verdict := case when rel = 'alike' and g1 <> g2 then 'same' else 'ask' end; score := case when rel = 'alike' then 0.8 else 0.55 end; why := 'similar title, start time missing on one';
    -- other names: usually still one evening at one bar, so the owner decides (not for a market, a film or something in the afternoon)
    elsif one and (g1 <> g2 or loose) and not own and coalesce(h1 >= 17 or h1 < 6, true) and coalesce(h2 >= 17 or h2 < 6, true)
          and (k1 = k2 or not (k1 || k2) && array['market', 'film', 'class', 'quiz', 'bingo']) then
      verdict := 'ask'; score := 0.4; why := 'two listings for one night, start time missing on one';
    else verdict := 'no'; end if;
    return;
  end if;

  if rel = 'alike' and gap <= (case when g1 = g2 then 45 else 60 end) and (gap <= 15 or one) then
    verdict := case when (r1 = 0 and r2 = 0) or careful or (not one and r1 = 3 and r2 = 3) then 'ask' else 'same' end; score := 0.8;
    why := 'similar title' || case when gap <= 15 then ', same start time' else ', starts ' || gap || ' minutes apart' end; return;
  end if;
  if own then verdict := 'apart'; return; end if;  -- the bar's own programme, it knows what it has on
  -- a hotel has one gala a night: "Gala Dinner with Live Music and Fireworks" 20:00 / "New Year's Eve Gala" 19:30
  if not one and (g1 <> g2 or loose) and gap <= 45 and t1 ~* '\mgala\M' and t2 ~* '\mgala\M' then
    verdict := case when careful or (r1 = 3 and r2 = 3) then 'ask' else 'same' end; score := 0.7;
    why := 'one gala' || case when gap <= 15 then ', same start time' else ', starts ' || gap || ' minutes apart' end; return;
  end if;

  if gap <= 15 then
    score := 0.5;
    -- Several rooms: the titles have to say it's the same thing (a Christmas concert, a Christmas market, one orchestra, the countdown on a
    -- square). A hotel or a marina can have two parties on one holiday, so there a shared holiday isn't enough.
    if not one and (g1 <> g2 or loose) and not (r1 = 3 and r2 = 3) and not careful and (case when hotel then (rel = 'near' and not f1 && f2) or public._title_together(t1, t2, nm, 'differ')
         else rel = 'near' or public._title_together(t1, t2, nm, rel) or (f1 && f2 and (k1 && k2 or (t1 ~* mus and t2 ~* mus)))
           or (n1 = n2 and (rel <> 'differ' or n1 = 'new year')) end) then
      verdict := 'same'; score := 0.7; why := 'similar title, same start time';
    elsif not one then verdict := 'ask'; why := 'two shows at this place at the same time';
    elsif cardinality(coalesce(acts1, '{}')) > 0 and cardinality(coalesce(acts2, '{}')) > 0 then verdict := 'ask'; why := 'same start time, but different acts';
    elsif cardinality(k1) > 0 and cardinality(k2) > 0 and not k1 && k2 then verdict := 'ask'; why := 'same start time, but different kinds of night';
    elsif careful then verdict := 'ask'; why := 'two shows at this place at the same time';
    else verdict := 'slot'; score := 0.75; why := 'same place and same start time'; end if;
    return;
  end if;
  if rel = 'near' and one and gap <= 45 then verdict := 'same'; score := 0.65; why := 'similar title, starts ' || gap || ' minutes apart'; return; end if;
  if rel = 'differ' and g1 = g2 and not loose then verdict := 'apart'; why := 'one website lists both'; return; end if;
  if s1 < coalesce(public._show_end(p_date, tm2), s2 + interval '2 hours') and s2 < coalesce(public._show_end(p_date, tm1), s1 + interval '2 hours') then
    verdict := 'ask'; score := 0.3; why := 'two shows at this place at the same time'; return;
  end if;
  if one and rel in ('alike', 'near') and gap <= 180 and extract(hour from (least(s1, s2) at time zone 'Asia/Nicosia')) >= 17 then
    verdict := 'ask'; score := 0.5; why := 'similar title on the same evening'; return;
  end if;
  verdict := 'no';
end $f$;

-- ---------------------------------------------------------------- only the database itself uses these

revoke all on function public._sound(text), public._filler_words(), public._generic_words(), public._first_names(), public._title_words(text, text), public._title_rest(text, text),
  public._words_shared(text[], text[]), public._title_kinds(text), public._title_meals(text), public._title_feasts(text), public._one_night(text, date), public._title_together(text, text, text, text), public._title_rel(text, text, text), public._dup_key(text, text), public._dup_answer(text, text, text),
  public._one_room(text), public._show_match(text, date, text, text, text, uuid, uuid, text[], text, text, text, uuid, uuid, text[]) from public, anon, authenticated;
grant execute on function public._sound(text), public._filler_words(), public._generic_words(), public._first_names(), public._title_words(text, text), public._title_rest(text, text),
  public._words_shared(text[], text[]), public._title_kinds(text), public._title_meals(text), public._title_feasts(text), public._one_night(text, date), public._title_together(text, text, text, text), public._title_rel(text, text, text), public._dup_key(text, text), public._dup_answer(text, text, text),
  public._one_room(text), public._show_match(text, date, text, text, text, uuid, uuid, text[], text, text, text, uuid, uuid, text[]) to service_role;
