-- 005: "Add business". Signed-in people pick a public place from OpenStreetMap.
-- The add-venue edge function looks the place up on OpenStreetMap itself (so the
-- category can't be faked), records a submission, and approves bars, pubs and
-- nightclubs straight away. Everything else waits for review.

alter table public.venues add column if not exists osm_ref text unique;   -- e.g. N123456 (node), W123 (way)

alter table public.notifications
  add column if not exists kind text,
  add column if not exists venue_id text references public.venues(id) on delete cascade;

create table if not exists public.venue_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  osm_ref text not null,
  name text not null check (char_length(name) between 1 and 120),
  category text,                 -- OpenStreetMap tag, e.g. amenity=bar
  address text,
  district text,
  lat double precision not null check (lat between 34.4 and 35.8),
  lng double precision not null check (lng between 32.1 and 34.7),
  website text,
  hours_text text,               -- raw OpenStreetMap opening_hours, if any
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  venue_id text references public.venues(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (submitted_by, osm_ref)
);
create index if not exists venue_submissions_osm on public.venue_submissions (osm_ref);
alter table public.venue_submissions enable row level security;
-- People can see what they submitted. There are no insert or update policies:
-- only the add-venue edge function (service role) writes here, after checking OpenStreetMap.
create policy "own submissions read" on public.venue_submissions
  for select to authenticated using (submitted_by = (select auth.uid()));
revoke insert, update, delete on public.venue_submissions from anon, authenticated;

-- Approve a submission: create the venue (unless it already exists) and tell the
-- person who added it, so they can verify they're the owner or dismiss it.
-- Run by the edge function for bars, or by the app owner in the SQL editor for the rest:
--   select public.approve_venue_submission('<submission id>');
create or replace function public.approve_venue_submission(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare r public.venue_submissions; vid text;
begin
  select * into r from public.venue_submissions where id = p_id for update;
  if not found then raise exception 'unknown_submission'; end if;
  if r.status = 'approved' and r.venue_id is not null then return r.venue_id; end if;
  select id into vid from public.venues where osm_ref = r.osm_ref;
  if vid is null then
    vid := 'osm-' || lower(r.osm_ref);
    insert into public.venues (id, name, area, district, lat, lng, website, bio, source, level, hours_lines, hours_note, seed, osm_ref)
    values (vid, r.name, coalesce(nullif(r.address, ''), coalesce(r.district || ' district', 'Cyprus')), r.district, r.lat, r.lng, r.website,
      'Added by a Cyprus Nights user from OpenStreetMap. Not yet confirmed by the venue, and no entertainment schedule has been published in a form we can read yet.',
      'OpenStreetMap, added by a user',
      case when r.hours_text is null then 'Opening hours not published' else 'Opening hours from OpenStreetMap' end,
      case when r.hours_text is null then null else array[r.hours_text] end,
      case when r.hours_text is null then null else 'From OpenStreetMap, so they may be out of date.' end,
      true, r.osm_ref);
  end if;
  update public.venue_submissions set status = 'approved', venue_id = vid where osm_ref = r.osm_ref and status = 'pending';
  update public.venue_submissions set status = 'approved', venue_id = vid where id = p_id;
  insert into public.notifications (user_id, body, kind, venue_id)
  select s.submitted_by, s.name || ' is now on the map. Is it your business?', 'venue_added', vid
  from public.venue_submissions s
  where s.osm_ref = r.osm_ref and s.venue_id = vid
    and not exists (select 1 from public.notifications n where n.user_id = s.submitted_by and n.kind = 'venue_added' and n.venue_id = vid);
  return vid;
end $$;
revoke all on function public.approve_venue_submission(uuid) from public, anon, authenticated;
grant execute on function public.approve_venue_submission(uuid) to service_role;

-- Turn down a submission that isn't a suitable venue (run in the SQL editor).
create or replace function public.reject_venue_submission(p_id uuid)
returns void language sql security definer set search_path = public as $$
  update public.venue_submissions set status = 'rejected' where id = p_id and status = 'pending';
$$;
revoke all on function public.reject_venue_submission(uuid) from public, anon, authenticated;
grant execute on function public.reject_venue_submission(uuid) to service_role;
