-- 133: app opens (one row per device per day, no personal details) and the admin stats page
create table if not exists public.app_opens (
  day date not null default ((now() at time zone 'Asia/Nicosia')::date),
  device text not null check (length(device) between 8 and 64),
  platform text not null check (platform in ('app','web')),
  signed_in boolean not null default false,
  primary key (day, device)
);
alter table public.app_opens enable row level security;
revoke all on public.app_opens from anon, authenticated;

create or replace function public.log_open(p_device text, p_app boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.app_opens (device, platform, signed_in)
  select p_device, case when p_app then 'app' else 'web' end, auth.uid() is not null
  where length(coalesce(p_device, '')) between 8 and 64
  on conflict (day, device) do update set signed_in = public.app_opens.signed_in or excluded.signed_in, platform = excluded.platform;
$$;
revoke all on function public.log_open(text, boolean) from public;
grant execute on function public.log_open(text, boolean) to anon, authenticated;

create or replace function public.admin_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare d int := greatest(1, least(coalesce(p_days, 30), 365)); since timestamptz := now() - make_interval(days => d);
  tz text := 'Asia/Nicosia'; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'days', d,
    'people', jsonb_build_object(
      'members', (select count(*) from public.profiles),
      'named', (select count(*) from public.profiles where username is not null),
      'new', (select count(*) from public.profiles where created_at >= since),
      'beta_in', (select count(*) from public.profiles where beta_ok),
      'active_1', (select count(distinct u) from (select user_id u from public.visits where started_at >= now() - interval '1 day' union all select user_id from public.points_ledger where created_at >= now() - interval '1 day' union all select from_id from public.friend_messages where created_at >= now() - interval '1 day') x),
      'active_7', (select count(distinct u) from (select user_id u from public.visits where started_at >= now() - interval '7 days' union all select user_id from public.points_ledger where created_at >= now() - interval '7 days' union all select from_id from public.friend_messages where created_at >= now() - interval '7 days') x),
      'active_30', (select count(distinct u) from (select user_id u from public.visits where started_at >= now() - interval '30 days' union all select user_id from public.points_ledger where created_at >= now() - interval '30 days' union all select from_id from public.friend_messages where created_at >= now() - interval '30 days') x),
      'push', (select count(distinct user_id) from public.push_subs)),
    'activity', jsonb_build_object(
      'checkins', (select count(*) from public.visits where started_at >= since),
      'stays', (select count(*) from public.visits where started_at >= since and confirmed_at is not null),
      'auto_stays', (select count(*) from public.visits where started_at >= since and confirmed_at is not null and auto),
      'reviews', (select count(*) from public.reviews where created_at >= since),
      'messages', (select count(*) from public.friend_messages where created_at >= since),
      'views', (select coalesce(sum(n), 0) from public.profile_views where day >= today - d)),
    'business', jsonb_build_object(
      'owners', (select count(distinct user_id) from public.claims where status = 'verified'),
      'owned_bars', (select count(distinct target_id) from public.claims where status = 'verified' and kind = 'venue'),
      'owned_acts', (select count(distinct target_id) from public.claims where status = 'verified' and kind = 'act'),
      'claims_waiting', (select count(*) from public.claims where status = 'pending'),
      'bars', (select count(*) from public.venues where not test_only),
      'acts', (select count(*) from public.acts where not test_only),
      'shows_ahead', (select count(*) from public.events where event_date between today and today + 30)),
    'points', jsonb_build_object(
      'given', (select coalesce(sum(amount), 0) from public.points_ledger where created_at >= since and amount > 0),
      'spent', (select coalesce(-sum(amount), 0) from public.points_ledger where created_at >= since and reason = 'spend'),
      'biz_given', (select coalesce(sum(amount), 0) from public.biz_points where created_at >= since and amount > 0),
      'biz_spent', (select coalesce(-sum(amount), 0) from public.biz_points where created_at >= since and reason = 'spend')),
    'top_bars', coalesce((select jsonb_agg(x) from (select v.name, v.district, count(*) n from public.visits t join public.venues v on v.id = t.venue_id
        where t.started_at >= since and not v.test_only group by v.name, v.district order by n desc, v.name limit 8) x), '[]'::jsonb),
    'districts', coalesce((select jsonb_agg(x) from (select coalesce(v.district, '?') district, count(*) n from public.visits t join public.venues v on v.id = t.venue_id
        where t.started_at >= since and not v.test_only group by 1 order by n desc) x), '[]'::jsonb),
    'hours', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from started_at at time zone tz)::int h, count(*) n from public.visits where started_at >= since group by 1) x), '{}'::jsonb),
    'devices', jsonb_build_object(
      'app_7', (select count(distinct device) from public.app_opens where day > today - 7 and platform = 'app'),
      'web_7', (select count(distinct device) from public.app_opens where day > today - 7 and platform = 'web'),
      'today', (select count(*) from public.app_opens where day = today),
      'since', (select min(day) from public.app_opens)),
    'beta', jsonb_build_object('codes', (select count(*) from public.beta_codes where active), 'used', (select count(*) from public.profiles where beta_code is not null)),
    'health', jsonb_build_object(
      'errors_7', (select count(*) from public.client_errors where created_at >= now() - interval '7 days'),
      'reports_open', (select count(*) from public.reports where status = 'open'),
      'flags_open', (select count(*) from public.account_holds)),
    'trend', coalesce((select jsonb_agg(jsonb_build_object('day', g::date,
        'signups', (select count(*) from public.profiles where (created_at at time zone tz)::date = g::date),
        'checkins', (select count(*) from public.visits where (started_at at time zone tz)::date = g::date),
        'devices', (select count(*) from public.app_opens where day = g::date)) order by g)
      from generate_series(today - 29, today, interval '1 day') g), '[]'::jsonb));
end $$;
revoke all on function public.admin_stats(int) from public, anon;
grant execute on function public.admin_stats(int) to authenticated;
