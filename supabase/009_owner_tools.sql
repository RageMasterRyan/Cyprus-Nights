-- 009: owner and act tools saved in the database.
-- Profile edits, posting shows, booking requests between bars and acts, cancelling,
-- show details and comments, and pictures (Supabase Storage bucket "pics").
-- Every change goes through a security-definer function that checks who you are.
-- Row-level security is not loosened.
--
-- The rules (same as the old test tools):
--  * A verified bar owner posts shows straight to the schedule. If a performer on it has
--    claimed their act profile (and it is not the same person), the act must confirm first.
--  * A verified act posting at a bar nobody has claimed goes public straight away.
--    At a claimed bar, the owner must confirm. A bar that is not listed yet is kept as "unlisted".
--  * A weekly slot fills the next 8 weeks and replaces automatic "every week" listings for that day.
--  * Cancelling overrides every other source and tells the other side.

alter table public.booking_requests add column if not exists auto boolean not null default false;
alter table public.notifications add column if not exists act_id text references public.acts(id) on delete cascade;

-- ---------- private helpers (not callable through the API) ----------
create or replace function public.cy_today() returns date
language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Nicosia')::date $$;

create or replace function public._notify(p_user uuid, p_body text, p_kind text, p_venue text, p_act text)
returns void language sql set search_path = '' as $$
  insert into public.notifications (user_id, body, kind, venue_id, act_id)
  select p_user, left(p_body, 400), p_kind, p_venue, p_act where p_user is not null
$$;

create or replace function public._when_text(p_recurrence text, p_weekday int, p_date date) returns text
language sql immutable set search_path = '' as $$
  select case when p_recurrence = 'weekly'
    then 'every ' || (array['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'])[p_weekday + 1]
    else to_char(p_date, 'FMDay FMDD FMMonth') end
$$;

-- Checks a show's details; raises a short error code the app turns into plain English.
create or replace function public._check_show(p_title text, p_time text, p_recurrence text, p_weekday int, p_date date)
returns void language plpgsql stable set search_path = '' as $$
begin
  if coalesce(btrim(p_title), '') = '' or length(p_title) > 160 then raise exception 'bad_title'; end if;
  if coalesce(btrim(p_time), '') = '' or length(p_time) > 40 then raise exception 'bad_time'; end if;
  if p_recurrence = 'weekly' then
    if p_weekday is null or p_weekday not between 0 and 6 then raise exception 'bad_day'; end if;
  elsif p_recurrence = 'once' then
    if p_date is null or p_date < public.cy_today() or p_date > public.cy_today() + 400 then raise exception 'bad_date'; end if;
  else raise exception 'bad_kind'; end if;
end $$;

-- Puts shows on the public schedule. Returns how many were added and how many automatic listings were replaced.
create or replace function public._publish(p_venue text, p_acts text[], p_title text, p_time text, p_source text,
  p_by uuid, p_series text, p_recurrence text, p_weekday int, p_date date)
returns jsonb language plpgsql set search_path = '' as $$
declare n_add int; n_rm int := 0; t date := public.cy_today();
begin
  insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, series_id)
  select p_venue, coalesce(p_acts, '{}'), btrim(p_title), d, btrim(p_time), p_source, p_by, p_series
  from (
    select p_date as d where p_recurrence = 'once'
    union all
    select g::date from generate_series(t, t + 55, interval '1 day') g
    where p_recurrence = 'weekly' and extract(dow from g)::int = p_weekday
  ) x;
  get diagnostics n_add = row_count;
  if p_recurrence = 'weekly' then
    update public.events set cancelled_at = now()
    where venue_id = p_venue and posted_by is null and cancelled_at is null and event_date >= t
      and extract(dow from event_date)::int = p_weekday
      and time_text ~* 'regular weekly slot|every |Mon, Wed and Fri';
    get diagnostics n_rm = row_count;
  end if;
  return jsonb_build_object('added', n_add, 'removed', n_rm);
end $$;

revoke all on function public._notify(uuid,text,text,text,text) from public, anon, authenticated;
revoke all on function public._when_text(text,int,date) from public, anon, authenticated;
revoke all on function public._check_show(text,text,text,int,date) from public, anon, authenticated;
revoke all on function public._publish(text,text[],text,text,text,uuid,text,text,int,date) from public, anon, authenticated;

-- Only pictures uploaded to this project's "pics" bucket, in the profile's own folder, are accepted.
create or replace function public._pic_ok(p_url text, p_folder text) returns boolean
language sql immutable set search_path = '' as $$
  select p_url is null or p_url = ''
    or (left(p_url, length('https://wisabofypanacfgxlcmf.supabase.co/storage/v1/object/public/pics/' || p_folder || '/'))
        = 'https://wisabofypanacfgxlcmf.supabase.co/storage/v1/object/public/pics/' || p_folder || '/'
        and p_url !~ '\.\.' and length(p_url) < 400)
$$;
revoke all on function public._pic_ok(text,text) from public, anon, authenticated;

-- ---------- profiles ----------
create or replace function public.save_venue_profile(p_id text, p_name text, p_area text, p_phone text, p_bio text,
  p_publish_hours boolean, p_hours jsonb, p_hours_lines text[], p_booking_url text, p_pic_url text)
returns void language plpgsql security definer set search_path = '' as $$
declare i int; x jsonb;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.owns_venue(p_id) then raise exception 'not_owner'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_area,'')) > 80 or length(coalesce(p_phone,'')) > 30 or length(coalesce(p_bio,'')) > 500 then raise exception 'too_long'; end if;
  if p_booking_url is not null and p_booking_url <> '' and (p_booking_url !~ '^https://' or length(p_booking_url) > 300) then raise exception 'bad_link'; end if;
  if not public._pic_ok(p_pic_url, 'venue/' || p_id) then raise exception 'bad_picture'; end if;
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
    hours = case when p_publish_hours then p_hours else null end,
    hours_lines = case when p_publish_hours then p_hours_lines[1:7] else null end,
    hours_note = case when p_publish_hours then 'Hours set by the verified owner.' else null end,
    level = case when p_publish_hours then 'Opening hours published by the owner' else 'Opening hours not published' end
  where id = p_id;
end $$;

create or replace function public.save_act_profile(p_id text, p_name text, p_descr text, p_bio text, p_pic_url text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.owns_act(p_id) then raise exception 'not_owner'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_descr,'')) > 80 or length(coalesce(p_bio,'')) > 500 then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'act/' || p_id) then raise exception 'bad_picture'; end if;
  update public.acts set name = btrim(p_name), descr = coalesce(nullif(btrim(p_descr), ''), descr),
    bio = nullif(btrim(p_bio), ''), pic_url = nullif(p_pic_url, '')
  where id = p_id;
end $$;

-- ---------- posting shows ----------
-- A bar owner adds a show. p_act is a listed act or null.
create or replace function public.owner_post_show(p_venue text, p_act text, p_title text, p_time text,
  p_recurrence text, p_weekday int, p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); a_owner uuid; vname text; rid uuid; res jsonb;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.owns_venue(p_venue) then raise exception 'not_owner'; end if;
  perform public._check_show(p_title, p_time, p_recurrence, p_weekday, p_date);
  select name into vname from public.venues where id = p_venue;
  if p_act is not null then
    select claimed_by into a_owner from public.acts where id = p_act;
    if not found then raise exception 'unknown_act'; end if;
  end if;
  if a_owner is not null and a_owner <> uid then
    insert into public.booking_requests (requested_by, from_side, act_id, venue_id, recurrence, weekday, event_date, time_text, title)
    values (uid, 'bar', p_act, p_venue, p_recurrence, case when p_recurrence='weekly' then p_weekday end,
            case when p_recurrence='once' then p_date end, btrim(p_time), btrim(p_title))
    returning id into rid;
    perform public._notify(a_owner, vname || ' asked you to confirm “' || btrim(p_title) || '” (' || public._when_text(p_recurrence, p_weekday, p_date) || ').', 'booking_request', p_venue, p_act);
    return jsonb_build_object('status', 'sent', 'id', rid);
  end if;
  res := public._publish(p_venue, case when p_act is null then '{}'::text[] else array[p_act] end, p_title, p_time,
    'owner', uid, gen_random_uuid()::text, p_recurrence, p_weekday, p_date);
  return res || jsonb_build_object('status', 'published');
end $$;

-- An act adds a show at a bar. p_venue is a listed bar, or null with p_venue_name for a bar that isn't listed yet.
create or replace function public.act_post_show(p_act text, p_venue text, p_venue_name text, p_title text, p_time text,
  p_recurrence text, p_weekday int, p_date date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v_owner uuid; aname text; rid uuid; res jsonb; found_v boolean;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.owns_act(p_act) then raise exception 'not_owner'; end if;
  perform public._check_show(p_title, p_time, p_recurrence, p_weekday, p_date);
  select name into aname from public.acts where id = p_act;
  if p_venue is null then
    if coalesce(btrim(p_venue_name), '') = '' or length(p_venue_name) > 100 then raise exception 'bad_venue'; end if;
    insert into public.booking_requests (requested_by, from_side, act_id, venue_name_text, recurrence, weekday, event_date, time_text, title, status)
    values (uid, 'act', p_act, btrim(p_venue_name), p_recurrence, case when p_recurrence='weekly' then p_weekday end,
            case when p_recurrence='once' then p_date end, btrim(p_time), btrim(p_title), 'unlisted')
    returning id into rid;
    return jsonb_build_object('status', 'unlisted', 'id', rid);
  end if;
  select claimed_by, true into v_owner, found_v from public.venues where id = p_venue;
  if not coalesce(found_v, false) then raise exception 'unknown_venue'; end if;
  insert into public.booking_requests (requested_by, from_side, act_id, venue_id, recurrence, weekday, event_date, time_text, title, status, auto)
  values (uid, 'act', p_act, p_venue, p_recurrence, case when p_recurrence='weekly' then p_weekday end,
          case when p_recurrence='once' then p_date end, btrim(p_time), btrim(p_title),
          case when v_owner is null or v_owner = uid then 'confirmed' else 'pending' end, v_owner is null or v_owner = uid)
  returning id into rid;
  if v_owner is null or v_owner = uid then
    res := public._publish(p_venue, array[p_act], p_title, p_time, 'act', uid, rid::text, p_recurrence, p_weekday, p_date);
    return res || jsonb_build_object('status', 'published', 'id', rid);
  end if;
  perform public._notify(v_owner, aname || ' sent you a show to confirm: “' || btrim(p_title) || '” (' || public._when_text(p_recurrence, p_weekday, p_date) || ').', 'booking_request', p_venue, p_act);
  return jsonb_build_object('status', 'sent', 'id', rid);
end $$;

-- The other side confirms or declines a request.
create or replace function public.respond_booking(p_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); r public.booking_requests; who text; res jsonb := '{}'::jsonb;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into r from public.booking_requests where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if not ((r.from_side = 'act' and r.venue_id is not null and public.owns_venue(r.venue_id))
       or (r.from_side = 'bar' and public.owns_act(r.act_id))) then raise exception 'not_allowed'; end if;
  if r.status <> 'pending' then raise exception 'already_answered'; end if;
  if r.from_side = 'act' then select name into who from public.venues where id = r.venue_id;
  else select name into who from public.acts where id = r.act_id; end if;
  if p_accept then
    if r.recurrence = 'once' and r.event_date < public.cy_today() then raise exception 'too_late'; end if;
    res := public._publish(r.venue_id, array[r.act_id], r.title, r.time_text,
      case when r.from_side = 'act' then 'act_confirmed' else 'bar_confirmed' end,
      uid, r.id::text, r.recurrence, r.weekday, r.event_date);
    update public.booking_requests set status = 'confirmed' where id = r.id;
    perform public._notify(r.requested_by, who || ' confirmed “' || r.title || '” (' || public._when_text(r.recurrence, r.weekday, r.event_date) || '). It is now on the public schedule.', 'booking_reply', r.venue_id, r.act_id);
  else
    update public.booking_requests set status = 'declined' where id = r.id;
    perform public._notify(r.requested_by, who || ' declined “' || r.title || '” (' || public._when_text(r.recurrence, r.weekday, r.event_date) || ').', 'booking_reply', r.venue_id, r.act_id);
  end if;
  return res || jsonb_build_object('status', case when p_accept then 'confirmed' else 'declined' end);
end $$;

-- Cancel shows. p_as is 'venue' (the bar owner) or 'act' (a performer on every one of the shows).
create or replace function public.cancel_shows(p_ids uuid[], p_as text)
returns int language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); n int; e record; me text; t date := public.cy_today();
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_as not in ('venue','act') or coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 400 then raise exception 'bad_request'; end if;
  if exists (
    select 1 from public.events ev where ev.id = any(p_ids) and (ev.cancelled_at is not null
      or (p_as = 'venue' and not public.owns_venue(ev.venue_id))
      or (p_as = 'act' and not exists (select 1 from public.acts a where a.id = any(ev.act_ids) and a.claimed_by = uid))))
  or (select count(*) from public.events where id = any(p_ids)) <> (select count(distinct x) from unnest(p_ids) x)
  then raise exception 'not_allowed'; end if;

  update public.events set cancelled_at = now() where id = any(p_ids);
  get diagnostics n = row_count;

  -- Tell the other side, once per show title and venue.
  for e in
    select ev.venue_id, ev.title, ev.act_ids, count(*) c, min(ev.event_date) d
    from public.events ev where ev.id = any(p_ids) group by ev.venue_id, ev.title, ev.act_ids
  loop
    if p_as = 'venue' then
      select name into me from public.venues where id = e.venue_id;
      perform public._notify(a.claimed_by, me || ' cancelled “' || e.title || '” (' ||
        case when e.c = 1 then to_char(e.d, 'FMDay FMDD FMMonth') else e.c || ' dates from ' || to_char(e.d, 'FMDD FMMonth') end || ').', 'show_cancelled', e.venue_id, a.id)
      from public.acts a where a.id = any(e.act_ids) and a.claimed_by is not null and a.claimed_by <> uid;
    else
      select a.name into me from public.acts a where a.id = any(e.act_ids) and a.claimed_by = uid limit 1;
      perform public._notify(v.claimed_by, me || ' cancelled “' || e.title || '” (' ||
        case when e.c = 1 then to_char(e.d, 'FMDay FMDD FMMonth') else e.c || ' dates from ' || to_char(e.d, 'FMDD FMMonth') end || ').', 'show_cancelled', e.venue_id, null)
      from public.venues v where v.id = e.venue_id and v.claimed_by is not null and v.claimed_by <> uid;
    end if;
  end loop;

  -- A request whose shows are all cancelled now reads "Cancelled".
  update public.booking_requests br set status = 'cancelled'
  where br.status = 'confirmed' and br.id::text in (select series_id from public.events where id = any(p_ids) and series_id is not null)
    and not exists (select 1 from public.events ev where ev.series_id = br.id::text and ev.cancelled_at is null and ev.event_date >= t);
  return n;
end $$;

-- ---------- show details and comments ----------
create or replace function public._may_manage_show(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events ev where ev.id = p_event and ev.cancelled_at is null and (public.owns_venue(ev.venue_id)
    or exists (select 1 from public.acts a where a.id = any(ev.act_ids) and a.claimed_by = (select auth.uid()))))
$$;
revoke all on function public._may_manage_show(uuid) from public, anon;
grant execute on function public._may_manage_show(uuid) to authenticated;

create or replace function public.save_show_details(p_event uuid, p_descr text, p_pic_url text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public._may_manage_show(p_event) then raise exception 'not_allowed'; end if;
  if length(coalesce(p_descr, '')) > 600 then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'show/' || p_event) then raise exception 'bad_picture'; end if;
  update public.events set descr = nullif(btrim(p_descr), ''), pic_url = nullif(p_pic_url, '') where id = p_event;
end $$;

create or replace function public.post_show_comment(p_event uuid, p_as_kind text, p_as_id text, p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); nm text; cid uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if coalesce(btrim(p_body), '') = '' or length(p_body) > 500 then raise exception 'bad_body'; end if;
  if p_as_kind = 'venue' then
    if not public.owns_venue(p_as_id) or not exists (select 1 from public.events where id = p_event and venue_id = p_as_id and cancelled_at is null) then raise exception 'not_allowed'; end if;
    select name into nm from public.venues where id = p_as_id;
  elsif p_as_kind = 'act' then
    if not public.owns_act(p_as_id) or not exists (select 1 from public.events where id = p_event and p_as_id = any(act_ids) and cancelled_at is null) then raise exception 'not_allowed'; end if;
    select name into nm from public.acts where id = p_as_id;
  else raise exception 'bad_kind'; end if;
  insert into public.show_comments (event_id, user_id, as_kind, as_id, author_name, body)
  values (p_event, uid, p_as_kind, p_as_id, nm, btrim(p_body)) returning id into cid;
  return cid;
end $$;

revoke all on function public.save_venue_profile(text,text,text,text,text,boolean,jsonb,text[],text,text) from public, anon;
revoke all on function public.save_act_profile(text,text,text,text,text) from public, anon;
revoke all on function public.owner_post_show(text,text,text,text,text,int,date) from public, anon;
revoke all on function public.act_post_show(text,text,text,text,text,text,int,date) from public, anon;
revoke all on function public.respond_booking(uuid,boolean) from public, anon;
revoke all on function public.cancel_shows(uuid[],text) from public, anon;
revoke all on function public.save_show_details(uuid,text,text) from public, anon;
revoke all on function public.post_show_comment(uuid,text,text,text) from public, anon;
grant execute on function public.save_venue_profile(text,text,text,text,text,boolean,jsonb,text[],text,text) to authenticated;
grant execute on function public.save_act_profile(text,text,text,text,text) to authenticated;
grant execute on function public.owner_post_show(text,text,text,text,text,int,date) to authenticated;
grant execute on function public.act_post_show(text,text,text,text,text,text,int,date) to authenticated;
grant execute on function public.respond_booking(uuid,boolean) to authenticated;
grant execute on function public.cancel_shows(uuid[],text) to authenticated;
grant execute on function public.save_show_details(uuid,text,text) to authenticated;
grant execute on function public.post_show_comment(uuid,text,text,text) to authenticated;

-- ---------- pictures ----------
-- Public bucket: anyone can view. Only the verified owner of a profile (or a show) can upload into its folder:
--   venue/<venue id>/..., act/<act id>/..., show/<event id>/...
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pics', 'pics', true, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

create or replace function public.may_upload_pic(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case (storage.foldername(p_name))[1]
    when 'venue' then public.owns_venue((storage.foldername(p_name))[2])
    when 'act' then public.owns_act((storage.foldername(p_name))[2])
    when 'show' then (storage.foldername(p_name))[2] ~ '^[0-9a-f-]{36}$' and public._may_manage_show(((storage.foldername(p_name))[2])::uuid)
    else false end
$$;
revoke all on function public.may_upload_pic(text) from public, anon;
grant execute on function public.may_upload_pic(text) to authenticated;

drop policy if exists "pics owner upload" on storage.objects;
create policy "pics owner upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'pics' and public.may_upload_pic(name));
drop policy if exists "pics owner delete" on storage.objects;
create policy "pics owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'pics' and public.may_upload_pic(name));
