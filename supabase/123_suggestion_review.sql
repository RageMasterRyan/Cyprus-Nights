-- 123: every suggested bar and act waits for an admin review. The admin can fill in missing details
-- (location, hours, links, phone, tags, description, picture) before approving, leave it for later, or decline.
alter table public.venue_submissions
  add column if not exists phone text, add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists tags text[] not null default '{}', add column if not exists hours jsonb,
  add column if not exists hours_lines text[], add column if not exists bio text, add column if not exists pic_url text,
  add column if not exists later_until timestamptz;
alter table public.act_submissions
  add column if not exists phone text, add column if not exists links jsonb not null default '[]'::jsonb,
  add column if not exists tags text[] not null default '{}', add column if not exists later_until timestamptz;

-- Is a week of hours usable on the map? 7 entries, each null (closed) or [open, close] minutes, at least one open day
create or replace function public._hours_ok(h jsonb) returns boolean language sql immutable set search_path = '' as $$
  select h is not null and jsonb_typeof(h) = 'array' and jsonb_array_length(h) = 7
    and exists (select 1 from jsonb_array_elements(h) d where jsonb_typeof(d) = 'array')
    and not exists (select 1 from jsonb_array_elements(h) d where not (jsonb_typeof(d) = 'null' or (jsonb_typeof(d) = 'array' and jsonb_array_length(d) = 2
      and (d->>0)::int between 0 and 1440 and (d->>1)::int between 1 and 2880 and (d->>1)::int > (d->>0)::int)));
$$;

drop function if exists public.admin_pending_submissions();
create function public.admin_pending_submissions()
returns table(id uuid, name text, category text, address text, district text, lat double precision, lng double precision, website text, hours_text text,
  osm_ref text, created_at timestamptz, submitted_by_name text, phone text, links jsonb, tags text[], hours jsonb, hours_lines text[], bio text, pic_url text, later_until timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select s.id, s.name, s.category, s.address, s.district, s.lat, s.lng, s.website, s.hours_text, s.osm_ref, s.created_at,
           coalesce(p.username, 'No display name yet'), s.phone, s.links, s.tags, s.hours, s.hours_lines, s.bio, s.pic_url, s.later_until
    from public.venue_submissions s left join public.profiles p on p.id = s.submitted_by
    where s.status = 'pending' order by s.created_at;
end $$;
revoke all on function public.admin_pending_submissions() from public, anon;
grant execute on function public.admin_pending_submissions() to authenticated;

drop function if exists public.admin_pending_acts();
create function public.admin_pending_acts()
returns table(id uuid, name text, descr text, bio text, slot text, home_venue text, home_venue_name text, pic_url text, is_own boolean,
  submitted_by_name text, submitted_by_email text, created_at timestamptz, similar_act text, phone text, links jsonb, tags text[], later_until timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select s.id, s.name, s.descr, s.bio, s.slot, s.home_venue, v.name, s.pic_url, s.is_own,
           coalesce(p.username, 'No display name yet'), u.email::text, s.created_at,
           (select a.name from public.acts a where lower(a.name) = lower(s.name) limit 1), s.phone, s.links, s.tags, s.later_until
    from public.act_submissions s
    left join public.venues v on v.id = s.home_venue
    left join public.profiles p on p.id = s.submitted_by
    left join auth.users u on u.id = s.submitted_by
    where s.status = 'pending' order by s.created_at;
end $$;
revoke all on function public.admin_pending_acts() from public, anon;
grant execute on function public.admin_pending_acts() to authenticated;

-- Save the admin's edits to a suggestion. Only the fields given are changed.
create or replace function public.admin_review_save(p_kind text, p_id uuid, p_data jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare d jsonb := coalesce(p_data, '{}'::jsonb); lnk jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if d ? 'links' then
    select coalesce(jsonb_agg(x), '[]'::jsonb) into lnk from (select distinct left(btrim(e), 300) x from jsonb_array_elements_text(d->'links') e where btrim(e) ~* '^https?://\S+\.\S+$') t;
  end if;
  if d ? 'hours' and jsonb_typeof(d->'hours') <> 'null' and not public._hours_ok(d->'hours') then raise exception 'bad_hours'; end if;
  if d ? 'lat' and jsonb_typeof(d->'lat') <> 'null' and not ((d->>'lat')::float between 34.4 and 35.8 and (d->>'lng')::float between 32.1 and 34.7) then raise exception 'outside_cyprus'; end if;
  if p_kind = 'venue' then
    update public.venue_submissions s set
      name = case when d ? 'name' and length(btrim(d->>'name')) >= 2 then left(btrim(d->>'name'), 120) else s.name end,
      address = case when d ? 'address' then nullif(left(btrim(d->>'address'), 160), '') else s.address end,
      district = case when d ? 'district' then nullif(d->>'district', '') else s.district end,
      lat = case when d ? 'lat' then (d->>'lat')::float else s.lat end,
      lng = case when d ? 'lng' then (d->>'lng')::float else s.lng end,
      website = case when d ? 'website' then nullif(left(btrim(d->>'website'), 300), '') else s.website end,
      phone = case when d ? 'phone' then nullif(left(btrim(d->>'phone'), 40), '') else s.phone end,
      links = case when d ? 'links' then lnk else s.links end,
      tags = case when d ? 'tags' then array(select jsonb_array_elements_text(d->'tags')) else s.tags end,
      hours = case when d ? 'hours' then nullif(d->'hours', 'null'::jsonb) else s.hours end,
      hours_lines = case when d ? 'hours_lines' then array(select jsonb_array_elements_text(d->'hours_lines')) else s.hours_lines end,
      bio = case when d ? 'bio' then nullif(left(btrim(d->>'bio'), 1000), '') else s.bio end,
      pic_url = case when d ? 'pic_url' then nullif(left(btrim(d->>'pic_url'), 400), '') else s.pic_url end
    where s.id = p_id and s.status = 'pending';
  elsif p_kind = 'act' then
    update public.act_submissions s set
      name = case when d ? 'name' and length(btrim(d->>'name')) >= 2 then left(btrim(d->>'name'), 120) else s.name end,
      descr = case when d ? 'descr' then nullif(left(btrim(d->>'descr'), 200), '') else s.descr end,
      bio = case when d ? 'bio' then nullif(left(btrim(d->>'bio'), 1000), '') else s.bio end,
      phone = case when d ? 'phone' then nullif(left(btrim(d->>'phone'), 40), '') else s.phone end,
      links = case when d ? 'links' then lnk else s.links end,
      tags = case when d ? 'tags' then array(select jsonb_array_elements_text(d->'tags')) else s.tags end,
      pic_url = case when d ? 'pic_url' then nullif(left(btrim(d->>'pic_url'), 400), '') else s.pic_url end
    where s.id = p_id and s.status = 'pending';
  else raise exception 'bad_request'; end if;
  if not found then raise exception 'not_pending'; end if;
end $$;
revoke all on function public.admin_review_save(text, uuid, jsonb) from public, anon;
grant execute on function public.admin_review_save(text, uuid, jsonb) to authenticated;

-- Leave a suggestion for later: it moves to the bottom of the list, under "Left for later", until the date (or for good with 0 days → cleared)
create or replace function public.admin_review_later(p_kind text, p_id uuid, p_days int) returns void
language plpgsql security definer set search_path = '' as $$
declare t timestamptz := case when coalesce(p_days, 0) > 0 then now() + make_interval(days => least(p_days, 90)) else null end;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind = 'venue' then update public.venue_submissions set later_until = t where id = p_id and status = 'pending';
  elsif p_kind = 'act' then update public.act_submissions set later_until = t where id = p_id and status = 'pending';
  else raise exception 'bad_request'; end if;
  if not found then raise exception 'not_pending'; end if;
end $$;
revoke all on function public.admin_review_later(text, uuid, int) from public, anon;
grant execute on function public.admin_review_later(text, uuid, int) to authenticated;

-- Approving needs what a bar needs to work on the map: a location, opening hours and a way to reach it
create or replace function public.admin_approve_submission(p_id uuid) returns text
language plpgsql security definer set search_path = 'public' as $$
declare r public.venue_submissions;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if; perform public._admin_log('admin_approve_submission', jsonb_build_object('p_id', p_id));
  select * into r from public.venue_submissions where id = p_id and status = 'pending';
  if not found then raise exception 'not_pending'; end if;
  if r.lat is null or r.lng is null then raise exception 'missing_location'; end if;
  if not public._hours_ok(r.hours) then raise exception 'missing_hours'; end if;
  if coalesce(r.website, '') = '' and coalesce(r.phone, '') = '' and jsonb_array_length(coalesce(r.links, '[]'::jsonb)) = 0 then raise exception 'missing_contact'; end if;
  return public.approve_venue_submission(p_id);
end $$;

create or replace function public.approve_venue_submission(p_id uuid) returns text
language plpgsql security definer set search_path = 'public' as $$
declare r public.venue_submissions; vid text; pinned boolean; lk jsonb;
begin
  select * into r from public.venue_submissions where id = p_id for update;
  if not found then raise exception 'unknown_submission'; end if;
  if r.status = 'approved' and r.venue_id is not null then return r.venue_id; end if;
  pinned := r.osm_ref is null;
  if r.district is null then
    select v.district into r.district from public.venues v order by (v.lat - r.lat)^2 + (v.lng - r.lng)^2 limit 1;
    r.district := coalesce(r.district, 'Paphos');
  end if;
  lk := coalesce(r.links, '[]'::jsonb);
  if coalesce(r.website, '') <> '' and not lk @> jsonb_build_array(r.website) then lk := jsonb_build_array(r.website) || lk; end if;
  if not pinned then select id into vid from public.venues where osm_ref = r.osm_ref; end if;
  if vid is null then
    vid := case when pinned then 'pin-' || replace(r.id::text, '-', '') else 'osm-' || lower(r.osm_ref) end;
    insert into public.venues (id, name, area, district, lat, lng, website, phone, links, tags, hours, bio, pic_url, source, level, hours_lines, hours_note, seed, osm_ref, kind, tier)
    values (vid, r.name, coalesce(nullif(r.address, ''), coalesce(r.district || ' district', 'Cyprus')), r.district, r.lat, r.lng, r.website, r.phone, lk, coalesce(r.tags, '{}'), r.hours,
      coalesce(r.bio, case when pinned then 'Added by a Cyprus Nights user. Not yet confirmed by the venue.' else 'Added by a Cyprus Nights user from OpenStreetMap. Not yet confirmed by the venue.' end),
      r.pic_url,
      case when pinned then 'Added by a user, checked by Cyprus Nights' else 'OpenStreetMap, added by a user, checked by Cyprus Nights' end,
      'Opening hours published',
      coalesce(r.hours_lines, case when r.hours_text is null then null else array[r.hours_text] end),
      null, true, r.osm_ref, 'bar', '1');
  end if;
  update public.venue_submissions set status = 'approved', venue_id = vid
    where (id = p_id or (not pinned and osm_ref = r.osm_ref and status = 'pending'));
  insert into public.notifications (user_id, body, kind, venue_id)
  select s.submitted_by, s.name || ' is now on the map. Is it your business?', 'venue_added', vid
  from public.venue_submissions s
  where s.venue_id = vid and (s.id = p_id or (not pinned and s.osm_ref = r.osm_ref))
    and not exists (select 1 from public.notifications n where n.user_id = s.submitted_by and n.kind = 'venue_added' and n.venue_id = vid);
  return vid;
end $$;
revoke all on function public.approve_venue_submission(uuid) from public, anon, authenticated;

create or replace function public.admin_approve_act(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare r public.act_submissions; base text; aid text; n int := 1;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if; perform public._admin_log('admin_approve_act', jsonb_build_object('p_id', p_id));
  select * into r from public.act_submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  if coalesce(r.phone, '') = '' and jsonb_array_length(coalesce(r.links, '[]'::jsonb)) = 0 then raise exception 'missing_contact'; end if;
  base := 'act-' || coalesce(nullif(btrim(regexp_replace(lower(r.name), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'new');
  base := left(base, 40); aid := base;
  while exists (select 1 from public.acts where id = aid) loop n := n + 1; aid := base || '-' || n; end loop;
  insert into public.acts (id, name, descr, bio, slot, home_venue, pic_url, links, tags)
  values (aid, r.name, r.descr, r.bio, r.slot, r.home_venue, r.pic_url, coalesce(r.links, '[]'::jsonb), coalesce(r.tags, '{}'));
  update public.act_submissions set status = 'approved', act_id = aid where id = p_id;
  if r.is_own then
    perform public._notify(r.submitted_by, r.name || ' has been approved and is now listed under Acts. If it’s your act, claim the profile to get verified and manage it.', 'act_added_own', null, aid);
  else
    perform public._notify(r.submitted_by, r.name || ' has been approved and is now listed under Acts.', 'act_added', null, aid);
  end if;
  return aid;
end $$;

-- Admins can upload a picture for a suggestion while reviewing it (folder suggest/…)
create or replace function public.may_upload_pic(p_name text) returns boolean language sql stable security definer set search_path to '' as $function$
  select case (storage.foldername(p_name))[1]
    when 'venue' then public.can_manage_venue((storage.foldername(p_name))[2])
    when 'act' then public.can_manage_act((storage.foldername(p_name))[2])
    when 'taxi' then public.can_manage_taxi((storage.foldername(p_name))[2])
    when 'show' then (storage.foldername(p_name))[2] ~ '^[0-9a-f-]{36}$' and public._may_manage_show(((storage.foldername(p_name))[2])::uuid)
    when 'actsub' then (select auth.uid()) is not null and (storage.foldername(p_name))[2] = (select auth.uid())::text
    when 'review' then ((storage.foldername(p_name))[2] = (select auth.uid())::text and public._photo_limit((select auth.uid())) > 0) or public.is_admin()
    when 'suggest' then public.is_admin()
    else false end
$function$;
