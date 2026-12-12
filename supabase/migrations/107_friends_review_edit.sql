-- 107: friends need both sides to agree, and reviews can be edited for 7 days.
-- Friendships are stored as two member_follows rows (a->b and b->a), so everything that already reads
-- member_follows (achievement news, the Friends leaderboard, bans) now means "friends".

create table if not exists public.friend_requests (
  from_id uuid not null references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id), check (from_id <> to_id)
);
alter table public.friend_requests enable row level security; -- only the functions below touch it
create index if not exists friend_requests_to on public.friend_requests (to_id);

-- One-way follows from before become friend requests
insert into public.friend_requests (from_id, to_id, created_at)
  select f.follower, f.followee, f.created_at from public.member_follows f
  where not exists (select 1 from public.member_follows g where g.follower = f.followee and g.followee = f.follower)
  on conflict do nothing;
delete from public.member_follows f
  where not exists (select 1 from public.member_follows g where g.follower = f.followee and g.followee = f.follower);

create or replace function public._is_friend(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.member_follows where follower = a and followee = b)
$$;
revoke all on function public._is_friend(uuid, uuid) from public, anon, authenticated;

-- Send a request, or accept theirs if they already asked you
create or replace function public.friend_request(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t uuid; me text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null then raise exception 'no_such_member'; end if;
  if t = uid then raise exception 'not_yourself'; end if;
  select username into me from public.profiles where id = uid;
  if me is null then raise exception 'username_required'; end if;
  if public._is_friend(uid, t) then return 'friends'; end if;
  if exists (select 1 from public.friend_requests where from_id = t and to_id = uid) then
    delete from public.friend_requests where (from_id = t and to_id = uid) or (from_id = uid and to_id = t);
    insert into public.member_follows (follower, followee) values (uid, t), (t, uid) on conflict do nothing;
    insert into public.notifications (user_id, kind, body) values (t, 'member_follow', '🤝 ' || me || ' accepted your friend request. You’re now friends on Cyprus Nights.');
    return 'friends';
  end if;
  if (select count(*) from public.friend_requests where from_id = uid and created_at > now() - interval '1 day') >= 30 then raise exception 'too_many_requests'; end if;
  insert into public.friend_requests (from_id, to_id) values (uid, t) on conflict do nothing;
  if found then
    insert into public.notifications (user_id, kind, body) values (t, 'member_follow', '👋 ' || me || ' sent you a friend request. Open their trophy page or your account page to accept it.');
  end if;
  return 'requested';
end $$;

create or replace function public.friend_respond(p_name text, p_accept boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t uuid; me text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null or not exists (select 1 from public.friend_requests where from_id = t and to_id = uid) then raise exception 'no_request'; end if;
  delete from public.friend_requests where from_id = t and to_id = uid;
  if not coalesce(p_accept, false) then return 'declined'; end if; -- declining is silent
  select username into me from public.profiles where id = uid;
  delete from public.friend_requests where from_id = uid and to_id = t;
  insert into public.member_follows (follower, followee) values (uid, t), (t, uid) on conflict do nothing;
  insert into public.notifications (user_id, kind, body) values (t, 'member_follow', '🤝 ' || coalesce(me, 'Someone') || ' accepted your friend request. You’re now friends on Cyprus Nights.');
  return 'friends';
end $$;

-- Cancel a request you sent, or stop being friends (both sides lose it, silently)
create or replace function public.friend_remove(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null then raise exception 'no_such_member'; end if;
  delete from public.friend_requests where from_id = uid and to_id = t;
  delete from public.member_follows where (follower = uid and followee = t) or (follower = t and followee = uid);
  return 'removed';
end $$;

create or replace function public.member_follow_state(p_name text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'friend', public._is_friend((select auth.uid()), p.id),
    'sent', exists (select 1 from public.friend_requests r where r.from_id = (select auth.uid()) and r.to_id = p.id),
    'incoming', exists (select 1 from public.friend_requests r where r.to_id = (select auth.uid()) and r.from_id = p.id),
    'friends', (select count(*) from public.member_follows f where f.followee = p.id))
  from public.profiles p where lower(p.username) = lower(btrim(p_name))
$$;

create or replace function public.my_friends() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('name', p.username, 'frame', p.frame, 'style', public._member_style(p.id)) order by lower(p.username))
       from public.member_follows f join public.profiles p on p.id = f.followee where f.follower = uid and p.username is not null), '[]'),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('name', p.username, 'at', r.created_at) order by r.created_at desc)
       from public.friend_requests r join public.profiles p on p.id = r.from_id where r.to_id = uid and p.username is not null), '[]'),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('name', p.username, 'at', r.created_at) order by r.created_at desc)
       from public.friend_requests r join public.profiles p on p.id = r.to_id where r.from_id = uid and p.username is not null), '[]'));
end $$;

-- The old one-way follow is gone
create or replace function public.follow_member(p_name text, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin raise exception 'use_friend_request'; end $$;

-- Friends leaderboard: you and your friends
create or replace function public.friends_board(p_period text default 'month') returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); since timestamptz;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  since := case when p_period = 'all' then '-infinity'::timestamptz
                else date_trunc('month', now() at time zone 'Asia/Nicosia') at time zone 'Asia/Nicosia' end;
  return coalesce((select jsonb_agg(jsonb_build_object('name', x.username, 'frame', x.frame, 'style', public._member_style(x.id), 'badge', x.badge, 'banner', public._member_banner(x.id), 'points', x.pts,
                                                       'earned', x.earned, 'me', x.id = uid, 'rank', x.rk) order by x.rk, x.username)
    from (select p.id, p.username, p.frame, p.badge,
                 coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and (l.amount > 0 or l.reason = 'adjust') and l.created_at >= since), 0)::int pts,
                 coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and (l.amount > 0 or l.reason = 'adjust')), 0)::int earned,
                 rank() over (order by coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and (l.amount > 0 or l.reason = 'adjust') and l.created_at >= since), 0) desc) rk
          from public.profiles p
          where p.id = uid or (p.username is not null and p.id in (select followee from public.member_follows where follower = uid))) x), '[]');
end $$;

-- Send one of your plans to a friend (they get a notification that opens it)
create or replace function public.send_plan_to_friend(p_plan uuid, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t uuid; pl public.night_plans; me text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into pl from public.night_plans where id = p_plan and user_id = uid;
  if not found then raise exception 'no_plan'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null or not public._is_friend(uid, t) then raise exception 'not_friends'; end if;
  if pl.share_token is null then update public.night_plans set share_token = gen_random_uuid() where id = p_plan returning * into pl; end if;
  select username into me from public.profiles where id = uid;
  insert into public.notifications (user_id, kind, body, plan_id)
    values (t, 'plan_invite', '🌙 ' || me || ' invited you to “' || pl.name || '”' || coalesce(' on ' || to_char(pl.plan_date, 'FMDay FMDD FMMonth'), '') || '. Tap to see the plan.', p_plan);
  return pl.share_token::text;
end $$;

-- Friends' reviews: the review ids your friends wrote (for the "Friends only" filter on a bar's reviews)
create or replace function public.friend_review_ids() returns setof uuid
language sql stable security definer set search_path = '' as $$
  select a.review_id from public.review_authors a join public.reviews r on r.id = a.review_id
  where r.shown_as = 'name' and a.user_id in (select followee from public.member_follows where follower = (select auth.uid()))
$$;

-- Edit your own review for 7 days after you wrote it
alter table public.reviews add column if not exists edited_at timestamptz;
create or replace function public.edit_my_review(p_review uuid, p_rating numeric, p_aspects jsonb, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); r public.reviews;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select x.* into r from public.reviews x join public.review_authors a on a.review_id = x.id where x.id = p_review and a.user_id = uid;
  if not found then raise exception 'not_yours'; end if;
  if r.created_at < now() - interval '7 days' then raise exception 'edit_window_over'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad_rating'; end if;
  update public.reviews set rating = round(p_rating, 1), aspects = case when r.kind = 'venue' then coalesce(p_aspects, r.aspects) else r.aspects end,
    body = nullif(left(trim(coalesce(p_body, '')), 2000), ''), edited_at = now() where id = p_review;
end $$;

revoke all on function public.friend_request(text), public.friend_respond(text, boolean), public.friend_remove(text), public.my_friends(),
  public.send_plan_to_friend(uuid, text), public.friend_review_ids(), public.edit_my_review(uuid, numeric, jsonb, text) from public, anon;
grant execute on function public.friend_request(text), public.friend_respond(text, boolean), public.friend_remove(text), public.my_friends(),
  public.send_plan_to_friend(uuid, text), public.friend_review_ids(), public.edit_my_review(uuid, numeric, jsonb, text) to authenticated;
revoke all on function public.member_follow_state(text) from public; grant execute on function public.member_follow_state(text) to anon, authenticated;

-- Added after: a friend can get the share link of a plan sent to them
create or replace function public.friend_plan_link(p_plan uuid) returns text
language sql stable security definer set search_path = '' as $$
  select p.share_token::text from public.night_plans p
  where p.id = p_plan and p.share_token is not null and (p.user_id = (select auth.uid()) or public._is_friend((select auth.uid()), p.user_id))
$$;
revoke all on function public.friend_plan_link(uuid) from public, anon;
grant execute on function public.friend_plan_link(uuid) to authenticated;
