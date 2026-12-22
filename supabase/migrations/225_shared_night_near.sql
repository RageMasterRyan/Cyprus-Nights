-- 225: the "share my night" link page (night.html) draws its own map from our own street files, so the position no longer goes to
-- OpenStreetMap. night_public now also returns the listed places within about 600 m of the last position (near: name, position,
-- metres away), so whoever has the link sees "Near The Meeting Bar" and some names on the map. Everything else is as before.
create or replace function public.night_public(p_token text) returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare t public.night_tracks; nm text; nr jsonb;
begin
  if p_token is null or length(p_token) < 20 then return jsonb_build_object('live', false); end if;
  select * into t from public.night_tracks where share_token = p_token and ended_at is null and now() < stop_at;
  if not found then return jsonb_build_object('live', false); end if;
  select username into nm from public.profiles where id = t.user_id;
  select jsonb_agg(jsonb_build_object('n', x.name, 'lat', x.lat, 'lng', x.lng, 'm', x.m) order by x.m) into nr from (
    select v.name, v.lat, v.lng,
      round(6371000 * 2 * asin(sqrt(power(sin(radians(v.lat - t.last_lat)/2),2) + cos(radians(t.last_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - t.last_lng)/2),2))))::int m
    from public.venues v
    where not coalesce(v.hidden, false) and not coalesce(v.test_only, false)
      and v.lat between t.last_lat - 0.0055 and t.last_lat + 0.0055 and v.lng between t.last_lng - 0.0066 and t.last_lng + 0.0066
    order by m limit 14) x;
  return jsonb_build_object('live', true, 'name', nm, 'lat', t.last_lat, 'lng', t.last_lng, 'acc', t.last_acc, 'at', t.last_at,
    'battery', t.battery, 'stop_at', t.stop_at, 'started_at', t.started_at, 'near', coalesce(nr, '[]'::jsonb),
    'place', (select v.name from public.visits vi join public.venues v on v.id = vi.venue_id
               where vi.user_id = t.user_id and vi.left_at is null and vi.started_at >= t.started_at - interval '6 hours'
               order by vi.started_at desc limit 1));
end $$;
