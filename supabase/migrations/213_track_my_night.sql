-- 213: Track my night (dev note 27, plan docs/plans/TRACK_MY_NIGHT.md, built 22 Dec 2026).
-- The phone app records where the person goes until a stop time they choose. Points are stored on our server
-- (so the night can be seen from a computer next day), checked in/out of places automatically by the app using
-- the normal start_visit / visit_ping rules, and optionally shared live with chosen friends or a private link.
-- Privacy (owner's decisions, 21 Dec 2026):
--   * Only the person, the friends they chose (while the night is live) and the private-link holder (while live)
--     can see it. No read policies for anyone else; everything goes through these functions.
--   * Cyprus Nights admins can look (support/troubleshooting/anonymous stats) only through admin_nights /
--     admin_night, which check is_admin() and write every look to admin_log.
--   * Deleting is a real delete (no soft delete). Rows go when the account is deleted (on delete cascade).
-- Storage: raw points (night_points) are kept only while a night is live. When it ends, _night_pack turns them
-- into one small jsonb (first point + integer deltas: ~5 KB a night) in night_tracks.route and deletes the raw rows.

alter table public.profiles add column if not exists night_ok_at timestamptz; -- agreed to the first-use screen
alter table public.visits add column if not exists via text;                  -- 'track' = checked in automatically by Track my night

create table if not exists public.night_tracks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  started_at timestamptz not null default now(),
  stop_at timestamptz not null,
  ended_at timestamptz,
  end_reason text,                       -- 'stopped' | 'stop_time' | 'quiet' (phone went quiet for 3 h)
  last_at timestamptz, last_lat double precision, last_lng double precision, last_acc double precision,
  battery int,                           -- phone battery %, for the share page
  share_token text unique,               -- private link; null = off
  share_friends uuid[] not null default '{}',
  route jsonb,                           -- packed route after the night ends
  n_points int not null default 0
);
create index if not exists night_tracks_user on public.night_tracks(user_id, started_at desc);
create index if not exists night_tracks_live on public.night_tracks(ended_at) where ended_at is null;
alter table public.night_tracks enable row level security;

create table if not exists public.night_points (
  track_id uuid not null references public.night_tracks(id) on delete cascade,
  at timestamptz not null, lat double precision not null, lng double precision not null, acc double precision
);
create index if not exists night_points_track on public.night_points(track_id, at);
alter table public.night_points enable row level security;

-- Packs a finished night's points into night_tracks.route: {"o":[lat*1e5, lng*1e5, epoch s], "d":[[dlat,dlng,ds],...]}
create or replace function public._night_pack(p_track uuid) returns void language plpgsql security definer set search_path = '' as $$
declare r jsonb; n int;
begin
  with p as (
    select round(lat * 1e5)::bigint la, round(lng * 1e5)::bigint lo, extract(epoch from at)::bigint t,
           row_number() over (order by at) rn
    from public.night_points where track_id = p_track),
  d as (select rn, la, lo, t, la - lag(la) over (order by rn) dla, lo - lag(lo) over (order by rn) dlo, t - lag(t) over (order by rn) dt from p)
  select jsonb_build_object('o', (select jsonb_build_array(la, lo, t) from d where rn = 1),
                            'd', coalesce((select jsonb_agg(jsonb_build_array(dla, dlo, dt) order by rn) from d where rn > 1), '[]'::jsonb)),
         (select count(*) from p)
    into r, n;
  update public.night_tracks t set route = case when n > 0 then r else t.route end,
         n_points = greatest(t.n_points, n) where t.id = p_track;
  delete from public.night_points where track_id = p_track;
end $$;

create or replace function public._night_end(p_track uuid, p_why text) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.night_tracks set ended_at = coalesce(ended_at, least(now(), stop_at)), end_reason = coalesce(end_reason, p_why), share_token = null
   where id = p_track;
  perform public._night_pack(p_track);
end $$;

-- Every 5 minutes: end nights past their stop time, or whose phone has sent nothing for 3 hours
create or replace function public._night_finish() returns void language plpgsql security definer set search_path = '' as $$
declare t record;
begin
  for t in select id, case when now() >= stop_at then 'stop_time' else 'quiet' end why from public.night_tracks
           where ended_at is null and (now() >= stop_at or coalesce(last_at, started_at) < now() - interval '3 hours') loop
    perform public._night_end(t.id, t.why);
  end loop;
end $$;

create or replace function public.night_consent() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  update public.profiles set night_ok_at = coalesce(night_ok_at, now()) where id = auth.uid();
end $$;

create or replace function public._night_row(t public.night_tracks) returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', t.id, 'started_at', t.started_at, 'stop_at', t.stop_at, 'ended_at', t.ended_at, 'end_reason', t.end_reason,
    'last_at', t.last_at, 'battery', t.battery, 'share', t.share_token, 'n', t.n_points,
    'friends', coalesce((select jsonb_agg(p.username order by lower(p.username)) from public.profiles p where p.id = any(t.share_friends)), '[]'::jsonb))
$$;

-- Start (or return the night already running). Stop time: between 10 minutes and 18 hours from now.
create or replace function public.night_start(p_stop_at timestamptz) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); t public.night_tracks;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from public.profiles where id = uid and night_ok_at is not null) then raise exception 'consent_required'; end if;
  if p_stop_at < now() + interval '10 minutes' or p_stop_at > now() + interval '18 hours' then raise exception 'bad_stop_time'; end if;
  perform public._night_finish();
  select * into t from public.night_tracks where user_id = uid and ended_at is null order by started_at desc limit 1;
  if found then
    update public.night_tracks set stop_at = p_stop_at where id = t.id returning * into t;
  else
    if (select count(*) from public.night_tracks where user_id = uid and started_at > now() - interval '1 day') >= 6 then raise exception 'too_many'; end if;
    insert into public.night_tracks (user_id, stop_at) values (uid, p_stop_at) returning * into t;
  end if;
  return public._night_row(t);
end $$;

create or replace function public.night_set_stop(p_track uuid, p_stop_at timestamptz) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.night_tracks;
begin
  if p_stop_at < now() + interval '5 minutes' or p_stop_at > now() + interval '18 hours' then raise exception 'bad_stop_time'; end if;
  update public.night_tracks set stop_at = p_stop_at where id = p_track and user_id = auth.uid() and ended_at is null returning * into t;
  if not found then raise exception 'not_live'; end if;
  return public._night_row(t);
end $$;

create or replace function public.night_stop(p_track uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.night_tracks where id = p_track and user_id = auth.uid()) then raise exception 'unknown_night'; end if;
  perform public._night_end(p_track, 'stopped');
end $$;

-- The phone sends its points in batches (every 1-2 minutes): [{"t": epoch ms, "lat":..,"lng":..,"acc":..}, ...]
create or replace function public.night_push(p_track uuid, p_points jsonb, p_battery int default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.night_tracks; n int; lp jsonb;
begin
  select * into t from public.night_tracks where id = p_track and user_id = auth.uid() for update;
  if not found then raise exception 'unknown_night'; end if;
  if t.ended_at is not null then return jsonb_build_object('status', 'ended', 'stop_at', t.stop_at); end if;
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) > 600 then raise exception 'bad_points'; end if;
  insert into public.night_points (track_id, at, lat, lng, acc)
    select p_track, to_timestamp((x->>'t')::double precision / 1000), (x->>'lat')::double precision, (x->>'lng')::double precision, nullif(x->>'acc','')::double precision
    from jsonb_array_elements(p_points) x
    where (x->>'lat')::double precision between 34 and 36.2 and (x->>'lng')::double precision between 32 and 34.8   -- Cyprus only
      and to_timestamp((x->>'t')::double precision / 1000) between t.started_at - interval '2 minutes' and least(now() + interval '2 minutes', t.stop_at);
  get diagnostics n = row_count;
  select x into lp from jsonb_array_elements(p_points) x order by (x->>'t')::double precision desc limit 1;
  update public.night_tracks set n_points = n_points + n,
     battery = coalesce(p_battery, battery),
     last_at = case when n > 0 then greatest(coalesce(last_at, '-infinity'), to_timestamp((lp->>'t')::double precision / 1000)) else last_at end,
     last_lat = case when n > 0 then (lp->>'lat')::double precision else last_lat end,
     last_lng = case when n > 0 then (lp->>'lng')::double precision else last_lng end,
     last_acc = case when n > 0 then nullif(lp->>'acc','')::double precision else last_acc end
   where id = p_track returning * into t;
  if now() >= t.stop_at then perform public._night_end(p_track, 'stop_time'); return jsonb_build_object('status', 'ended', 'stop_at', t.stop_at); end if;
  return jsonb_build_object('status', 'live', 'stop_at', t.stop_at, 'saved', n);
end $$;

-- Private link on/off. The token is long and random; it shows nothing once the night ends.
create or replace function public.night_share_link(p_track uuid, p_on boolean) returns text language plpgsql security definer set search_path = '' as $$
declare tok text;
begin
  if p_on then tok := translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_'); end if;
  update public.night_tracks set share_token = tok where id = p_track and user_id = auth.uid() and ended_at is null;
  if not found then raise exception 'not_live'; end if;
  return tok;
end $$;

-- Share live with chosen friends (usernames; must be friends)
create or replace function public.night_share_friends(p_track uuid, p_names text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); ids uuid[]; t public.night_tracks;
begin
  select coalesce(array_agg(p.id), '{}') into ids from public.profiles p
   where lower(p.username) = any(select lower(x) from unnest(coalesce(p_names, '{}')) x) and public._is_friend(uid, p.id);
  update public.night_tracks set share_friends = ids where id = p_track and user_id = uid and ended_at is null returning * into t;
  if not found then raise exception 'not_live'; end if;
  return public._night_row(t);
end $$;

-- What the private link page shows (anyone with the link, only while the night is live)
create or replace function public.night_public(p_token text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.night_tracks; nm text;
begin
  if p_token is null or length(p_token) < 20 then return jsonb_build_object('live', false); end if;
  select * into t from public.night_tracks where share_token = p_token and ended_at is null and now() < stop_at;
  if not found then return jsonb_build_object('live', false); end if;
  select username into nm from public.profiles where id = t.user_id;
  return jsonb_build_object('live', true, 'name', nm, 'lat', t.last_lat, 'lng', t.last_lng, 'acc', t.last_acc, 'at', t.last_at,
    'battery', t.battery, 'stop_at', t.stop_at, 'started_at', t.started_at,
    'place', (select v.name from public.visits vi join public.venues v on v.id = vi.venue_id
               where vi.user_id = t.user_id and vi.left_at is null and vi.started_at >= t.started_at - interval '6 hours'
               order by vi.started_at desc limit 1));
end $$;

-- Friends who are sharing their night with me right now
create or replace function public.friend_nights() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', p.username, 'lat', t.last_lat, 'lng', t.last_lng, 'at', t.last_at, 'battery', t.battery, 'stop_at', t.stop_at,
           'place', (select v.name from public.visits vi join public.venues v on v.id = vi.venue_id
                      where vi.user_id = t.user_id and vi.left_at is null and vi.started_at >= t.started_at - interval '6 hours' order by vi.started_at desc limit 1))
         order by t.last_at desc nulls last), '[]'::jsonb)
  from public.night_tracks t join public.profiles p on p.id = t.user_id
  where auth.uid() = any(t.share_friends) and t.ended_at is null and now() < t.stop_at and public._is_friend(t.user_id, auth.uid())
$$;

create or replace function public.my_nights() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(public._night_row(t) || jsonb_build_object('places',
           (select count(distinct vi.venue_id) from public.visits vi where vi.user_id = t.user_id
             and vi.started_at between t.started_at and coalesce(t.ended_at, now())))
         order by t.started_at desc), '[]'::jsonb)
  from public.night_tracks t where t.user_id = auth.uid()
$$;

-- One night: route (packed, or raw points while live) and the places visited during it
create or replace function public._night_detail(t public.night_tracks) returns jsonb language sql stable security definer set search_path = '' as $$
  select public._night_row(t) || jsonb_build_object(
    'route', t.route,
    'points', case when t.ended_at is null then (select coalesce(jsonb_agg(jsonb_build_array(round(p.lat::numeric, 6), round(p.lng::numeric, 6), extract(epoch from p.at)::bigint) order by p.at), '[]'::jsonb) from public.night_points p where p.track_id = t.id) end,
    'stops', (select coalesce(jsonb_agg(jsonb_build_object('visit', vi.id, 'venue', vi.venue_id, 'name', v.name, 'start', vi.started_at, 'left', vi.left_at,
                 'verified', vi.confirmed_at is not null, 'auto', coalesce(vi.via = 'track', false), 'expires', vi.expires_at,
                 'reviewed', exists (select 1 from public.review_authors a where a.visit_id = vi.id)) order by vi.started_at), '[]'::jsonb)
              from public.visits vi join public.venues v on v.id = vi.venue_id
              where vi.user_id = t.user_id and vi.started_at between t.started_at - interval '1 minute' and coalesce(t.ended_at, now())))
$$;
create or replace function public.night_detail(p_track uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare t public.night_tracks;
begin
  select * into t from public.night_tracks where id = p_track and user_id = auth.uid();
  if not found then raise exception 'unknown_night'; end if;
  return public._night_detail(t);
end $$;

create or replace function public.night_delete(p_track uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.night_tracks where id = p_track and user_id = auth.uid();
  if not found then raise exception 'unknown_night'; end if;
end $$;
create or replace function public.night_delete_all() returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  delete from public.night_tracks where user_id = auth.uid(); get diagnostics n = row_count; return n;
end $$;

-- Mark a visit as made by Track my night (the app calls this right after start_visit)
create or replace function public.night_mark_visit(p_visit uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.visits set via = 'track' where id = p_visit and user_id = auth.uid() and confirmed_at is null;
end $$;

-- Admin: list a member's nights / open one. Every call is written to admin_log (accountable access).
create or replace function public.admin_nights(p_username text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select id into uid from public.profiles where lower(username) = lower(p_username);
  if uid is null then raise exception 'unknown_member'; end if;
  perform public._admin_log('night_list', jsonb_build_object('member', p_username), 'Looked at ' || p_username || '’s tracked nights list');
  return coalesce((select jsonb_agg(public._night_row(t) order by t.started_at desc) from public.night_tracks t where t.user_id = uid), '[]'::jsonb);
end $$;
create or replace function public.admin_night(p_track uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.night_tracks; nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into t from public.night_tracks where id = p_track;
  if not found then raise exception 'unknown_night'; end if;
  select username into nm from public.profiles where id = t.user_id;
  perform public._admin_log('night_open', jsonb_build_object('member', nm, 'night', p_track, 'started', t.started_at), 'Opened ' || coalesce(nm, 'a member') || '’s tracked night of ' || to_char(t.started_at at time zone 'Asia/Nicosia', 'DD Mon YYYY'));
  return public._night_detail(t);
end $$;

revoke all on function public._night_pack(uuid), public._night_end(uuid, text), public._night_finish(), public._night_row(public.night_tracks), public._night_detail(public.night_tracks) from public, anon, authenticated;
revoke all on function public.night_consent(), public.night_start(timestamptz), public.night_set_stop(uuid, timestamptz), public.night_stop(uuid),
  public.night_push(uuid, jsonb, int), public.night_share_link(uuid, boolean), public.night_share_friends(uuid, text[]), public.friend_nights(),
  public.my_nights(), public.night_detail(uuid), public.night_delete(uuid), public.night_delete_all(), public.night_mark_visit(uuid),
  public.admin_nights(text), public.admin_night(uuid), public.night_public(text) from public, anon;
grant execute on function public.night_consent(), public.night_start(timestamptz), public.night_set_stop(uuid, timestamptz), public.night_stop(uuid),
  public.night_push(uuid, jsonb, int), public.night_share_link(uuid, boolean), public.night_share_friends(uuid, text[]), public.friend_nights(),
  public.my_nights(), public.night_detail(uuid), public.night_delete(uuid), public.night_delete_all(), public.night_mark_visit(uuid),
  public.admin_nights(text), public.admin_night(uuid) to authenticated;
grant execute on function public.night_public(text) to anon, authenticated;

do $$ begin
  if exists (select 1 from cron.job where jobname = 'night-finish') then perform cron.unschedule('night-finish'); end if;
  perform cron.schedule('night-finish', '*/5 * * * *', 'select public._night_finish()');
end $$;
