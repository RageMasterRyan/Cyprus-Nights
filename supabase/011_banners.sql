-- 011: banner pictures for bars and acts.
-- The banner is shown at the top of the profile and behind links to it, and is the default
-- background for shows (the act's before the bar's; a show's own picture overrides both).
-- p_banner_url: null keeps the current banner (so older versions of the app keep working), '' removes it.

alter table public.venues add column if not exists banner_url text;
alter table public.acts add column if not exists banner_url text;

drop function if exists public.save_venue_profile(text,text,text,text,text,boolean,jsonb,text[],text,text);
create function public.save_venue_profile(p_id text, p_name text, p_area text, p_phone text, p_bio text,
  p_publish_hours boolean, p_hours jsonb, p_hours_lines text[], p_booking_url text, p_pic_url text, p_banner_url text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare i int; x jsonb;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.owns_venue(p_id) then raise exception 'not_owner'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_area,'')) > 80 or length(coalesce(p_phone,'')) > 30 or length(coalesce(p_bio,'')) > 500 then raise exception 'too_long'; end if;
  if p_booking_url is not null and p_booking_url <> '' and (p_booking_url !~ '^https://' or length(p_booking_url) > 300) then raise exception 'bad_link'; end if;
  if not public._pic_ok(p_pic_url, 'venue/' || p_id)
     and p_pic_url is distinct from (select pic_url from public.venues where id = p_id) then raise exception 'bad_picture'; end if;
  if p_banner_url is not null and not public._pic_ok(p_banner_url, 'venue/' || p_id)
     and p_banner_url is distinct from (select banner_url from public.venues where id = p_id) then raise exception 'bad_picture'; end if;
  if p_publish_hours then
    if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then raise exception 'bad_hours'; end if;
    for i in 0..6 loop
      x := p_hours -> i;
      if jsonb_typeof(x) = 'null' then continue; end if;
      if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) <> 2
         or (x->>0)::int < 0 or (x->>1)::int > 1800 or (x->>1)::int <= (x->>0)::int then raise exception 'bad_hours'; end if;
    end loop;
  end if;
  update public.venues set
    name = btrim(p_name),
    area = coalesce(nullif(btrim(p_area), ''), area),
    phone = nullif(btrim(p_phone), ''),
    bio = nullif(btrim(p_bio), ''),
    booking_url = nullif(btrim(p_booking_url), ''),
    pic_url = nullif(p_pic_url, ''),
    banner_url = case when p_banner_url is null then banner_url else nullif(p_banner_url, '') end,
    hours = case when p_publish_hours then p_hours else null end,
    hours_lines = case when p_publish_hours then p_hours_lines[1:7] else null end,
    hours_note = case when p_publish_hours then 'Hours set by the verified owner.' else null end,
    level = case when p_publish_hours then 'Opening hours published by the owner' else 'Opening hours not published' end
  where id = p_id;
end $$;

drop function if exists public.save_act_profile(text,text,text,text,text);
create function public.save_act_profile(p_id text, p_name text, p_descr text, p_bio text, p_pic_url text, p_banner_url text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.owns_act(p_id) then raise exception 'not_owner'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_descr,'')) > 80 or length(coalesce(p_bio,'')) > 500 then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'act/' || p_id)
     and p_pic_url is distinct from (select pic_url from public.acts where id = p_id) then raise exception 'bad_picture'; end if;
  if p_banner_url is not null and not public._pic_ok(p_banner_url, 'act/' || p_id)
     and p_banner_url is distinct from (select banner_url from public.acts where id = p_id) then raise exception 'bad_picture'; end if;
  update public.acts set name = btrim(p_name), descr = coalesce(nullif(btrim(p_descr), ''), descr),
    bio = nullif(btrim(p_bio), ''), pic_url = nullif(p_pic_url, ''),
    banner_url = case when p_banner_url is null then banner_url else nullif(p_banner_url, '') end
  where id = p_id;
end $$;

revoke all on function public.save_venue_profile(text,text,text,text,text,boolean,jsonb,text[],text,text,text) from public, anon;
revoke all on function public.save_act_profile(text,text,text,text,text,text) from public, anon;
grant execute on function public.save_venue_profile(text,text,text,text,text,boolean,jsonb,text[],text,text,text) to authenticated;
grant execute on function public.save_act_profile(text,text,text,text,text,text) to authenticated;
