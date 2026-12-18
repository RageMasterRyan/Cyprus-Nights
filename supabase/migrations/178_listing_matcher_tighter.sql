-- Listing matcher, tighter (follows 177). A dry run on the waiting list showed three wrong "sure" matches:
--  * dropping every town name made "Larnaca Municipal Theatre" equal "Nicosia Municipal Theatre":
--    now a town name is only dropped at the END of a name ("Kerasi Bar Nicosia" → "kerasi").
--  * "Strovolos Municipal Theatre" was matched to a nearby "Nicosia Municipal Theatre" because one name
--    held the other: that close-by rule now steps aside when a place with exactly the listing's name exists.
--  * "Eleftherias Square, Episkopi" matched Nicosia's square: when the listing names a district, a place
--    in another district is never a sure match.

alter table public.venues drop column if exists name_core, drop column if exists name_core_full;

create or replace function public._place_core(t text) returns text
language plpgsql immutable set search_path to '' as $$
declare x text := translate(lower(coalesce(t,'')), 'áàâäãéèêëíìîïóòôöõúùûüçñάέήίόύώϊϋΐΰ', 'aaaaaeeeeiiiiooooouuuucnαεηιουωιυιυ');
begin
  x := replace(x, '&', ' and ');
  x := regexp_replace(x, 'night\s+club', 'nightclub', 'g');
  x := replace(x, 'theater', 'theatre');
  x := ' ' || regexp_replace(x, '[^[:alnum:] ]+', ' ', 'g') || ' ';
  x := regexp_replace(x, '\s(the|and|bar|bars|cafe|caffe|coffee|cafebar|resto|restaurant|pub|club|nightclub|lounge|live|music|taverna|tavern|grill|venue|by)(?=\s)', ' ', 'g');
  x := regexp_replace(x, '(\s(cyprus|nicosia|lefkosia|limassol|lemesos|larnaca|larnaka|paphos|pafos|ayia|agia|napa|protaras|paralimni|kato))+\s*$', ' ');
  return nullif(btrim(regexp_replace(x, '\s+', ' ', 'g')), '');
end $$;

alter table public.venues add column name_core text generated always as (public._place_core(split_part(name, ',', 1))) stored;
alter table public.venues add column name_core_full text generated always as (public._place_core(name)) stored;
create index if not exists venues_name_core_idx on public.venues (name_core);

-- The district a listing gives, in our spelling; null when it gives none we know.
create or replace function public._district_norm(t text) returns text
language sql immutable set search_path to '' as $$
  select case lower(btrim(coalesce(t,''))) when 'nicosia' then 'nicosia' when 'lefkosia' then 'nicosia' when 'limassol' then 'limassol'
    when 'lemesos' then 'limassol' when 'larnaca' then 'larnaca' when 'larnaka' then 'larnaca' when 'paphos' then 'paphos' when 'pafos' then 'paphos'
    when 'ayia napa' then 'ayia napa' when 'agia napa' then 'ayia napa' when 'famagusta' then 'ayia napa' when 'ammochostos' then 'ayia napa' else null end
$$;

drop function if exists public._venue_for_listing(text, double precision, double precision);
create or replace function public._venue_for_listing(p_place text, p_lat double precision, p_lng double precision, p_district text default null,
  out venue text, out score real, out sure boolean)
language plpgsql stable set search_path to '' as $$
declare
  pl text := lower(coalesce(p_place,'')); r record; ans record; dn text := public._district_norm(p_district);
  segs text[]; seg1 text; c record; n int;
begin
  sure := false;
  -- 1. The admin already answered for this exact place text.
  select * into ans from public.listing_place_answers where place_norm = public._place_norm(p_place);
  if found then
    if ans.venue_id is null then venue := null; score := 0; return; end if; -- "not a place we list"
    venue := ans.venue_id; score := 1; sure := true; return;
  end if;

  select array_agg(public._place_core(x) order by o) into segs
    from unnest(string_to_array(left(coalesce(p_place,''), 200), ',')) with ordinality u(x, o) where o <= 4;
  seg1 := segs[1];

  -- 2. Same bare name as one part of the place text (pinned places first; within 300m of the listing's pin).
  select count(distinct v.id) cnt into n from public.venues v
   where not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and v.lat is not null
     and (dn is null or lower(v.district) = dn)
     and exists (select 1 from unnest(segs) s where public._core_same(s, v.name_core));
  for c in
    select v.id, v.name, v.name_core, v.name_core_full full_core, lower(v.district) vd,
           case when p_lat is null or v.lat is null then null
                else 6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) end dist
      from public.venues v
     where not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and (v.lat is not null or n = 0)
       and exists (select 1 from unnest(segs) s where public._core_same(s, v.name_core))
     order by (dn is null or lower(v.district) = dn) desc, length(v.name_core_full) desc
  loop
    if c.dist is not null and c.dist > 300 then continue; end if;
    venue := c.id; score := 1;
    if dn is not null and c.vd is distinct from dn then return; end if;           -- other district: a person checks
    if not (public._core_same(seg1, c.name_core)                                    -- matched on the street or town part only
            or (length(seg1) >= 3 and position(' ' || seg1 || ' ' in ' ' || c.full_core || ' ') > 0)) then return; end if;
    sure := c.dist is not null or ((n <= 1
      or not exists (select 1 from public.venues v2 where v2.id <> c.id and v2.lat is not null and not coalesce(v2.hidden,false) and not coalesce(v2.test_only,false)
             and (dn is null or lower(v2.district) = dn)
             and exists (select 1 from unnest(segs) s where public._core_same(s, v2.name_core))
             and position(v2.name_core_full in c.full_core) = 0))
      and (length(c.name_core) >= 5 or position(' ' in c.name_core) > 0));               -- "noc", "hall" alone are too generic
    sure := coalesce(sure, false);
    return;
  end loop;

  -- 3. Within ~150m, one name holds the other as whole words, two words or more — unless a place
  --    with exactly the listing's name exists elsewhere (then the listing means that one).
  if p_lat is not null and p_lng is not null and length(seg1) >= 3
     and not exists (select 1 from public.venues v3 where v3.name_core = seg1 and not coalesce(v3.hidden,false) and not coalesce(v3.test_only,false)) then
    select v.id into r from public.venues v
     where v.lat between p_lat - 0.0015 and p_lat + 0.0015 and v.lng between p_lng - 0.002 and p_lng + 0.002
       and not coalesce(v.test_only,false) and not coalesce(v.hidden,false)
       and ((' ' || v.name_core_full || ' ') like ('% ' || seg1 || ' %') or (' ' || seg1 || ' ') like ('% ' || v.name_core_full || ' %'))
       and array_length(string_to_array(case when length(v.name_core_full) < length(seg1) then v.name_core_full else seg1 end, ' '), 1) >= 2
     limit 1;
    if r.id is not null then venue := r.id; score := 0.9; sure := true; return; end if;
  end if;

  -- 4. Otherwise a fuzzy suggestion for a person to confirm (as before).
  if p_lat is not null and p_lng is not null then
    select v.id, v.name, 6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) dist,
           extensions.word_similarity(lower(v.name), pl) ws
      into r from public.venues v
     where v.lat between p_lat - 0.002 and p_lat + 0.002 and v.lng between p_lng - 0.0025 and p_lng + 0.0025 and not coalesce(v.test_only,false) and not coalesce(v.hidden,false)
     order by (extensions.word_similarity(lower(v.name), pl) >= 0.5) desc, 3 limit 1;
    if r.id is not null and r.dist <= 150 and r.ws >= 0.4 then venue := r.id; score := r.ws; return; end if;
  end if;
  select v.id, extensions.word_similarity(lower(v.name), pl) ws into r from public.venues v
   where length(v.name) >= 5 and not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and lower(v.name) operator(extensions.<%) pl
   order by 2 desc, length(v.name) desc limit 1;
  if r.id is null or r.ws < 0.6 then return; end if;
  venue := r.id; score := r.ws;
end $$;

create or replace function public._listing_save(p_source text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path to '' as $$
declare it jsonb; d date; m record; n_new int := 0; n_wait int := 0; n_skip int := 0; today date := (now() at time zone 'Asia/Nicosia')::date; got int;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    if d is null or d < today or d > today + 120 or coalesce(it->>'title','') = '' or coalesce(it->>'ref','') = '' then continue; end if;
    if exists (select 1 from public.listing_finds where source = p_source and ref = it->>'ref') then continue; end if;
    m := public._venue_for_listing(it->>'place', (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'district');
    if m.venue is null then n_skip := n_skip + 1; continue; end if;
    got := 0;
    if m.sure then got := public._sched_save(m.venue, jsonb_build_array(it), true, p_source); end if;
    insert into public.listing_finds (source, ref, title, event_date, time_text, place, district, lat, lng, url, acts, venue_id, score, status, decided_at)
    values (p_source, it->>'ref', left(it->>'title', 140), d, nullif(left(coalesce(it->>'time',''), 40), ''), left(it->>'place', 200), it->>'district',
            (it->>'lat')::double precision, (it->>'lng')::double precision, it->>'url', coalesce(it->'acts', '[]'), m.venue, m.score,
            case when not m.sure then 'waiting' when got > 0 then 'added' else 'duplicate' end, case when m.sure then now() end)
    on conflict do nothing;
    if m.sure then n_new := n_new + got; else n_wait := n_wait + 1; end if;
  end loop;
  return jsonb_build_object('new', n_new, 'waiting', n_wait, 'no_bar', n_skip);
end $$;

create or replace function public._listing_rematch() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare f public.listing_finds; m record; got int; n_add int := 0; n_gone int := 0;
begin
  for f in select * from public.listing_finds where status = 'waiting' loop
    m := public._venue_for_listing(f.place, f.lat, f.lng, f.district);
    if m.sure then
      got := public._sched_save(m.venue, jsonb_build_array(jsonb_build_object('date', f.event_date, 'title', f.title,
               'time', f.time_text, 'url', f.url, 'acts', f.acts)), true, f.source);
      update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = m.venue, score = m.score, decided_at = now() where id = f.id;
      n_add := n_add + 1;
    elsif m.venue is null and exists (select 1 from public.listing_place_answers a where a.place_norm = public._place_norm(f.place) and a.venue_id is null) then
      update public.listing_finds set status = 'dismissed', decided_at = now() where id = f.id; n_gone := n_gone + 1;
    elsif m.venue is distinct from f.venue_id then
      update public.listing_finds set venue_id = m.venue, score = m.score where id = f.id;
    end if;
  end loop;
  return jsonb_build_object('matched', n_add, 'dismissed', n_gone);
end $$;

revoke all on function public._district_norm(text), public._venue_for_listing(text,double precision,double precision,text),
  public._listing_save(text,jsonb), public._listing_rematch() from public, anon, authenticated;
