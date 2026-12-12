-- 128: stamps are every check-in (verified stays marked), with date and time; a member can take a stamp off their journey.
alter table public.visits add column if not exists journey_hidden boolean not null default false;

create or replace function public.my_stamp_book() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'v', x.venue_id, 't', x.started_at, 'ok', x.confirmed_at is not null, 'auto', x.auto) order by x.started_at desc), '[]'::jsonb)
  from (select id, venue_id, started_at, confirmed_at, auto from public.visits
        where user_id = (select auth.uid()) and not journey_hidden order by started_at desc limit 300) x;
$$;
revoke all on function public.my_stamp_book() from public, anon;
grant execute on function public.my_stamp_book() to authenticated;

create or replace function public.hide_stamp(p_visit uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  update public.visits set journey_hidden = true where id = p_visit and user_id = uid;
  if not found then raise exception 'not_found'; end if;
  return true;
end $$;
revoke all on function public.hide_stamp(uuid) from public, anon;
grant execute on function public.hide_stamp(uuid) to authenticated;

create or replace function public.member_journey(p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.profiles; ok boolean;
begin
  select * into p from public.profiles where lower(username) = lower(btrim(p_name)) limit 1;
  if not found then return jsonb_build_object('missing', true); end if;
  ok := p.id = uid or p.journey_vis = 'public' or (p.journey_vis = 'friends' and uid is not null and public._is_friend(uid, p.id));
  if not ok then return jsonb_build_object('vis', p.journey_vis, 'hidden', true); end if;
  return jsonb_build_object('vis', p.journey_vis, 'me', p.id = uid,
    'stops', coalesce((select jsonb_agg(jsonb_build_object('venue', x.venue_id, 'name', v.name, 'district', v.district,
        'night', ((x.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date, 't', x.started_at, 'ok', x.confirmed_at is not null) order by x.started_at desc)
      from (select venue_id, started_at, confirmed_at from public.visits vi where vi.user_id = p.id and not vi.journey_hidden order by started_at desc limit 300) x
      join public.venues v on v.id = x.venue_id where not v.test_only or p.id = uid), '[]'::jsonb));
end $$;
