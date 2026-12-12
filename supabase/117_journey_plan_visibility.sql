-- 117: who can see your journey (check-in stamps) and who can see/join your night plans.
alter table public.profiles add column if not exists journey_vis text not null default 'friends';
alter table public.profiles drop constraint if exists profiles_journey_vis_check;
alter table public.profiles add constraint profiles_journey_vis_check check (journey_vis in ('public','friends','private'));

alter table public.night_plans add column if not exists visibility text not null default 'invite';
alter table public.night_plans drop constraint if exists night_plans_visibility_check;
alter table public.night_plans add constraint night_plans_visibility_check check (visibility in ('invite','friends','public'));

create or replace function public.set_journey_vis(p_vis text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_vis not in ('public','friends','private') then raise exception 'bad_value'; end if;
  update public.profiles set journey_vis = p_vis where id = uid;
  return p_vis;
end $$;
revoke all on function public.set_journey_vis(text) from public, anon;
grant execute on function public.set_journey_vis(text) to authenticated;

-- A member's journey: the bars they've checked in at, newest first, if they allow the viewer to see it
create or replace function public.member_journey(p_name text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.profiles; ok boolean;
begin
  select * into p from public.profiles where lower(username) = lower(btrim(p_name)) limit 1;
  if not found then return jsonb_build_object('missing', true); end if;
  ok := p.id = uid or p.journey_vis = 'public' or (p.journey_vis = 'friends' and uid is not null and public._is_friend(uid, p.id));
  if not ok then return jsonb_build_object('vis', p.journey_vis, 'hidden', true); end if;
  return jsonb_build_object('vis', p.journey_vis, 'me', p.id = uid,
    'stops', coalesce((select jsonb_agg(jsonb_build_object('venue', x.venue_id, 'name', v.name, 'district', v.district, 'night', x.night) order by x.night desc, x.first desc)
      from (select st.venue_id, st.night, min(st.created_at) first from public.stamps st where st.user_id = p.id group by 1, 2 order by 2 desc, 3 desc limit 200) x
      join public.venues v on v.id = x.venue_id where not v.test_only or p.id = uid), '[]'::jsonb));
end $$;
revoke all on function public.member_journey(text) from public;
grant execute on function public.member_journey(text) to anon, authenticated;

create or replace function public.set_plan_visibility(p_id uuid, p_vis text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_vis not in ('invite','friends','public') then raise exception 'bad_value'; end if;
  update public.night_plans set visibility = p_vis where id = p_id and user_id = uid;
  if not found then raise exception 'not_found'; end if;
  return p_vis;
end $$;
revoke all on function public.set_plan_visibility(uuid, text) from public, anon;
grant execute on function public.set_plan_visibility(uuid, text) to authenticated;

-- Can this person open/join the plan without the invite link?
create or replace function public._plan_open_to(p public.night_plans, uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.visibility = 'public' or (p.visibility = 'friends' and uid is not null and public._is_friend(uid, p.user_id))
$$;
revoke all on function public._plan_open_to(public.night_plans, uuid) from public, anon, authenticated;

create or replace function public.get_shared_plan(p_id uuid, p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.night_plans; uid uuid := (select auth.uid()); member boolean; owner boolean; by_link boolean;
begin
  select * into p from public.night_plans where id = p_id;
  if not found then raise exception 'not_found'; end if;
  owner := uid is not null and p.user_id = uid;
  member := uid is not null and exists (select 1 from public.plan_members where plan_id = p_id and user_id = uid);
  by_link := (p.share_token is not null and p_token is not null and p.share_token = p_token) or public._plan_open_to(p, uid);
  if not (owner or member or by_link) then raise exception 'not_found'; end if;
  return jsonb_build_object('id', p.id, 'name', p.name, 'date', p.plan_date, 'stops', p.stops, 'taxi', p.taxi_id, 'theme', p.theme,
    'owner', public._pub_name(p.user_id), 'visibility', p.visibility,
    'is_owner', owner, 'is_member', member, 'shared', p.share_token is not null,
    'members', (select coalesce(jsonb_agg(coalesce(pr.username, 'A Cyprus Nights member') order by m.joined_at), '[]'::jsonb)
                from public.plan_members m left join public.profiles pr on pr.id = m.user_id where m.plan_id = p.id));
end $$;

create or replace function public.join_plan(p_id uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.night_plans; added int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into p from public.night_plans where id = p_id;
  if not found then raise exception 'not_found'; end if;
  if not ((p.share_token is not null and p_token is not null and p.share_token = p_token) or public._plan_open_to(p, uid)) then raise exception 'not_found'; end if;
  if p.user_id = uid then raise exception 'own_plan'; end if;
  if (select count(*) from public.plan_members where plan_id = p_id) >= 30 then raise exception 'too_many'; end if;
  insert into public.plan_members (plan_id, user_id) values (p_id, uid) on conflict do nothing;
  get diagnostics added = row_count;
  if added > 0 then
    insert into public.notifications (user_id, body, kind, plan_id)
    values (p.user_id, left(public._pub_name(uid) || ' is in for “' || p.name || '”', 400), 'plan_joined', p_id);
  end if;
  return true;
end $$;

-- Upcoming plans this person may see without an invite: public ones, and friends-only ones from friends
create or replace function public.open_plans() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'date', p.plan_date, 'owner', public._pub_name(p.user_id),
           'visibility', p.visibility, 'stops', jsonb_array_length(coalesce(p.stops, '[]'::jsonb)),
           'first', (select v.name from public.venues v where v.id = p.stops->0->>'bar'),
           'going', (select count(*) from public.plan_members m where m.plan_id = p.id) + 1,
           'in', exists (select 1 from public.plan_members m where m.plan_id = p.id and m.user_id = (select auth.uid())),
           'mine', p.user_id = (select auth.uid()))
         order by p.plan_date, p.created_at), '[]'::jsonb)
  from (select * from public.night_plans p
        where p.plan_date >= (now() at time zone 'Asia/Nicosia')::date and p.plan_date < (now() at time zone 'Asia/Nicosia')::date + 60
          and public._plan_open_to(p, (select auth.uid()))
        order by p.plan_date limit 60) p
$$;
revoke all on function public.open_plans() from public;
grant execute on function public.open_plans() to anon, authenticated;
