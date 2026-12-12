-- 124: points reset and fresh start.
-- Points reset: undoes every shop purchase (refunds them by removing the spending), removes admin-added points
-- (adjust, grant, gift), takes off everything bought (name colours, frames, banners, covers, taglines, plan themes,
-- badge slots, streak shields), keeps every point earned (visits, reviews, achievements, missions...) and re-checks
-- achievements. Fresh start: the account becomes brand new, like a ban that wipes everything, but they stay signed in
-- with their display name, settings and any business they own.

create or replace function public._points_reset(p_uid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare before int; after int; nspend int; nadmin int; nitems int;
begin
  select coalesce(sum(amount), 0) into before from public.points_ledger where user_id = p_uid;
  with d as (delete from public.points_ledger where user_id = p_uid and reason = 'spend' returning 1) select count(*) into nspend from d;
  with d as (delete from public.points_ledger where user_id = p_uid and reason in ('adjust', 'grant', 'gift') returning 1) select count(*) into nadmin from d;
  delete from public.points_held where user_id = p_uid and reason in ('spend', 'adjust', 'grant', 'gift');
  with d as (delete from public.owned_items where user_id = p_uid returning 1) select count(*) into nitems from d;
  delete from public.streak_freezes where user_id = p_uid;
  update public.profiles set frame = null, name_style = null, banner = null, cover = null, tagline = null,
    badge = null, badges = '{}', pinned_review = null where id = p_uid;
  update public.night_plans set theme = null where user_id = p_uid;
  perform public._award(p_uid);
  select coalesce(sum(amount), 0) into after from public.points_ledger where user_id = p_uid;
  return jsonb_build_object('before', before, 'after', after, 'purchases', nspend, 'admin_points', nadmin, 'items', nitems);
end $$;
revoke all on function public._points_reset(uuid) from public, anon, authenticated;

create or replace function public._fresh_start(p_uid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb; biz jsonb; b record;
begin
  perform set_config('cn.biz_quiet', 'on', true);
  delete from public.ban_vault where user_id = p_uid;  -- start clean, then move everything they did into the vault
  res := public._vault_out(p_uid);
  select coalesce(jsonb_agg(jsonb_build_object('k', x.kind, 't', x.target)), '[]') into biz from public._vault_biz(p_uid) x where x.target is not null;
  delete from public.ban_vault where user_id = p_uid;
  delete from public.ban_ties where user_id = p_uid;
  delete from public.points_held where user_id = p_uid;
  delete from public.biz_points_held where src_user = p_uid;
  delete from public.missions where user_id = p_uid;
  delete from public.streak_freezes where user_id = p_uid;
  delete from public.owned_items where user_id = p_uid;
  delete from public.night_plans where user_id = p_uid;
  delete from public.my_calendar where user_id = p_uid;
  delete from public.visit_flags where user_id = p_uid;
  delete from public.friend_requests where from_id = p_uid or to_id = p_uid;
  delete from public.notifications where user_id = p_uid;
  update public.profiles set frame = null, badge = null, badges = '{}', banner = null, name_style = null, cover = null,
    tagline = null, pinned_review = null where id = p_uid;
  for b in select x->>'k' k, x->>'t' t from jsonb_array_elements(biz) x loop
    perform public._biz_award(b.k, b.t, 100000);
  end loop;
  perform set_config('cn.biz_quiet', 'off', true);
  return res;
end $$;
revoke all on function public._fresh_start(uuid) from public, anon, authenticated;

-- Admin: reset someone's points, or give them a fresh start
create or replace function public.admin_points_reset(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb; nm text := coalesce((select username from public.profiles where id = p_user), 'member');
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'unknown_member'; end if;
  perform public._admin_log('admin_points_reset', jsonb_build_object('p_user', p_user), nm || ' · points reset');
  res := public._points_reset(p_user);
  insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
    'Your points have been reset by the Cyprus Nights team. Shop items have been taken off and refunded, extra points added by the team have been removed, and you keep every point you earned. You now have ' || (res->>'after') || ' points.');
  return res;
end $$;

create or replace function public.admin_fresh_start(p_user uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb; nm text := coalesce((select username from public.profiles where id = p_user), 'member');
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'unknown_member'; end if;
  if exists (select 1 from public.admins where user_id = p_user) then raise exception 'is_admin'; end if;
  if exists (select 1 from public.account_holds where kind = 'member' and target = p_user::text) then raise exception 'on_hold'; end if;
  perform public._admin_log('admin_fresh_start', jsonb_build_object('p_user', p_user), nm || ' · fresh start');
  res := public._fresh_start(p_user);
  insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
    'Your account has been given a fresh start by the Cyprus Nights team: points, check-ins, reviews, achievements and shop items start again from zero. Your display name and settings are kept.');
  return res;
end $$;

-- Members: start again from zero themselves (the app asks twice, with a wait and a slide)
create or replace function public.my_fresh_start() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); res jsonb;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  if exists (select 1 from public.account_holds where kind = 'member' and target = uid::text) then raise exception 'on_hold'; end if;
  res := public._fresh_start(uid);
  insert into public.notifications (user_id, kind, body) values (uid, 'account_notice',
    'Your fresh start is done: your points, check-ins, reviews, achievements and shop items start again from zero. Your display name and settings are kept. Have a great night out!');
  return res;
end $$;

revoke all on function public.admin_points_reset(uuid) from public, anon;
revoke all on function public.admin_fresh_start(uuid) from public, anon;
revoke all on function public.my_fresh_start() from public, anon;
grant execute on function public.admin_points_reset(uuid) to authenticated;
grant execute on function public.admin_fresh_start(uuid) to authenticated;
grant execute on function public.my_fresh_start() to authenticated;
