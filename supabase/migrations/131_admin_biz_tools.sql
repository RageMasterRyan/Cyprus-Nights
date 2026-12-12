-- 131: admin tools for bar and act profiles, like the member tools.
-- Points added "just for spending" (reason 'grant') don't count towards level; admin adjustments ('adjust') count both ways.

-- Business points can now be adjusted or gifted by the team
alter table public.biz_points drop constraint if exists biz_points_reason_check;
alter table public.biz_points add constraint biz_points_reason_check check (reason = any (array['checkin','visit','review','going','attend','follow','favourite','achievement','spend','adjust','grant']));
alter table public.biz_points_held drop constraint if exists biz_points_held_reason_check;
alter table public.biz_points_held add constraint biz_points_held_reason_check check (reason = any (array['checkin','visit','review','going','attend','follow','favourite','achievement','spend','adjust','grant']));

alter table public.venues add column if not exists hidden boolean not null default false;
alter table public.acts add column if not exists hidden boolean not null default false;
drop policy if exists "venues public read" on public.venues;
create policy "venues public read" on public.venues for select to anon, authenticated
  using (not hidden or claimed_by = (select auth.uid()) or public.is_admin());
drop policy if exists "acts public read" on public.acts;
create policy "acts public read" on public.acts for select to anon, authenticated
  using (not hidden or claimed_by = (select auth.uid()) or public.is_admin());

do $mig$
declare f text; fn text;
begin
  foreach fn in array array['public._biz_total(text,text)', 'public.biz_flair_all()', 'public._lb_scores_raw(text,text,date,date)', 'public._biz_occ(text,text)', 'public.biz_profile(text,text)'] loop
    f := pg_get_functiondef(fn::regprocedure);
    f := replace(f, ' amount > 0', $r$ ((amount > 0 and reason <> 'grant') or reason = 'adjust')$r$);
    execute f;
  end loop;
end $mig$;

create or replace function public._biz_name(p_kind text, p_target text) returns text
language sql stable security definer set search_path = '' as $$
  select case when p_kind = 'venue' then (select name from public.venues where id = p_target) else (select name from public.acts where id = p_target) end;
$$;
create or replace function public._biz_owner(p_kind text, p_target text) returns uuid
language sql stable security definer set search_path = '' as $$
  select case when p_kind = 'venue' then (select claimed_by from public.venues where id = p_target) else (select claimed_by from public.acts where id = p_target) end;
$$;
revoke all on function public._biz_name(text, text) from public, anon, authenticated;
revoke all on function public._biz_owner(text, text) from public, anon, authenticated;

create or replace function public._biz_notify(p_kind text, p_target text, p_body text) returns void
language plpgsql security definer set search_path = '' as $$
declare o uuid := public._biz_owner(p_kind, p_target);
begin
  if o is null then return; end if;
  insert into public.notifications (user_id, kind, venue_id, act_id, body)
    values (o, 'account_notice', case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end, p_body);
end $$;
revoke all on function public._biz_notify(text, text, text) from public, anon, authenticated;

-- Everything an admin needs to see about one bar or act
create or replace function public.admin_biz(p_kind text, p_target text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare nm text; o uuid; hid boolean; tst boolean; dist text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind = 'venue' then select name, claimed_by, hidden, test_only, district into nm, o, hid, tst, dist from public.venues where id = p_target;
  elsif p_kind = 'act' then select name, claimed_by, hidden, test_only into nm, o, hid, tst from public.acts where id = p_target;
  else raise exception 'bad_kind'; end if;
  if nm is null then raise exception 'not_found'; end if;
  return jsonb_build_object('kind', p_kind, 'id', p_target, 'name', nm, 'district', dist, 'hidden', hid, 'test', tst,
    'owner', (select username from public.profiles where id = o), 'owner_id', o,
    'pending_claims', (select count(*) from public.claims where kind = p_kind and target_id = p_target and status = 'pending'),
    'balance', public._biz_balance(p_kind, p_target), 'earned', public._biz_total(p_kind, p_target),
    'level', public._biz_level(public._biz_total(p_kind, p_target), p_kind),
    'achievements', (select count(*) from public.biz_achievements where kind = p_kind and target = p_target),
    'owned', coalesce((select jsonb_agg(item order by bought_at) from public.biz_owned where kind = p_kind and target = p_target), '[]'::jsonb),
    'hold', (select status from public.account_holds where kind = p_kind and target = p_target),
    'followers', (select count(*) from public.follows where kind = p_kind and target_id = p_target),
    'reviews', (select count(*) from public.reviews where kind = p_kind and target_id = p_target),
    'shows_30', (select count(*) from public.events where ((p_kind = 'venue' and venue_id = p_target) or (p_kind = 'act' and p_target = any(act_ids))) and event_date >= current_date - 30),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('a', amount, 'r', reason, 'ref', ref, 't', created_at) order by created_at desc)
       from (select * from public.biz_points where kind = p_kind and target = p_target order by created_at desc limit 25) x), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('t', at, 'l', label, 'a', action) order by at desc)
       from (select * from public.admin_log where args->>'p_target' = p_target order by at desc limit 15) y), '[]'::jsonb));
end $$;

create or replace function public.admin_biz_points(p_kind text, p_target text, p_amount integer, p_reason text, p_spend_only boolean default false) returns integer
language plpgsql security definer set search_path = '' as $$
declare r text := trim(coalesce(p_reason, '')); nm text := public._biz_name(p_kind, p_target); so boolean := coalesce(p_spend_only, false) and p_amount > 0; lv int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if nm is null then raise exception 'not_found'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 100000 then raise exception 'bad_points'; end if;
  if length(r) < 3 or length(r) > 200 then raise exception 'bad_reason'; end if;
  perform public._admin_log('admin_biz_points', jsonb_build_object('p_kind', p_kind, 'p_target', p_target, 'p_amount', p_amount, 'p_reason', r, 'p_spend_only', so),
    nm || ' · ' || case when p_amount > 0 then '+' else '' end || p_amount || ' points' || case when so then ' (spending only)' else '' end || ' · ' || r);
  lv := public._biz_level(public._biz_total(p_kind, p_target), p_kind);
  insert into public.biz_points (kind, target, amount, reason, ref) values (p_kind, p_target, p_amount, case when so then 'grant' else 'adjust' end, 'admin:' || gen_random_uuid() || ':' || r);
  perform public._biz_notify(p_kind, p_target, 'The Cyprus Nights team ' || case when p_amount > 0 then 'added ' || p_amount || ' points to ' else 'took ' || abs(p_amount) || ' points off ' end || nm
    || case when so then ' to spend in the business shop (they don''t count towards its level or the leaderboards)' else '' end || ': ' || r || '.');
  perform public._biz_award(p_kind, p_target, lv);
  return public._biz_balance(p_kind, p_target);
end $$;

-- Refund and take off everything bought, remove points added by the team, and re-check achievements from the real activity
create or replace function public.admin_biz_points_reset(p_kind text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := public._biz_name(p_kind, p_target); before int; items int; adm int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if nm is null then raise exception 'not_found'; end if;
  before := public._biz_balance(p_kind, p_target);
  perform public._admin_log('admin_biz_points_reset', jsonb_build_object('p_kind', p_kind, 'p_target', p_target), nm || ' · points reset');
  select count(*) into items from public.biz_owned where kind = p_kind and target = p_target;
  delete from public.biz_owned where kind = p_kind and target = p_target;
  delete from public.biz_flair where kind = p_kind and target = p_target;
  delete from public.biz_points where kind = p_kind and target = p_target and reason = 'spend';
  delete from public.biz_points where kind = p_kind and target = p_target and reason in ('adjust', 'grant');
  get diagnostics adm = row_count;
  delete from public.biz_points where kind = p_kind and target = p_target and reason = 'achievement';
  delete from public.biz_achievements where kind = p_kind and target = p_target;
  perform set_config('cn.biz_quiet', 'on', true);
  perform public._biz_award(p_kind, p_target, 100000);
  perform set_config('cn.biz_quiet', 'off', true);
  perform public._biz_notify(p_kind, p_target, 'The Cyprus Nights team reset the points for ' || nm || ': shop items were refunded and taken off, points added by the team were removed, and achievements were checked again from real activity. It now has ' || public._biz_balance(p_kind, p_target) || ' points.');
  return jsonb_build_object('before', before, 'after', public._biz_balance(p_kind, p_target), 'items', items, 'admin_points', adm);
end $$;

-- Start the profile's points from zero: every point, award and shop item goes. The page, shows and reviews stay.
create or replace function public.admin_biz_fresh(p_kind text, p_target text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := public._biz_name(p_kind, p_target); before int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if nm is null then raise exception 'not_found'; end if;
  before := public._biz_balance(p_kind, p_target);
  perform public._admin_log('admin_biz_fresh', jsonb_build_object('p_kind', p_kind, 'p_target', p_target), nm || ' · points and awards started from zero');
  delete from public.biz_points where kind = p_kind and target = p_target;
  delete from public.biz_points_held where kind = p_kind and target = p_target;
  delete from public.biz_achievements where kind = p_kind and target = p_target;
  delete from public.biz_owned where kind = p_kind and target = p_target;
  delete from public.biz_flair where kind = p_kind and target = p_target;
  perform public._biz_notify(p_kind, p_target, 'The Cyprus Nights team started ' || nm || '’s points and awards again from zero. Your page, shows and reviews are unchanged.');
  return jsonb_build_object('before', before, 'after', 0);
end $$;

-- Re-check achievements only (adds any that were missed)
create or replace function public.admin_biz_recheck(p_kind text, p_target text) returns integer
language plpgsql security definer set search_path = '' as $$
declare nm text := public._biz_name(p_kind, p_target); n0 int; n1 int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if nm is null then raise exception 'not_found'; end if;
  select count(*) into n0 from public.biz_achievements where kind = p_kind and target = p_target;
  perform public._biz_award(p_kind, p_target, 100000);
  select count(*) into n1 from public.biz_achievements where kind = p_kind and target = p_target;
  perform public._admin_log('admin_biz_recheck', jsonb_build_object('p_kind', p_kind, 'p_target', p_target), nm || ' · achievements re-checked (' || (n1 - n0) || ' new)');
  return n1 - n0;
end $$;

-- Owner: remove, or hand the profile to a member by display name
create or replace function public.admin_biz_owner(p_kind text, p_target text, p_action text, p_name text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare nm text := public._biz_name(p_kind, p_target); old uuid := public._biz_owner(p_kind, p_target); nu uuid; nun text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if nm is null then raise exception 'not_found'; end if;
  if p_action = 'remove' then
    if old is null then return 'no_owner'; end if;
    if p_kind = 'venue' then update public.venues set claimed_by = null where id = p_target; else update public.acts set claimed_by = null where id = p_target; end if;
    update public.claims set status = 'rejected' where kind = p_kind and target_id = p_target and status = 'verified';
    perform public._notify(old, 'Your verification for ' || nm || ' was removed by the Cyprus Nights team. If you think this is a mistake, please use Report a problem at the top of the page.', 'claim_removed', case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end);
    perform public._admin_log('admin_biz_owner', jsonb_build_object('p_kind', p_kind, 'p_target', p_target, 'p_action', p_action), nm || ' · owner removed');
    return 'removed';
  elsif p_action = 'set' then
    select id, username into nu, nun from public.profiles where lower(username) = lower(btrim(coalesce(p_name, '')));
    if nu is null then raise exception 'no_such_member'; end if;
    if old is not null and old <> nu then
      update public.claims set status = 'rejected' where kind = p_kind and target_id = p_target and status = 'verified' and user_id = old;
      perform public._notify(old, 'Your verification for ' || nm || ' was moved to another account by the Cyprus Nights team. If you think this is a mistake, please use Report a problem at the top of the page.', 'claim_removed', case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end);
    end if;
    if p_kind = 'venue' then update public.venues set claimed_by = nu where id = p_target; else update public.acts set claimed_by = nu where id = p_target; end if;
    insert into public.claims (user_id, kind, target_id, status, method) values (nu, p_kind, p_target, 'verified', 'admin')
      on conflict (user_id, kind, target_id) do update set status = 'verified';
    perform public._notify(nu, 'You’re now the verified owner of ' || nm || ' on Cyprus Nights. Open it from the Business button to manage it.', 'claim_verified', case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end);
    perform public._admin_log('admin_biz_owner', jsonb_build_object('p_kind', p_kind, 'p_target', p_target, 'p_action', p_action, 'p_name', nun), nm || ' · owner set to ' || nun);
    return 'set';
  end if;
  raise exception 'bad_action';
end $$;

-- Hide a profile from everyone but its owner and admins (or show it again)
create or replace function public.admin_biz_hide(p_kind text, p_target text, p_hide boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare nm text := public._biz_name(p_kind, p_target);
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if nm is null then raise exception 'not_found'; end if;
  if p_kind = 'venue' then update public.venues set hidden = coalesce(p_hide, false) where id = p_target; else update public.acts set hidden = coalesce(p_hide, false) where id = p_target; end if;
  perform public._admin_log('admin_biz_hide', jsonb_build_object('p_kind', p_kind, 'p_target', p_target, 'p_hide', p_hide), nm || case when p_hide then ' · hidden' else ' · shown again' end);
  perform public._biz_notify(p_kind, p_target, case when p_hide then nm || ' has been hidden from Cyprus Nights by the team. You can still see and edit it. If you have a question, please use Report a problem at the top of the page.' else nm || ' is visible on Cyprus Nights again.' end);
  return coalesce(p_hide, false);
end $$;

do $g$
declare f text;
begin
  foreach f in array array['admin_biz(text,text)','admin_biz_points(text,text,integer,text,boolean)','admin_biz_points_reset(text,text)','admin_biz_fresh(text,text)','admin_biz_recheck(text,text)','admin_biz_owner(text,text,text,text)','admin_biz_hide(text,text,boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $g$;

-- The venues/acts read policies call is_admin(); guests must be able to run it (it returns false for them)
grant execute on function public.is_admin() to anon;
