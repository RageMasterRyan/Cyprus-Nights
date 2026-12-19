-- 194: Owners (and admins) can move their venue's pin.
-- The pin is where people check in, so it matters. The old spot is kept in venue_old_locations, and the
-- listing matcher treats a listing near the old spot like one near the new spot, so event listings that
-- still use the old address keep landing on this venue.

create table if not exists public.venue_old_locations (
  id bigint generated always as identity primary key,
  venue_id text not null references public.venues(id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  moved_at timestamptz not null default now(),
  moved_by uuid
);
create index if not exists venue_old_locations_venue on public.venue_old_locations (venue_id);
alter table public.venue_old_locations enable row level security; -- no policies: only through functions

create or replace function public.set_venue_location(p_venue text, p_lat double precision, p_lng double precision)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v public.venues; moved double precision; adm boolean := public.is_admin();
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  select * into v from public.venues where id = p_venue;
  if not found then raise exception 'not_found'; end if;
  if not (adm or public.can_manage_venue(p_venue)) then raise exception 'not_owner'; end if;
  if p_lat is null or p_lng is null or p_lat not between 34.4 and 35.8 or p_lng not between 32.0 and 34.7 then raise exception 'not_in_cyprus'; end if;
  moved := case when v.lat is null then null else 6371000 * 2 * asin(sqrt(power(sin(radians(p_lat - v.lat)/2),2) + cos(radians(v.lat))*cos(radians(p_lat))*power(sin(radians(p_lng - v.lng)/2),2))) end;
  if v.lat is not null and moved >= 10 then
    insert into public.venue_old_locations (venue_id, lat, lng, moved_by) values (p_venue, v.lat, v.lng, (select auth.uid()));
  end if;
  update public.venues set lat = p_lat, lng = p_lng where id = p_venue;
  if adm then perform public._admin_log('set_venue_location', jsonb_build_object('p_venue', p_venue, 'from', jsonb_build_array(v.lat, v.lng), 'to', jsonb_build_array(p_lat, p_lng))); end if;
  return jsonb_build_object('ok', true, 'moved_m', round(coalesce(moved, 0)::numeric));
end $$;
revoke all on function public.set_venue_location(text, double precision, double precision) from public, anon;
grant execute on function public.set_venue_location(text, double precision, double precision) to authenticated;

-- distance from a point to a venue: the nearest of its current pin and any old pins
create or replace function public._venue_dist(p_venue text, p_vlat double precision, p_vlng double precision, p_lat double precision, p_lng double precision)
returns double precision language sql stable set search_path = '' as $$
  select min(d) from (
    select 6371000 * 2 * asin(sqrt(power(sin(radians(p_vlat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(p_vlat))*power(sin(radians(p_vlng - p_lng)/2),2))) d
    union all
    select 6371000 * 2 * asin(sqrt(power(sin(radians(o.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(o.lat))*power(sin(radians(o.lng - p_lng)/2),2)))
      from public.venue_old_locations o where o.venue_id = p_venue) x
$$;

do $$ declare src text; begin
  src := pg_get_functiondef('public._venue_for_listing(text,double precision,double precision,text)'::regprocedure);
  src := replace(src,
    'case when p_lat is null or v.lat is null then null
                else 6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2))) end dist',
    'case when p_lat is null or v.lat is null then null
                else public._venue_dist(v.id, v.lat, v.lng, p_lat, p_lng) end dist');
  if position('_venue_dist' in src) = 0 then raise exception 'matcher text not found'; end if;
  execute src;
end $$;
