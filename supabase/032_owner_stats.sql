-- 032: Richer owner stats.
--   * profile_stats: daily counts per profile of where visitors came from (src:*), what they tapped (tap:*)
--     and the hour of the visit (hour:00-23). Counts only: no user, device or address is stored.
--   * log_view gains an optional source; log_tap counts taps on call, directions, website, booking, social and share.
--   * owner_stats(kind, id, days): everything the Stats tab shows for 7, 30 or 90 days, compared with the period before.

create table if not exists public.profile_stats (
  kind text not null check (kind in ('venue','act','taxi')),
  target_id text not null,
  day date not null,
  metric text not null check (metric ~ '^(src|tap|hour):[a-z0-9_]{1,20}$'),
  n integer not null default 0,
  primary key (kind, target_id, day, metric)
);
alter table public.profile_stats enable row level security; -- no policies: only the functions below touch it
revoke all on public.profile_stats from anon, authenticated;

create or replace function public._profile_exists(p_kind text, p_target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case p_kind
    when 'venue' then exists (select 1 from public.venues where id = p_target)
    when 'act' then exists (select 1 from public.acts where id = p_target)
    when 'taxi' then exists (select 1 from public.taxis where id = p_target)
    else false end
$$;
revoke all on function public._profile_exists(text,text) from public, anon, authenticated;

create or replace function public._bump_stat(p_kind text, p_target text, p_metric text) returns void
language sql security definer set search_path = '' as $$
  insert into public.profile_stats (kind, target_id, day, metric, n) values (p_kind, p_target, public.cy_today(), p_metric, 1)
  on conflict (kind, target_id, day, metric) do update set n = public.profile_stats.n + 1
$$;
revoke all on function public._bump_stat(text,text,text) from public, anon, authenticated;

drop function if exists public.log_view(text,text);
create or replace function public.log_view(p_kind text, p_target text, p_src text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare src text := coalesce(p_src, 'other');
begin
  if p_kind not in ('venue','act','taxi') or not public._profile_exists(p_kind, p_target) then return; end if;
  if src not in ('map','search','shows','bars','acts','calendar','profile','show','plan','link','qr','push','notification','account','other') then src := 'other'; end if;
  insert into public.profile_views (kind, target_id, day, n) values (p_kind, p_target, public.cy_today(), 1)
  on conflict (kind, target_id, day) do update set n = public.profile_views.n + 1;
  perform public._bump_stat(p_kind, p_target, 'src:' || src);
  perform public._bump_stat(p_kind, p_target, 'hour:' || to_char(now() at time zone 'Asia/Nicosia', 'HH24'));
end $$;
revoke all on function public.log_view(text,text,text) from public;
grant execute on function public.log_view(text,text,text) to anon, authenticated;

create or replace function public.log_tap(p_kind text, p_target text, p_action text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind not in ('venue','act','taxi') or p_action not in ('call','directions','website','book','social','share')
     or not public._profile_exists(p_kind, p_target) then return; end if;
  perform public._bump_stat(p_kind, p_target, 'tap:' || p_action);
end $$;
revoke all on function public.log_tap(text,text,text) from public;
grant execute on function public.log_tap(text,text,text) to anon, authenticated;

create or replace function public.owner_stats(p_kind text, p_target text, p_days integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := public.cy_today(); d int := p_days; s0 date; p0 date; res jsonb; dist text;
begin
  if not (case p_kind when 'venue' then public.can_manage_venue(p_target) when 'act' then public.can_manage_act(p_target)
               when 'taxi' then public.can_manage_taxi(p_target) else false end) then raise exception 'not_owner'; end if;
  if d not in (7, 30, 90) then raise exception 'bad_request'; end if;
  s0 := today - d + 1;          -- first day of this period
  p0 := s0 - d;                 -- first day of the period before
  res := jsonb_build_object(
    'days', d,
    'views',      (select coalesce(sum(n),0) from public.profile_views where kind = p_kind and target_id = p_target and day >= s0),
    'views_prev', (select coalesce(sum(n),0) from public.profile_views where kind = p_kind and target_id = p_target and day >= p0 and day < s0),
    'taps',       (select coalesce(sum(n),0) from public.profile_stats where kind = p_kind and target_id = p_target and day >= s0 and metric like 'tap:%'),
    'taps_prev',  (select coalesce(sum(n),0) from public.profile_stats where kind = p_kind and target_id = p_target and day >= p0 and day < s0 and metric like 'tap:%'),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date, 'n', coalesce(v.n,0)) order by g), '[]'::jsonb)
              from generate_series(s0, today, interval '1 day') g
              left join public.profile_views v on v.kind = p_kind and v.target_id = p_target and v.day = g::date),
    'sources', (select coalesce(jsonb_object_agg(substr(metric, 5), t), '{}'::jsonb) from (
                  select metric, sum(n) t from public.profile_stats where kind = p_kind and target_id = p_target and day >= s0 and metric like 'src:%' group by metric) x),
    'actions', (select coalesce(jsonb_object_agg(substr(metric, 5), t), '{}'::jsonb) from (
                  select metric, sum(n) t from public.profile_stats where kind = p_kind and target_id = p_target and day >= s0 and metric like 'tap:%' group by metric) x),
    'hours',   (select coalesce(jsonb_object_agg(substr(metric, 6), t), '{}'::jsonb) from (
                  select metric, sum(n) t from public.profile_stats where kind = p_kind and target_id = p_target and day >= s0 and metric like 'hour:%' group by metric) x),
    'weekdays', (select coalesce(jsonb_object_agg(w, t), '{}'::jsonb) from (
                  select extract(isodow from day)::int w, sum(n) t from public.profile_views where kind = p_kind and target_id = p_target and day >= s0 group by 1) x),
    'since', (select min(day) from public.profile_views where kind = p_kind and target_id = p_target));

  if p_kind in ('venue','act') then
    res := res || jsonb_build_object(
      'followers',       (select count(*) from public.follows where kind = p_kind and target_id = p_target),
      'followers_new',   (select count(*) from public.follows where kind = p_kind and target_id = p_target and created_at >= s0),
      'followers_prev',  (select count(*) from public.follows where kind = p_kind and target_id = p_target and created_at >= p0 and created_at < s0),
      'favourites',      (select count(*) from public.favourites where kind = p_kind and target_id = p_target),
      'favourites_new',  (select count(*) from public.favourites where kind = p_kind and target_id = p_target and created_at >= s0),
      'going',      (select count(*) from public.going g join public.events e on e.id = g.event_id where g.created_at >= s0
                       and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)),
      'going_prev', (select count(*) from public.going g join public.events e on e.id = g.event_id where g.created_at >= p0 and g.created_at < s0
                       and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)),
      'calendars',  (select count(*) from public.my_calendar c join public.events e on e.id = c.event_id where c.created_at >= s0
                       and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)),
      'past_shows', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'date', e.event_date,
                       'going', (select count(*) from public.going g where g.event_id = e.id)) order by e.event_date desc), '[]'::jsonb)
                     from (select * from public.events e where e.cancelled_at is null and e.event_date >= s0 and e.event_date < today
                             and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)
                           order by e.event_date desc limit 30) e));
  end if;

  -- Where this profile ranks for profile views in this period (bars in the same district, or all acts). Numbers only.
  if p_kind = 'venue' then
    select district into dist from public.venues where id = p_target;
    res := res || coalesce((select jsonb_build_object('rank', r.rk, 'rank_of', r.cnt, 'rank_area', dist) from (
      select v.id, rank() over (order by coalesce(sum(pv.n),0) desc) rk, count(*) over () cnt
      from public.venues v left join public.profile_views pv on pv.kind = 'venue' and pv.target_id = v.id and pv.day >= s0
      where v.district = dist and (not v.test_only or v.id = p_target) group by v.id) r where r.id = p_target), '{}'::jsonb);
  elsif p_kind = 'act' then
    res := res || coalesce((select jsonb_build_object('rank', r.rk, 'rank_of', r.cnt, 'rank_area', 'Cyprus') from (
      select a.id, rank() over (order by coalesce(sum(pv.n),0) desc) rk, count(*) over () cnt
      from public.acts a left join public.profile_views pv on pv.kind = 'act' and pv.target_id = a.id and pv.day >= s0
      where not a.test_only or a.id = p_target group by a.id) r where r.id = p_target), '{}'::jsonb);
  end if;
  return res;
end $$;
revoke all on function public.owner_stats(text,text,integer) from public, anon;
grant execute on function public.owner_stats(text,text,integer) to authenticated;
