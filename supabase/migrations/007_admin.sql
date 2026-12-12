-- 007: admins and the review queue for added businesses.
-- Admins live in their own table (not in profiles, which people can edit), with no
-- policies, so nobody can read or change it through the API. The app asks is_admin().

create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;

-- Admins are added in the Supabase SQL editor (kept out of this public file):
--   insert into public.admins (user_id) select id from auth.users where lower(email) = '<their email>';

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = (select auth.uid()));
$$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Businesses waiting for review, for the admin page
create or replace function public.admin_pending_submissions()
returns table (id uuid, name text, category text, address text, district text, lat double precision, lng double precision,
               website text, hours_text text, osm_ref text, created_at timestamptz, submitted_by_name text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select s.id, s.name, s.category, s.address, s.district, s.lat, s.lng, s.website, s.hours_text, s.osm_ref, s.created_at,
           coalesce(p.display_name, 'Visitor')
    from public.venue_submissions s left join public.profiles p on p.id = s.submitted_by
    where s.status = 'pending'
    order by s.created_at;
end $$;
revoke all on function public.admin_pending_submissions() from public, anon;
grant execute on function public.admin_pending_submissions() to authenticated;

-- Approve: creates the venue and notifies whoever added it (see approve_venue_submission)
create or replace function public.admin_approve_submission(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if not exists (select 1 from public.venue_submissions where id = p_id and status = 'pending') then raise exception 'not_pending'; end if;
  return public.approve_venue_submission(p_id);
end $$;
revoke all on function public.admin_approve_submission(uuid) from public, anon;
grant execute on function public.admin_approve_submission(uuid) to authenticated;

-- Decline: the place leaves the queue and the person who added it sees "Not added"
create or replace function public.admin_decline_submission(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.venue_submissions set status = 'rejected' where id = p_id and status = 'pending';
  if not found then raise exception 'not_pending'; end if;
end $$;
revoke all on function public.admin_decline_submission(uuid) from public, anon;
grant execute on function public.admin_decline_submission(uuid) to authenticated;
