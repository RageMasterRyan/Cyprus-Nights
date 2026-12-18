-- Listing shows: smarter place matching, and the checker learns from the admin.
-- Why: the old matcher compared raw names with trigram scores, so tiny spelling
-- differences ("Noc Night Club" / "Noc Nightclub", "Theater" / "Theatre", a pin
-- 128m away) sent obvious matches to the admin, and the same place came back
-- every day because the admin's answer was never remembered.
create extension if not exists fuzzystrmatch with schema extensions;

-- What the admin told us about a place name: this venue, or "not a place we list" (venue_id null).
create table if not exists public.listing_place_answers (
  place_norm text primary key,
  venue_id text references public.venues(id) on delete cascade,
  decided_at timestamptz not null default now(), decided_by uuid);
alter table public.listing_place_answers enable row level security; -- no policies: definer functions only

-- The bare name: lower case, accents off, common spelling variants made the same,
-- and generic words (bar, cafe, club, live, the, town names...) removed.
create or replace function public._place_core(t text) returns text
language plpgsql immutable set search_path to '' as $$
declare x text := translate(lower(coalesce(t,'')), 'áàâäãéèêëíìîïóòôöõúùûüçñάέήίόύώϊϋΐΰ', 'aaaaaeeeeiiiiooooouuuucnαεηιουωιυιυ');
begin
  x := replace(x, '&', ' and ');
  x := regexp_replace(x, 'night\s+club', 'nightclub', 'g');
  x := replace(x, 'theater', 'theatre');
  x := ' ' || regexp_replace(x, '[^[:alnum:] ]+', ' ', 'g') || ' ';
  x := regexp_replace(x, '\s(the|and|bar|bars|cafe|caffe|coffee|cafebar|resto|restaurant|pub|club|nightclub|lounge|live|music|taverna|tavern|grill|venue|cyprus|nicosia|lefkosia|limassol|lemesos|larnaca|larnaka|paphos|pafos|ayia|agia|napa|protaras|paralimni|kato|by)(?=\s)', ' ', 'g');
  return nullif(btrim(regexp_replace(x, '\s+', ' ', 'g')), '');
end $$;

-- Same name, allowing one typo per ~7 letters ("Kiklos"/"Kyklos", "Mouseio"/"Mousio").
create or replace function public._core_same(a text, b text) returns boolean
language sql immutable set search_path to '' as $$
  select a is not null and b is not null and length(a) >= 3 and length(b) >= 3 and (a = b
    or (least(length(a), length(b)) >= 5 and extensions.levenshtein(a, b) <= greatest(1, least(length(a), length(b)) / 7)))
$$;

-- Stored once per place so matching thousands of places stays quick.
alter table public.venues add column if not exists name_core text generated always as (public._place_core(split_part(name, ',', 1))) stored;
alter table public.venues add column if not exists name_core_full text generated always as (public._place_core(name)) stored;
create index if not exists venues_name_core_idx on public.venues (name_core);

create or replace function public._place_norm(t text) returns text
language sql immutable set search_path to '' as $$
  select left(regexp_replace(lower(btrim(coalesce(t,''))), '\s+', ' ', 'g'), 200)
$$;

create or replace function public._venue_for_listing(p_place text, p_lat double precision, p_lng double precision, out venue text, out score real, out sure boolean)
language plpgsql stable set search_path to '' as $$
declare
  pl text := lower(coalesce(p_place,'')); r record; second real; ans record;
  segs text[]; seg1 text; c record; n int;
begin
  sure := false;
  -- 1. The admin already answered for this exact place text.
  select * into ans from public.listing_place_answers where place_norm = public._place_norm(p_place);
  if found then
    if ans.venue_id is null then venue := null; score := 0; return; end if; -- "not a place we list"
    venue := ans.venue_id; score := 1; sure := true; return;
  end if;

  -- The place text in parts: "Sarah's Jazz Club, 63 Faneromenis Street, Nicosia" → name, street, town.
  select array_agg(public._place_core(x) order by o) into segs
    from unnest(string_to_array(left(coalesce(p_place,''), 200), ',')) with ordinality u(x, o) where o <= 4;
  seg1 := segs[1];

  -- 2. A venue whose bare name equals one of those parts. Placeholders without a pin
  --    only count when no pinned place matches; near the listing's pin when it has one.
  select count(distinct v.id) cnt into n from public.venues v
   where not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and v.lat is not null
     and exists (select 1 from unnest(segs) s where public._core_same(s, v.name_core));
  for c in
    select v.id, v.name, v.name_core, v.name_core_full full_core,
           case when p_lat is null or v.lat is null then null
                else 6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) end dist
      from public.venues v
     where not coalesce(v.test_only,false) and not coalesce(v.hidden,false) and (v.lat is not null or n = 0)
       and exists (select 1 from unnest(segs) s where public._core_same(s, v.name_core))
     order by length(v.name_core_full) desc
  loop
    -- With a pin: must be within 300m. Without: must be the only such place.
    if c.dist is not null and c.dist > 300 then continue; end if;
    venue := c.id; score := 1;
    -- Matched only on a later part (street, area, town)? Then the bar's full name must hold the first part
    -- too ("Minthis Resort, AMARACUS RESTAURANT" → "Amaracus, Minthis Resort"), or a person checks it.
    if not (public._core_same(seg1, c.name_core)
            or (length(seg1) >= 3 and position(' ' || seg1 || ' ' in ' ' || c.full_core || ' ') > 0)) then return; end if;
    -- Without a pin a one-word name must be long enough not to be generic ("noc", "hall").
    sure := c.dist is not null or ((n <= 1
      -- several matches, but the longest name contains the others ("Amaracus, Minthis Resort" over "Minthis Resort")
      or not exists (select 1 from public.venues v2 where v2.id <> c.id and v2.lat is not null and not coalesce(v2.hidden,false) and not coalesce(v2.test_only,false)
             and exists (select 1 from unnest(segs) s where public._core_same(s, v2.name_core))
             and position(v2.name_core_full in c.full_core) = 0))
               and (length(c.name_core) >= 5 or position(' ' in c.name_core) > 0));
    return;
  end loop;

  -- 3. Close by, and one name holds the other as whole words, two words or more
  --    ("Kerasi Bar" / "Kerasi Bar Nicosia" both become "kerasi"; "The Garden" is not "The Sunken Garden").
  if p_lat is not null and p_lng is not null and length(seg1) >= 3 then
    select v.id, v.name_core_full vc into r from public.venues v
     where v.lat between p_lat - 0.0015 and p_lat + 0.0015 and v.lng between p_lng - 0.002 and p_lng + 0.002
       and not coalesce(v.test_only,false) and not coalesce(v.hidden,false)
       and ((' ' || v.name_core_full || ' ') like ('% ' || seg1 || ' %') or (' ' || seg1 || ' ') like ('% ' || v.name_core_full || ' %'))
       and array_length(string_to_array(case when length(v.name_core_full) < length(seg1) then v.name_core_full else seg1 end, ' '), 1) >= 2
     limit 1;
    if r.id is not null then venue := r.id; score := 0.9; sure := true; return; end if;
  end if;

  -- 4. Otherwise the old fuzzy suggestion, for the admin to confirm.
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

-- Admin answers. "add" with a chosen bar remembers the place and adds every other
-- waiting show from that same place text; "noplace" remembers it is not a place we list.
create or replace function public.admin_listing_decide(p_id uuid, p_action text, p_venue text default null) returns integer
language plpgsql security definer set search_path to '' as $$
declare f public.listing_finds; o public.listing_finds; got int := 0; total int := 0; vid text; pn text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into f from public.listing_finds where id = p_id and status = 'waiting';
  if f.id is null then raise exception 'not_found'; end if;
  pn := public._place_norm(f.place);
  if p_action = 'add' then
    vid := coalesce(p_venue, f.venue_id);
    if not exists (select 1 from public.venues where id = vid) then raise exception 'not_found'; end if;
    if pn <> '' then
      insert into public.listing_place_answers (place_norm, venue_id, decided_by) values (pn, vid, auth.uid())
        on conflict (place_norm) do update set venue_id = excluded.venue_id, decided_at = now(), decided_by = excluded.decided_by;
    end if;
    for o in select * from public.listing_finds where status = 'waiting'
              and (id = p_id or (pn <> '' and public._place_norm(place) = pn)) loop
      got := public._sched_save(vid, jsonb_build_array(jsonb_build_object('date', o.event_date, 'title', o.title,
               'time', o.time_text, 'url', o.url, 'acts', o.acts)), true, o.source);
      update public.listing_finds set status = case when got > 0 then 'added' else 'duplicate' end, venue_id = vid,
        decided_at = now(), decided_by = auth.uid() where id = o.id;
      total := total + got;
    end loop;
  elsif p_action = 'noplace' then
    if pn <> '' then
      insert into public.listing_place_answers (place_norm, venue_id, decided_by) values (pn, null, auth.uid())
        on conflict (place_norm) do update set venue_id = null, decided_at = now(), decided_by = excluded.decided_by;
    end if;
    update public.listing_finds set status = 'dismissed', decided_at = now(), decided_by = auth.uid()
     where status = 'waiting' and (id = p_id or (pn <> '' and public._place_norm(place) = pn));
    get diagnostics total = row_count;
  elsif p_action = 'dismiss' then
    update public.listing_finds set status = 'dismissed', decided_at = now(), decided_by = auth.uid() where id = p_id;
  else raise exception 'bad_action'; end if;
  perform public._admin_log('admin_listing_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_venue', p_venue),
    case p_action when 'add' then 'Added listing shows at ' when 'noplace' then 'Not a place we list: ' else 'Dismissed a listing show: ' end
    || case when p_action = 'dismiss' then f.title else coalesce(f.place, f.title) end);
  return total;
end $$;

-- Run the waiting list through the new matcher: sure ones go straight in.
create or replace function public._listing_rematch() returns jsonb
language plpgsql security definer set search_path to '' as $$
declare f public.listing_finds; m record; got int; n_add int := 0; n_gone int := 0;
begin
  for f in select * from public.listing_finds where status = 'waiting' loop
    m := public._venue_for_listing(f.place, f.lat, f.lng);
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

revoke all on function public._core_same(text,text), public._place_norm(text),
  public._venue_for_listing(text,double precision,double precision), public._listing_rematch() from public, anon, authenticated;
