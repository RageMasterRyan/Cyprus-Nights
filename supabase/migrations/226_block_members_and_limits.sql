-- 226: blocking a member, and limits on what one person could repeat without end.
--
-- BLOCKING (member_block, my_blocks). The other person isn't told. Blocking ends a friendship, withdraws requests both ways, stops
-- live location sharing both ways and takes each out of the other's coming plans. While it lasts neither sees the other's trophies,
-- journey or plans, and the blocker sees no friend request, chat or review from them (reviews are left out by the app; ratings
-- don't change). A friend request from a blocked person is kept but never shown or notified, so nothing tells them they're blocked.
-- LIMITS (admins excepted where it says so)
--   ownership claims: 5 a day and 10 waiting; after 3 refusals for the same place, a 30-day wait. Sending a waiting claim again
--     saves the new details but doesn't message the admins again.
--   friend requests: 30 a day, counting cancelled ones too; none for 30 days to someone who declined; one notification a week to the same person
--   problem reports: 10 an hour and 30 a day for each member (signed-out people already share a limit)
--   pictures: see pic_room(). Without it any member could have filled the whole picture store.
--   inviting a friend to the same plan again, or joining, leaving and joining: one notification

create table if not exists public.member_blocks (
  blocker uuid not null references auth.users(id) on delete cascade,
  blocked uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker, blocked), check (blocker <> blocked)
);
create index if not exists member_blocks_blocked on public.member_blocks (blocked);
alter table public.member_blocks enable row level security; -- no policies on purpose: only the functions below use it
revoke all on public.member_blocks from anon, authenticated;

create table if not exists public.friend_declines (
  from_id uuid not null references auth.users(id) on delete cascade, -- who asked
  to_id uuid not null references auth.users(id) on delete cascade,   -- who said no
  at timestamptz not null default now(),
  primary key (from_id, to_id)
);
create index if not exists friend_declines_to on public.friend_declines (to_id);
alter table public.friend_declines enable row level security;
revoke all on public.friend_declines from anon, authenticated;

create or replace function public._blocked(a uuid, b uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select a is not null and b is not null and exists (select 1 from public.member_blocks m where (m.blocker = a and m.blocked = b) or (m.blocker = b and m.blocked = a)) $$;
revoke all on function public._blocked(uuid, uuid) from public, anon, authenticated;

create or replace function public.member_block(p_name text, p_on boolean default true) returns text
language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); t uuid; nm text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id, username into t, nm from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null then raise exception 'no_such_member'; end if;
  if t = uid then raise exception 'not_yourself'; end if;
  if not coalesce(p_on, true) then
    delete from public.member_blocks where blocker = uid and blocked = t;
    if found then delete from public.friend_requests where from_id = t and to_id = uid; end if; -- one they sent meanwhile was never shown
    return 'unblocked';
  end if;
  if (select count(*) from public.member_blocks where blocker = uid) >= 500 then raise exception 'too_many'; end if;
  insert into public.member_blocks (blocker, blocked) values (uid, t) on conflict do nothing;
  delete from public.member_follows where (follower = uid and followee = t) or (follower = t and followee = uid);
  delete from public.friend_requests where (from_id = uid and to_id = t) or (from_id = t and to_id = uid);
  update public.night_tracks set share_friends = array_remove(share_friends, t) where user_id = uid and ended_at is null and t = any (share_friends);
  update public.night_tracks set share_friends = array_remove(share_friends, uid) where user_id = t and ended_at is null and uid = any (share_friends);
  delete from public.plan_invites i using public.night_plans p where p.id = i.plan_id and ((p.user_id = uid and i.user_id = t) or (p.user_id = t and i.user_id = uid));
  delete from public.plan_members m using public.night_plans p where p.id = m.plan_id and p.plan_date >= public.cy_night()
    and ((p.user_id = uid and m.user_id = t) or (p.user_id = t and m.user_id = uid));
  delete from public.notifications where user_id = uid and member = nm and not read and kind in ('friend_message', 'member_follow');
  return 'blocked';
end $$;
revoke all on function public.member_block(text, boolean) from public, anon;
grant execute on function public.member_block(text, boolean) to authenticated;

create or replace function public.my_blocks() returns jsonb language sql stable security definer set search_path to '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', p.username, 'at', b.created_at) order by lower(p.username)), '[]'::jsonb)
  from public.member_blocks b join public.profiles p on p.id = b.blocked where b.blocker = (select auth.uid()) and p.username is not null $$;
revoke all on function public.my_blocks() from public, anon;
grant execute on function public.my_blocks() to authenticated;

-- What a member may see of another
create or replace function public._can_see(p_owner uuid, p_vis text) returns boolean language sql stable security definer set search_path to '' as $$
  select p_owner = (select auth.uid()) or (not public._blocked((select auth.uid()), p_owner) and (p_vis = 'public'
    or (p_vis = 'friends' and (select auth.uid()) is not null and public._is_friend((select auth.uid()), p_owner)))) $$;

create or replace function public._plan_open_to(p public.night_plans, uid uuid) returns boolean language sql stable security definer set search_path to '' as $$
  select not public._blocked(uid, p.user_id) and (p.visibility = 'public'
    or (p.visibility = 'friends' and uid is not null and public._is_friend(uid, p.user_id))
    or (uid is not null and exists (select 1 from public.plan_invites i where i.plan_id = p.id and i.user_id = uid))) $$;

create or replace function public.member_follow_state(p_name text) returns jsonb language sql stable security definer set search_path to '' as $$
  select jsonb_build_object(
    'friend', public._is_friend((select auth.uid()), p.id),
    'blocked', exists (select 1 from public.member_blocks b where b.blocker = (select auth.uid()) and b.blocked = p.id),
    'sent', exists (select 1 from public.friend_requests r where r.from_id = (select auth.uid()) and r.to_id = p.id),
    'incoming', exists (select 1 from public.friend_requests r where r.to_id = (select auth.uid()) and r.from_id = p.id) and not public._blocked((select auth.uid()), p.id),
    'friends', (select count(*) from public.member_follows f where f.followee = p.id))
  from public.profiles p where lower(p.username) = lower(btrim(p_name)) $$;

create or replace function public.my_friends() returns jsonb language plpgsql stable security definer set search_path to '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  return jsonb_build_object(
    'friends', coalesce((select jsonb_agg(jsonb_build_object('name', p.username, 'frame', p.frame, 'style', public._member_style(p.id)) order by lower(p.username))
      from public.member_follows f join public.profiles p on p.id = f.followee where f.follower = uid and p.username is not null), '[]'),
    'incoming', coalesce((select jsonb_agg(jsonb_build_object('name', p.username, 'at', r.created_at) order by r.created_at desc)
      from public.friend_requests r join public.profiles p on p.id = r.from_id where r.to_id = uid and p.username is not null and not public._blocked(uid, r.from_id)), '[]'),
    'sent', coalesce((select jsonb_agg(jsonb_build_object('name', p.username, 'at', r.created_at) order by r.created_at desc)
      from public.friend_requests r join public.profiles p on p.id = r.to_id where r.from_id = uid and p.username is not null), '[]'));
end $$;

create or replace function public.friend_request(p_name text) returns text language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); t uuid; me text; quiet boolean;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null then raise exception 'no_such_member'; end if;
  if t = uid then raise exception 'not_yourself'; end if;
  select username into me from public.profiles where id = uid;
  if me is null then raise exception 'username_required'; end if;
  if exists (select 1 from public.member_blocks where blocker = uid and blocked = t) then raise exception 'you_blocked'; end if;
  if public._is_friend(uid, t) then return 'friends'; end if;
  if exists (select 1 from public.friend_requests where from_id = t and to_id = uid) then
    delete from public.friend_requests where (from_id = t and to_id = uid) or (from_id = uid and to_id = t);
    delete from public.friend_declines where (from_id = t and to_id = uid) or (from_id = uid and to_id = t);
    insert into public.member_follows (follower, followee) values (uid, t), (t, uid) on conflict do nothing;
    insert into public.notifications (user_id, kind, body, member) values (t, 'member_follow', '🤝 ' || me || ' accepted your friend request. You’re now friends on Cyprus Nights.', me);
    return 'friends';
  end if;
  if exists (select 1 from public.friend_requests where from_id = uid and to_id = t) then return 'requested'; end if;
  if exists (select 1 from public.friend_declines where from_id = uid and to_id = t and at > now() - interval '30 days') then raise exception 'asked_recently'; end if;
  -- counted in the activity log, which keeps requests that were cancelled
  if (select count(*) from public.activity_log where user_id = uid and kind = 'friend_request' and at > now() - interval '1 day') >= 30 then raise exception 'too_many_requests'; end if;
  quiet := public._blocked(uid, t) or exists (select 1 from public.activity_log where user_id = uid and kind = 'friend_request' and target_id = t::text and at > now() - interval '7 days');
  insert into public.friend_requests (from_id, to_id) values (uid, t) on conflict do nothing;
  if found and not quiet then
    insert into public.notifications (user_id, kind, body, member) values (t, 'member_follow', '👋 ' || me || ' sent you a friend request.', me);
  end if;
  return 'requested';
end $$;

create or replace function public.friend_respond(p_name text, p_accept boolean) returns text language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); t uuid; me text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null or public._blocked(uid, t) or not exists (select 1 from public.friend_requests where from_id = t and to_id = uid) then raise exception 'no_request'; end if;
  delete from public.friend_requests where from_id = t and to_id = uid;
  if not coalesce(p_accept, false) then
    insert into public.friend_declines (from_id, to_id) values (t, uid) on conflict (from_id, to_id) do update set at = now();
    return 'declined';
  end if;
  select username into me from public.profiles where id = uid;
  delete from public.friend_requests where from_id = uid and to_id = t;
  delete from public.friend_declines where (from_id = t and to_id = uid) or (from_id = uid and to_id = t);
  insert into public.member_follows (follower, followee) values (uid, t), (t, uid) on conflict do nothing;
  insert into public.notifications (user_id, kind, body, member) values (t, 'member_follow', '🤝 ' || coalesce(me, 'Someone') || ' accepted your friend request. You’re now friends on Cyprus Nights.', me);
  perform public._award(uid); perform public._award(t);
  return 'friends';
end $$;

-- Ownership claims
alter table public.claims add column if not exists rejections int not null default 0, add column if not exists rejected_at timestamptz;
create or replace function public._claim_verified_at() returns trigger language plpgsql set search_path to '' as $$
begin
  if new.status = 'verified' and (tg_op = 'INSERT' or old.status is distinct from 'verified') then new.verified_at := now(); end if;
  if tg_op = 'UPDATE' and new.status = 'rejected' and old.status is distinct from 'rejected' then new.rejections := old.rejections + 1; new.rejected_at := now(); end if;
  return new;
end $$;

create or replace function public.apply_claim(p_kind text, p_target text, p_how text[], p_note text) returns text language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); how text[]; note text := nullif(left(btrim(coalesce(p_note, '')), 600), ''); nm text; who text; was public.claims;
begin
  how := array(select x from unnest(coalesce(p_how, '{}')) x where x in ('in_person','phone','email','social','other'));
  if cardinality(how) = 0 and note is null then raise exception 'need_how'; end if;
  if 'other' = any(how) and note is null then raise exception 'need_note'; end if;
  select * into was from public.claims where user_id = uid and kind = p_kind and target_id = p_target;
  if was.status = 'verified' then raise exception 'already_owner'; end if;
  if was.status is distinct from 'pending' and not public.is_admin() then
    if was.rejections >= 3 and was.rejected_at > now() - interval '30 days' then raise exception 'declined_often'; end if;
    if (select count(*) from public.claims where user_id = uid and created_at > now() - interval '1 day') >= 5
       or (select count(*) from public.claims where user_id = uid and status = 'pending') >= 10 then raise exception 'too_many_claims'; end if;
  end if;
  perform public.claim_profile(p_kind, p_target);
  update public.claims set proof_how = how, proof_note = note where user_id = uid and kind = p_kind and target_id = p_target and status = 'pending';
  if was.status = 'pending' then return 'pending'; end if; -- the admins were told the first time
  select x.nm into nm from public._profile_owner(p_kind, p_target) x;
  select username into who from public.profiles where id = uid;
  insert into public.notifications (user_id, kind, body)
  select a.user_id, 'new_report', '🏷 ' || coalesce(who, 'A member') || ' wants to claim ' || coalesce(nm, 'a business') || '. See Admin → Claims.'
  from public.admins a;
  return 'pending';
end $$;
-- Only apply_claim uses it now; called directly it would skip the limits
revoke all on function public.claim_profile(text, text) from public, anon, authenticated;

-- Pictures. The name says whose folder it is (may_upload_pic checks that). In one folder: 10 (suggested acts) or 40 (the rest) a day,
-- and 8 MB (suggested acts), 40 MB (a member's review photos) or 60 MB (a place, act, taxi or show) in all. Deleting is never limited.
create or replace function public.pic_room(p_name text) returns boolean language sql stable security definer set search_path to '' as $$
  select public.is_admin() or (
    select count(*) filter (where o.created_at > now() - interval '1 day') < case f.k when 'actsub' then 10 else 40 end
       and coalesce(sum((o.metadata->>'size')::bigint), 0) < case f.k when 'actsub' then 8 when 'review' then 40 else 60 end * 1048576::bigint
    from (select (storage.foldername(p_name))[1] k, (storage.foldername(p_name))[2] id) f
    left join storage.objects o on o.bucket_id = 'pics' and o.name like replace(replace(f.k || '/' || f.id, '_', '\_'), '%', '\%') || '/%'
    group by f.k) $$;
revoke all on function public.pic_room(text) from public, anon;
grant execute on function public.pic_room(text) to authenticated;

create or replace function public.video_room() returns boolean language sql stable security definer set search_path to '' as $$
  select count(*) filter (where o.created_at > now() - interval '1 day') < 5 and count(*) < 20
  from storage.objects o where o.bucket_id = 'review-video' and o.name like (select auth.uid())::text || '/%' $$;
revoke all on function public.video_room() from public, anon;
grant execute on function public.video_room() to authenticated;

alter policy "pics owner upload" on storage.objects with check (bucket_id = 'pics' and public.may_upload_pic(name) and public.pic_room(name));
alter policy "review video upload" on storage.objects with check (bucket_id = 'review-video'
  and (storage.foldername(name))[1] = ((select auth.uid()))::text
  and exists (select 1 from public.owned_items where owned_items.user_id = (select auth.uid()) and owned_items.item = 'video') and public.video_room());

-- The longer functions: one line changed in each, and it stops if that line isn't there
do $$
declare d text; function_ text; old_ text; new_ text;
begin
  for function_, old_, new_ in select * from (values
    ('public.public_profile(text)', 'when not (select on_leaderboard from p) and (select id from p) is distinct from (select auth.uid())',
      'when public._blocked((select auth.uid()), (select id from p)) or (not (select on_leaderboard from p) and (select id from p) is distinct from (select auth.uid()))'),
    ('public.get_shared_plan(uuid,uuid)', 'by_link := (p.share_token is not null and p_token is not null and p.share_token = p_token) or public._plan_open_to(p, uid);',
      'by_link := not public._blocked(uid, p.user_id) and ((p.share_token is not null and p_token is not null and p.share_token = p_token) or public._plan_open_to(p, uid));'),
    ('public.join_plan(uuid,uuid)', 'if not ((p.share_token is not null and p_token is not null and p.share_token = p_token) or public._plan_open_to(p, uid)) then',
      'if public._blocked(uid, p.user_id) or not ((p.share_token is not null and p_token is not null and p.share_token = p_token) or public._plan_open_to(p, uid)) then'),
    ('public.join_plan(uuid,uuid)', 'if added > 0 then',
      'if added > 0 and not exists (select 1 from public.notifications n where n.user_id = p.user_id and n.kind = ''plan_joined'' and n.plan_id = p_id and n.body = left(public._pub_name(uid) || '' is in for “'' || p.name || ''”'', 400) and n.created_at > now() - interval ''1 day'') then'),
    ('public.member_journey(text)', 'or p.journey_vis = ''public'' or (p.journey_vis = ''friends'' and uid is not null and public._is_friend(uid, p.id));',
      'or (not public._blocked(uid, p.id) and (p.journey_vis = ''public'' or (p.journey_vis = ''friends'' and uid is not null and public._is_friend(uid, p.id))));'),
    ('public.my_conversations()', 'where p.username is not null', 'where p.username is not null and not exists (select 1 from public.member_blocks b where b.blocker = (select auth.uid()) and b.blocked = l.other)'),
    ('public.send_plan_to_friend(uuid,text)', 'select username into me from public.profiles where id = uid;',
      'select username into me from public.profiles where id = uid;
  if exists (select 1 from public.notifications n where n.user_id = t and n.kind = ''plan_invite'' and n.plan_id = p_plan and (not n.read or n.created_at > now() - interval ''1 day'')) then return pl.share_token::text; end if;'),
    ('public.submit_report(text,text,text,text,text,jsonb)', 'if uid is not null and exists (select 1 from public.profiles where id = uid and reports_muted) then',
      'if uid is not null and not public.is_admin() and ((select count(*) from public.reports where user_id = uid and created_at > now() - interval ''1 hour'') >= 10
     or (select count(*) from public.reports where user_id = uid and created_at > now() - interval ''1 day'') >= 30) then raise exception ''too_many''; end if;
  if uid is not null and exists (select 1 from public.profiles where id = uid and reports_muted) then'),
    ('public.admin_member(uuid)', '''reports_muted'', p.reports_muted,', '''reports_muted'', p.reports_muted, ''blocked_by'', (select count(*) from public.member_blocks b where b.blocked = p.id),')
  ) x(a, b, c) loop
    d := pg_get_functiondef(function_::regprocedure);
    if (length(d) - length(replace(d, old_, ''))) / length(old_) <> 1 then raise exception '% has changed shape', function_; end if;
    execute replace(d, old_, new_);
  end loop;
end $$;
