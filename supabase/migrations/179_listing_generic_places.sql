-- Listing matcher (follows 178): a generic place (a square, church, beach, park, hall...) with no map pin on the
-- listing is never a sure match by name alone: "Eleftherias Square, Episkopi" is not Nicosia's Eleftheria Square.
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
      and (length(c.name_core) >= 5 or position(' ' in c.name_core) > 0)
      and c.name_core !~ '\m(square|plateia|church|beach|park|marina|harbour|port|village|municipality|hall|stadium|arena)\M');               -- "noc", "hall" alone are too generic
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

