-- 100: Reversible bans for members.
-- Ban: everything the member has done that touches anyone else (check-ins, stays, reviews and their photos,
-- points, stamps, achievements, votes, follows, "going", favourites, deal codes, plan joins, the points bars
-- and acts got from them, challenge points bars paid for them) moves into ban_vault and disappears everywhere.
-- Bar and act achievements that only happened because of them are taken back too (and kept in the vault).
-- Unban and restore: puts every row back exactly as it was. Unban and reset: deletes the vault and their
-- private game data, so the account starts again from zero (display name and settings stay).
create table if not exists public.ban_vault (
  id bigserial primary key, user_id uuid not null, tbl text not null, ord int not null, data jsonb not null,
  moved_at timestamptz not null default now());
create index if not exists ban_vault_user on public.ban_vault (user_id, ord, id);
alter table public.ban_vault enable row level security;
revoke all on public.ban_vault from anon, authenticated;
alter table public.profiles alter column display_name drop default;
alter table public.account_holds add column if not exists prev_board boolean, add column if not exists reason text;

-- move rows matching a condition into the vault ($1 = user id, $2 = review ids, $3 = review ids as text)
create or replace function public._vault_move(p_uid uuid, p_tbl text, p_ord int, p_where text, p_rids uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  execute format('with d as (delete from public.%I t where %s returning t.*) insert into public.ban_vault (user_id, tbl, ord, data) select $1, %L, %s, to_jsonb(d) from d',
                 p_tbl, p_where, p_tbl, p_ord) using p_uid, p_rids, (select array_agg(x::text) from unnest(p_rids) x);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._vault_move(uuid, text, int, text, uuid[]) from public, anon, authenticated;

-- businesses this member gave points to or checked in at
create or replace function public._vault_biz(p_uid uuid) returns table(kind text, target text)
language sql stable security definer set search_path = '' as $$
  select distinct 'venue', (d.data->>'venue_id') from public.ban_vault d where d.user_id = p_uid and d.tbl = 'visits'
  union select distinct d.data->>'kind', d.data->>'target' from public.ban_vault d where d.user_id = p_uid and d.tbl in ('biz_points','biz_points_held')
  union select distinct r.kind, r.target_id from public.ban_vault d join lateral (select d.data->>'kind' kind, d.data->>'target_id' target_id) r on true
    where d.user_id = p_uid and d.tbl = 'reviews'
$$;
revoke all on function public._vault_biz(uuid) from public, anon, authenticated;

-- take back business achievements that no longer hold (kept in the vault under this member, so a restore returns them)
create or replace function public._biz_recheck(p_uid uuid, p_kind text, p_target text) returns int
language plpgsql security definer set search_path = '' as $$
declare a record; n int := 0; reps jsonb := public._biz_repeats(p_kind, p_target);
begin
  for a in select ba.code, d.period from public.biz_achievements ba join public._biz_achv_def() d on d.kind = ba.kind and d.code = ba.code
           left join public._biz_progress(p_kind, p_target) p on p.code = ba.code
           where ba.kind = p_kind and ba.target = p_target
             and ((d.period = 'life' and coalesce(p.cur, 0) < coalesce(p.goal, 1))
               or (d.period <> 'life' and coalesce((reps->ba.code->>0)::int, 0) = 0 and coalesce(p.cur, 0) < coalesce(p.goal, 1))) loop
    perform public._vault_move(p_uid, 'biz_points', 1, format('t.kind = %L and t.target = %L and t.reason = ''achievement'' and t.ref = %L', p_kind, p_target, a.code), null);
    perform public._vault_move(p_uid, 'biz_achievements', 1, format('t.kind = %L and t.target = %L and t.code = %L', p_kind, p_target, a.code), null);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._biz_recheck(uuid, text, text) from public, anon, authenticated;

create or replace function public._vault_out(p_uid uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare rids uuid[] := array(select review_id from public.review_authors where user_id = p_uid);
        b record; nrev int; nvis int; npts int; nach int := 0;
        mine text := '(t.reason in (''checkin'',''visit'',''attend'',''follow'',''going'') and split_part(t.ref, '':'', 1) = $1::text)'
                  || ' or (t.reason = ''review'' and t.ref = any($3))'
                  || ' or (t.reason = ''spend'' and t.ref like ''challenge:%'' and split_part(t.ref, '':'', 3) = $1::text)';
begin
  select coalesce(sum(amount), 0) into npts from public.points_ledger where user_id = p_uid;
  -- children first (deleting the parents would otherwise cascade them away); restored last (ord 3)
  perform public._vault_move(p_uid, 'review_photos', 3, 't.review_id = any($2)', rids);
  perform public._vault_move(p_uid, 'review_videos', 3, 't.review_id = any($2)', rids);
  perform public._vault_move(p_uid, 'review_replies', 3, 't.review_id = any($2)', rids);
  perform public._vault_move(p_uid, 'review_authors', 3, 't.review_id = any($2)', rids);
  perform public._vault_move(p_uid, 'visit_reminders', 3, 't.user_id = $1', rids);
  perform public._vault_move(p_uid, 'biz_points', 2, mine, rids);
  perform public._vault_move(p_uid, 'biz_points_held', 2, 't.src_user = $1', rids);
  nrev := public._vault_move(p_uid, 'reviews', 1, 't.id = any($2)', rids);
  nvis := public._vault_move(p_uid, 'visits', 1, 't.user_id = $1', rids);
  perform public._vault_move(p_uid, x, 1, 't.user_id = $1', rids)
    from unnest(array['stamps','achievements','collectibles','challenge_done','bom_votes','follows','going','favourites','perk_codes','plan_members','points_ledger','points_held']) x;
  perform public._vault_move(p_uid, 'member_follows', 1, 't.follower = $1 or t.followee = $1', rids);
  for b in select * from public._vault_biz(p_uid) where target is not null loop
    nach := nach + public._biz_recheck(p_uid, b.kind, b.target);
  end loop;
  return jsonb_build_object('reviews', nrev, 'visits', nvis, 'points', npts, 'biz_achievements', nach);
end $$;
revoke all on function public._vault_out(uuid) from public, anon, authenticated;

create or replace function public._vault_in(p_uid uuid) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0; t text;
        trig text[] := array['achievements','biz_points','bom_votes','follows','going','points_ledger','review_authors','stamps','visits','biz_achievements'];
begin
  -- put rows back exactly as they were, without re-running the triggers that hand out points (those points are in the vault too)
  foreach t in array trig loop execute format('alter table public.%I disable trigger user', t); end loop;
  for r in select * from public.ban_vault where user_id = p_uid order by ord, id loop
    execute format('insert into public.%I overriding system value select * from jsonb_populate_record(null::public.%I, $1) on conflict do nothing', r.tbl, r.tbl) using r.data;
    n := n + 1;
  end loop;
  foreach t in array trig loop execute format('alter table public.%I enable trigger user', t); end loop;
  delete from public.ban_vault where user_id = p_uid;
  update public.bom_votes set held = false where user_id = p_uid;
  return n;
end $$;
revoke all on function public._vault_in(uuid) from public, anon, authenticated;

-- Admin: ban a member (removes everything), unban and restore, unban and reset
create or replace function public.admin_ban_member(p_user uuid, p_action text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare h public.account_holds; res jsonb; b record; nm text := coalesce((select username from public.profiles where id = p_user), 'member');
        biz jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_user is null or not exists (select 1 from public.profiles where id = p_user) then raise exception 'unknown_member'; end if;
  if exists (select 1 from public.admins where user_id = p_user) then raise exception 'is_admin'; end if;
  select * into h from public.account_holds where kind = 'member' and target = p_user::text;
  perform public._admin_log('admin_ban_member', jsonb_build_object('p_user', p_user, 'p_action', p_action, 'p_reason', p_reason), nm || ' · ' || p_action);
  perform set_config('cn.biz_quiet', 'on', true);

  if p_action = 'ban' then
    if h.target is not null and h.status = 'banned' and exists (select 1 from public.ban_vault where user_id = p_user) then raise exception 'already_banned'; end if;
    insert into public.account_holds (kind, target, held_by, status, reason, prev_board)
      values ('member', p_user::text, auth.uid(), 'banned', left(p_reason, 300), (select on_leaderboard from public.profiles where id = p_user))
      on conflict (kind, target) do update set status = 'banned', reason = excluded.reason, prev_board = coalesce(public.account_holds.prev_board, excluded.prev_board);
    res := public._vault_out(p_user);
    insert into public.checkin_blocks (user_id) values (p_user) on conflict do nothing;
    update public.profiles set on_leaderboard = false where id = p_user;
    insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
      'Your account has been suspended after a safety check. Your check-ins, reviews, points and votes are no longer shown, and check-ins are turned off. If you think this is a mistake, please use Report a problem at the bottom of the page.');
    perform set_config('cn.biz_quiet', 'off', true);
    return res || jsonb_build_object('status', 'banned');
  end if;

  if p_action not in ('restore', 'reset') then raise exception 'bad_action'; end if;
  if h.target is null or h.status <> 'banned' then raise exception 'not_banned'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('k', x.kind, 't', x.target)), '[]') into biz from public._vault_biz(p_user) x where x.target is not null;
  delete from public.account_holds where kind = 'member' and target = p_user::text;
  delete from public.checkin_blocks where user_id = p_user;

  if p_action = 'restore' then
    res := jsonb_build_object('rows', public._vault_in(p_user));
    -- anything earned while held (frozen before the ban) comes back as well
    insert into public.points_ledger overriding system value select * from public.points_held where user_id = p_user on conflict do nothing;
    delete from public.points_held where user_id = p_user;
    insert into public.biz_points select id, kind, target, amount, reason, ref, night, event_id, created_at from public.biz_points_held
      where src_user = p_user and not public._biz_held(kind, target) on conflict do nothing;
    delete from public.biz_points_held where src_user = p_user and not public._biz_held(kind, target);
    update public.profiles set on_leaderboard = coalesce(h.prev_board, true) where id = p_user;
    perform public._award(p_user);
    insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
      'Your account is active again and everything on it has been restored: check-ins, reviews, points and achievements. Thanks for your patience.');
  else
    -- business achievements taken back because of this member stay taken back unless the business earns them again
    delete from public.ban_vault where user_id = p_user;
    delete from public.points_held where user_id = p_user;
    delete from public.biz_points_held where src_user = p_user;
    delete from public.missions where user_id = p_user;
    delete from public.streak_freezes where user_id = p_user;
    delete from public.owned_items where user_id = p_user;
    delete from public.night_plans where user_id = p_user;
    delete from public.my_calendar where user_id = p_user;
    delete from public.visit_flags where user_id = p_user;
    delete from public.notifications where user_id = p_user;
    update public.profiles set on_leaderboard = coalesce(h.prev_board, true), frame = null, badge = null, badges = '{}', banner = null, name_style = null, cover = null, pinned_review = null where id = p_user;
    res := jsonb_build_object('reset', true);
    insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
      'Your account is active again. It has been reset, so your points, check-ins, reviews and achievements start again from zero. Your display name and settings are kept.');
  end if;
  for b in select x->>'k' k, x->>'t' t from jsonb_array_elements(biz) x loop
    perform public._biz_award(b.k, b.t, 100000);
  end loop;
  perform set_config('cn.biz_quiet', 'off', true);
  return res || jsonb_build_object('status', p_action);
end $$;
revoke all on function public.admin_ban_member(uuid, text, text) from public, anon;
grant execute on function public.admin_ban_member(uuid, text, text) to authenticated;

-- The Safety page's older member "Ban" and "Unfreeze" go through the vault too (applied as admin_hold_member_ban_uses_vault):
-- admin_hold('member', id, 'ban') = admin_ban_member(id, 'ban', 'Safety check'); 'unfreeze' on a banned member = restore.

-- admin_ban_summary(p_user): what a ban is holding in the vault (applied as admin_ban_summary)
create or replace function public.admin_ban_summary(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return (select jsonb_build_object(
    'visits', count(*) filter (where tbl = 'visits'), 'reviews', count(*) filter (where tbl = 'reviews'),
    'points', coalesce(sum((data->>'amount')::int) filter (where tbl in ('points_ledger','points_held')), 0),
    'votes', count(*) filter (where tbl = 'bom_votes'), 'follows', count(*) filter (where tbl in ('follows','member_follows')),
    'biz_achievements', count(*) filter (where tbl = 'biz_achievements'), 'rows', count(*),
    'reason', (select reason from public.account_holds where kind = 'member' and target = p_user::text),
    'since', (select since from public.account_holds where kind = 'member' and target = p_user::text))
    from public.ban_vault where user_id = p_user);
end $$;
revoke all on function public.admin_ban_summary(uuid) from public, anon;
grant execute on function public.admin_ban_summary(uuid) to authenticated;
