-- 006: places that aren't on OpenStreetMap can be added by dropping a pin.
-- These have no osm_ref and always wait for review, whatever type the person chose.

alter table public.venue_submissions alter column osm_ref drop not null;

create or replace function public.approve_venue_submission(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.venue_submissions; vid text; pinned boolean;
begin
  select * into r from public.venue_submissions where id = p_id for update;
  if not found then raise exception 'unknown_submission'; end if;
  if r.status = 'approved' and r.venue_id is not null then return r.venue_id; end if;
  pinned := r.osm_ref is null;
  -- Every venue needs a district; when the address didn't give one, use the nearest venue's
  if r.district is null then
    select v.district into r.district from public.venues v order by (v.lat - r.lat)^2 + (v.lng - r.lng)^2 limit 1;
    r.district := coalesce(r.district, 'Paphos');
  end if;
  if not pinned then select id into vid from public.venues where osm_ref = r.osm_ref; end if;
  if vid is null then
    vid := case when pinned then 'pin-' || replace(r.id::text, '-', '') else 'osm-' || lower(r.osm_ref) end;
    insert into public.venues (id, name, area, district, lat, lng, website, bio, source, level, hours_lines, hours_note, seed, osm_ref)
    values (vid, r.name, coalesce(nullif(r.address, ''), coalesce(r.district || ' district', 'Cyprus')), r.district, r.lat, r.lng, r.website,
      case when pinned then 'Added by a Cyprus Nights user. Not yet confirmed by the venue, and no entertainment schedule has been published in a form we can read yet.'
           else 'Added by a Cyprus Nights user from OpenStreetMap. Not yet confirmed by the venue, and no entertainment schedule has been published in a form we can read yet.' end,
      case when pinned then 'Added by a user' else 'OpenStreetMap, added by a user' end,
      case when r.hours_text is null then 'Opening hours not published' else 'Opening hours from OpenStreetMap' end,
      case when r.hours_text is null then null else array[r.hours_text] end,
      case when r.hours_text is null then null else 'From OpenStreetMap, so they may be out of date.' end,
      true, r.osm_ref);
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
grant execute on function public.approve_venue_submission(uuid) to service_role;
