-- 220 (22 Dec 2026): saving a place's profile in Admin wiped its description and could save the wrong hours.
--
-- The form showed an empty Bio for places without an owner (their description shows under "About" instead), and saving sent
-- everything back, so the description was cleared for good. It happened once, to Sense by the Sea (put back below). The same
-- save re-wrote the opening hours and labelled them "Hours set by the verified owner" even when the place has no owner.
--
-- Now a field sent as null means "not touched in the form" and stays exactly as it is, for places, taxis and acts:
--   - text that was already longer than today's limit can stay, or be shortened, but not grow;
--   - the hours label changes only when the hours change, and says who set them;
--   - Admin's log keeps the old values too ("was"), so a mistake can be put right.

create or replace function public.save_venue_profile(p_id text, p_name text, p_area text, p_phone text, p_bio text, p_publish_hours boolean,
  p_hours jsonb, p_hours_lines text[], p_booking_url text, p_pic_url text, p_banner_url text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare v public.venues; h jsonb; same boolean; mine boolean; i int;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_id) then raise exception 'not_owner'; end if;
  select * into v from public.venues where id = p_id;
  if p_name is not null and (btrim(p_name) = '' or length(p_name) > greatest(60, length(v.name))) then raise exception 'bad_name'; end if;
  if length(p_area) > greatest(80, length(v.area)) or length(p_phone) > greatest(30, length(v.phone)) or length(p_bio) > greatest(500, length(v.bio)) then raise exception 'too_long'; end if;
  if p_booking_url is not null and p_booking_url <> '' and (p_booking_url !~ '^https://' or length(p_booking_url) > 300) then raise exception 'bad_link'; end if;
  if not public._pic_ok(p_pic_url, 'venue/' || p_id) and p_pic_url is distinct from v.pic_url then raise exception 'bad_picture'; end if;
  if p_banner_url is not null and not public._pic_ok(p_banner_url, 'venue/' || p_id) and p_banner_url is distinct from v.banner_url then raise exception 'bad_picture'; end if;
  if p_publish_hours then
    if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then raise exception 'bad_hours'; end if;
    for i in 0..6 loop if not public._day_ok(p_hours -> i) then raise exception 'bad_hours'; end if; end loop;
    h := p_hours;
  end if;
  mine := coalesce(v.claimed_by = (select auth.uid()), false);
  same := p_publish_hours is null or h is not distinct from v.hours;
  update public.venues set
    name = coalesce(btrim(p_name), name),
    area = coalesce(nullif(btrim(p_area), ''), area),
    phone = case when p_phone is null then phone else nullif(btrim(p_phone), '') end,
    bio = case when p_bio is null then bio else nullif(btrim(p_bio), '') end,
    booking_url = case when p_booking_url is null then booking_url else nullif(btrim(p_booking_url), '') end,
    pic_url = nullif(p_pic_url, ''),
    banner_url = case when p_banner_url is null then banner_url else nullif(p_banner_url, '') end,
    hours = case when same then hours else h end,
    hours_lines = case when same then hours_lines when h is null then null else p_hours_lines[1:7] end,
    hours_note = case when p_publish_hours is null or (same and not mine) then hours_note when h is null then null
      when mine then 'Hours set by the verified owner.' else 'Hours checked by Cyprus Nights.' end,
    level = case when p_publish_hours is null or (same and not mine) then level when h is null then 'Opening hours not published'
      when mine then 'Opening hours published by the owner' else 'Opening hours published' end
  where id = p_id;
end $$;

create or replace function public.save_taxi_profile(p_id text, p_name text, p_area text, p_phone text, p_bio text, p_publish_hours boolean,
  p_hours jsonb, p_hours_lines text[], p_pic_url text, p_banner_url text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare v public.taxis; h jsonb; same boolean; mine boolean; i int;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_taxi(p_id) then raise exception 'not_owner'; end if;
  select * into v from public.taxis where id = p_id;
  if p_name is not null and (btrim(p_name) = '' or length(p_name) > greatest(60, length(v.name))) then raise exception 'bad_name'; end if;
  if length(p_area) > greatest(80, length(v.area)) or length(p_phone) > greatest(30, length(v.phone)) or length(p_bio) > greatest(500, length(v.bio)) then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'taxi/' || p_id) and p_pic_url is distinct from v.pic_url then raise exception 'bad_picture'; end if;
  if p_banner_url is not null and not public._pic_ok(p_banner_url, 'taxi/' || p_id) and p_banner_url is distinct from v.banner_url then raise exception 'bad_picture'; end if;
  if p_publish_hours then
    if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then raise exception 'bad_hours'; end if;
    for i in 0..6 loop if not public._day_ok(p_hours -> i) then raise exception 'bad_hours'; end if; end loop;
    h := p_hours;
  end if;
  mine := coalesce(v.claimed_by = (select auth.uid()), false);
  same := p_publish_hours is null or h is not distinct from v.hours;
  update public.taxis set
    name = coalesce(btrim(p_name), name),
    area = coalesce(nullif(btrim(p_area), ''), area),
    phone = case when p_phone is null then phone else nullif(btrim(p_phone), '') end,
    bio = case when p_bio is null then bio else nullif(btrim(p_bio), '') end,
    pic_url = nullif(p_pic_url, ''),
    banner_url = case when p_banner_url is null then banner_url else nullif(p_banner_url, '') end,
    hours = case when same then hours else h end,
    hours_lines = case when same then hours_lines when h is null then null else p_hours_lines[1:7] end,
    hours_note = case when p_publish_hours is null or (same and not mine) then hours_note when h is null then null
      when mine then 'Hours set by the verified owner.' else 'Hours checked by Cyprus Nights.' end,
    level = case when p_publish_hours is null or (same and not mine) then level when h is null then 'Opening hours not published'
      when mine then 'Opening hours published by the owner' else 'Opening hours published' end
  where id = p_id;
end $$;

create or replace function public.save_act_profile(p_id text, p_name text, p_descr text, p_bio text, p_pic_url text, p_banner_url text default null) returns void
language plpgsql security definer set search_path to '' as $$
declare a public.acts;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_act(p_id) then raise exception 'not_owner'; end if;
  select * into a from public.acts where id = p_id;
  if p_name is not null and (btrim(p_name) = '' or length(p_name) > greatest(60, length(a.name))) then raise exception 'bad_name'; end if;
  if length(p_descr) > greatest(80, length(a.descr)) or length(p_bio) > greatest(500, length(a.bio)) then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'act/' || p_id) and p_pic_url is distinct from a.pic_url then raise exception 'bad_picture'; end if;
  if p_banner_url is not null and not public._pic_ok(p_banner_url, 'act/' || p_id) and p_banner_url is distinct from a.banner_url then raise exception 'bad_picture'; end if;
  update public.acts set
    name = coalesce(btrim(p_name), name),
    descr = coalesce(nullif(btrim(p_descr), ''), descr),
    bio = case when p_bio is null then bio else nullif(btrim(p_bio), '') end,
    pic_url = nullif(p_pic_url, ''),
    banner_url = case when p_banner_url is null then banner_url else nullif(p_banner_url, '') end
  where id = p_id;
end $$;

-- Admin's log: keep what was there before, not just which fields changed
do $mig$
declare d text := pg_get_functiondef('public._admin_edit_log()'::regprocedure);
  a text := $a$jsonb_build_object('changed', cols)$a$;
begin
  if position('''was''' in d) > 0 then return; end if;
  if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception '_admin_edit_log changed shape'; end if;
  execute replace(d, a, $n$jsonb_build_object('changed', cols, 'was',
        (select jsonb_object_agg(n.key, to_jsonb(OLD)->n.key) from jsonb_each(to_jsonb(NEW)) n
          where n.value is distinct from to_jsonb(OLD)->n.key and n.key not in ('updated_at', 'name_core', 'name_core_full', 'hours_changed_at')))$n$);
end $mig$;

-- A single opening can't last more than 24 hours, and a place's hours are always 7 readable days (or not known)
create or replace function public._day_ok(d jsonb) returns boolean
language plpgsql immutable set search_path to '' as $$
declare r jsonb; prev int := -1; o int; c int; n int;
begin
  if d is null or jsonb_typeof(d) = 'null' then return true; end if;
  if jsonb_typeof(d) <> 'array' then return false; end if;
  n := jsonb_array_length(public._day_ranges(d));
  if n < 1 or n > 3 then return false; end if;
  for r in select x from jsonb_array_elements(public._day_ranges(d)) x loop
    if jsonb_typeof(r) <> 'array' or jsonb_array_length(r) <> 2
       or jsonb_typeof(r->0) <> 'number' or jsonb_typeof(r->1) <> 'number' then return false; end if;
    o := (r->>0)::int; c := (r->>1)::int;
    if o < 0 or o > 1440 or c < 1 or c > 2880 or c <= o or c - o > 1440 or o < prev then return false; end if;
    prev := c;
  end loop;
  return true;
end $$;
-- Three restaurants had a Sunday running from midnight to noon the NEXT day; the page says midnight to noon
update public.venues set hours = jsonb_set(hours, '{0}', '[0, 720]') where hours->0 = '[0, 2160]' and 'Sun midnight–noon' = any (hours_lines);
alter table public.venues drop constraint if exists venues_hours_ok;
alter table public.venues add constraint venues_hours_ok check (hours is null or public._week_stored(hours) is not null);

-- Sense by the Sea: its description back as first added (8 Dec; the line about an approximate pin is left out, the pin has been
-- set since), and the hours label that claimed an owner had set them
update public.venues set bio = 'Beachfront Mediterranean restaurant above Potima Bay.' where id = 'sense-kissonerga' and bio is null and claimed_by is null;
update public.venues set hours_note = null, level = 'Opening hours published'
  where claimed_by is null and (hours_note = 'Hours set by the verified owner.' or level = 'Opening hours published by the owner');
