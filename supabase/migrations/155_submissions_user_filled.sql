-- 155: Suggested places record which details the suggester typed in themselves (not from OpenStreetMap), so the admin knows to check them (dev note 4, 17 Dec 2026).
-- Applied as migration 'submissions_user_filled'. Saved afterwards from the database's migration history; the text below is exactly what ran.
-- Dev note 4: details the suggester typed in themselves (not from OpenStreetMap), so the admin knows to double-check them
alter table public.venue_submissions add column if not exists user_filled text[] not null default '{}';
drop function public.admin_pending_submissions();
create function public.admin_pending_submissions()
 returns table(id uuid, name text, category text, address text, district text, lat double precision, lng double precision, website text, hours_text text, osm_ref text, created_at timestamp with time zone, submitted_by_name text, phone text, links jsonb, tags text[], hours jsonb, hours_lines text[], bio text, pic_url text, later_until timestamp with time zone, user_filled text[])
 language plpgsql stable security definer set search_path to '' as $function$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select s.id, s.name, s.category, s.address, s.district, s.lat, s.lng, s.website, s.hours_text, s.osm_ref, s.created_at,
           coalesce(p.username, 'No display name yet'), s.phone, s.links, s.tags, s.hours, s.hours_lines, s.bio, s.pic_url, s.later_until, s.user_filled
    from public.venue_submissions s left join public.profiles p on p.id = s.submitted_by
    where s.status = 'pending' order by s.created_at;
end $function$;
revoke execute on function public.admin_pending_submissions() from public, anon;
grant execute on function public.admin_pending_submissions() to authenticated;
