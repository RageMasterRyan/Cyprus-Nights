-- 255 (23 Dec 2026): a show listed by its Greek name on one site and its English name on another is one show, when either title gives both.
-- Theatres do this all the time. Until now the app asked about every night of such a play; _title_rel (248) now sees it, nothing else changes.
create or replace function public._title_rel(t1 text, t2 text, p_place text default null) returns text language plpgsql immutable parallel safe set search_path to '' as $f$
declare n1 text := public._sched_norm(t1); n2 text := public._sched_norm(t2); s1 text; s2 text; w1 text[]; w2 text[]; r1 text[]; r2 text[]; k1 text[]; k2 text[]; e1 text[]; e2 text[];
        h1 text[]; h2 text[]; pl text[]; m int; lo int; i int := 0; nm boolean := false; m1 text; m2 text;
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

  -- One title gives the show's other name in brackets, and that's how the other title starts: "A Pain in the Ass! (Μη σου τύχει)" /
  -- "Mi sou tychi: A comedy of errors at Theatro Ena"
  if t1 ~ '[(\[]' or t2 ~ '[(\[]' then
    m1 := public._sound(regexp_replace(t1, '\s*(?:[(\[]|:\s|\s[–—|/-]\s).*$', '')); m2 := public._sound(regexp_replace(t2, '\s*(?:[(\[]|:\s|\s[–—|/-]\s).*$', ''));
    if exists (select 1 from (select m2 nm, t1 t union all select m1, t2) x, regexp_matches(x.t, '[(\[]([^()\[\]]{4,})[)\]]', 'g') g
                where x.nm <> '' and public._sound(g[1]) = x.nm and cardinality(public._title_words(x.nm, p_place)) > 0) then return 'same'; end if;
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
