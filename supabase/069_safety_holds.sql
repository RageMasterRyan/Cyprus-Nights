-- 069: Daily safety check and frozen accounts.
-- A daily scan flags members, bars and acts gaining points unusually fast and notifies admins, who dismiss or freeze.
-- A frozen account works as normal for its owner, but what it does is held back from the records everyone else sees:
--  points go to points_held / biz_points_held instead of the ledgers, Bar of the Month votes are marked held,
--  its reviews are hidden from others, its follows and Going taps aren't counted, and a frozen bar or act drops out
--  of leaderboards and Bar of the Month. Unfreezing moves everything held onto the records; banning discards it.

create table if not exists public.account_holds (
  kind text not null check (kind in ('member','venue','act')),
  target text not null,
  status text not null default 'frozen' check (status in ('frozen','banned')),
  since timestamptz not null default now(),
  held_by uuid,
  primary key (kind, target));
alter table public.account_holds enable row level security;

create table if not exists public.safety_flags (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('member','venue','act')),
  target text not null,
  reason text not null,
  detail text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz, resolution text, resolved_by uuid);
create unique index if not exists safety_flags_open on public.safety_flags (kind, target) where resolved_at is null;
alter table public.safety_flags enable row level security;

create table if not exists public.points_held (like public.points_ledger including all);
alter table public.points_held enable row level security;
create table if not exists public.biz_points_held (like public.biz_points including all);
alter table public.biz_points_held add column if not exists src_user uuid;
alter table public.biz_points_held enable row level security;
alter table public.bom_votes add column if not exists held boolean not null default false;

create or replace view public.points_all as select * from public.points_ledger union all select * from public.points_held;
revoke all on public.points_all from public, anon, authenticated;

create or replace function public._member_held(p_uid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_uid is not null and exists (select 1 from public.account_holds where kind = 'member' and target = p_uid::text)
$$;
create or replace function public._biz_held(p_kind text, p_target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.account_holds where kind = p_kind and target = p_target)
$$;
revoke all on function public._member_held(uuid) from public, anon, authenticated;
revoke all on function public._biz_held(text, text) from public, anon, authenticated;

-- Divert points earned by a held member.
create or replace function public._hold_points() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.reason <> 'adjust' and public._member_held(new.user_id) then
    insert into public.points_held overriding system value select (new).* on conflict do nothing;
    return null;
  end if;
  return new;
end $$;
drop trigger if exists hold_points on public.points_ledger;
create trigger hold_points before insert on public.points_ledger for each row execute function public._hold_points();

-- Divert business points earned by a held bar or act, or given by a held member.
create or replace function public._hold_biz_points() returns trigger
language plpgsql security definer set search_path = '' as $$
declare u text;
begin
  u := case when new.reason in ('checkin','visit','attend','follow','going') then split_part(new.ref, ':', 1)
            when new.reason = 'review' then (select user_id::text from public.review_authors where review_id::text = new.ref)
            when new.reason = 'spend' and new.ref like 'challenge:%' then split_part(new.ref, ':', 3) end;
  if u !~ '^[0-9a-f-]{36}$' then u := null; end if;
  if (new.reason <> 'spend' and public._biz_held(new.kind, new.target)) or public._member_held(u::uuid) then
    insert into public.biz_points_held select (new).*, u::uuid on conflict do nothing;
    return null;
  end if;
  return new;
end $$;
drop trigger if exists hold_biz_points on public.biz_points;
create trigger hold_biz_points before insert on public.biz_points for each row execute function public._hold_biz_points();

create or replace function public._hold_votes() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public._member_held(new.user_id) then new.held := true; end if;
  return new;
end $$;
drop trigger if exists hold_votes on public.bom_votes;
create trigger hold_votes before insert on public.bom_votes for each row execute function public._hold_votes();

-- Reviews (and their photos) by a held member, written since the hold, are hidden from everyone but the author.
create or replace function public._review_visible(p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.review_authors ra join public.reviews r on r.id = ra.review_id
    join public.account_holds h on h.kind = 'member' and h.target = ra.user_id::text
    where ra.review_id = p_id and r.created_at >= h.since and ra.user_id is distinct from (select auth.uid()))
$$;
grant execute on function public._review_visible(uuid) to anon, authenticated;
drop policy if exists "reviews public read" on public.reviews;
create policy "reviews public read" on public.reviews for select to anon, authenticated using (public._review_visible(id));
drop policy if exists "review photos public read" on public.review_photos;
create policy "review photos public read" on public.review_photos for select to anon, authenticated using (public._review_visible(review_id));

do $mig$
declare f text; fn text;
begin
  -- Own-account reads see held points too, so a frozen member's passport, balance and spending work as normal.
  foreach fn in array array['public.my_passport()','public.starter_quest()','public._mission_json(uuid)','public._starter_done(uuid)','public.set_username(text)','public.swap_mission()','public._spend(uuid,integer,text)'] loop
    begin
      f := pg_get_functiondef(fn::regprocedure);
    exception when others then
      f := null;
    end;
    if f is null then continue; end if;
    f := regexp_replace(f, '(?<!insert into )public\.points_ledger', 'public.points_all', 'g');
    execute f;
  end loop;

  f := pg_get_functiondef('public.bom_standings()'::regprocedure);
  f := replace(f, 'from public.bom_votes where month = public._bom_month() group by', 'from public.bom_votes where month = public._bom_month() and not held and not public._biz_held(''venue'', venue_id) group by');
  if position('not held' in f) = 0 then raise exception 'standings edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._crown_bar_of_month()'::regprocedure);
  f := replace(f, 'from public.bom_votes where month = lm and district is not null group by', 'from public.bom_votes where month = lm and district is not null and not held and not public._biz_held(''venue'', venue_id) group by');
  if position('not held' in f) = 0 then raise exception 'crown edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._lb_scores'::regproc);
  f := replace(f, 'from public.bom_votes v where p_metric', 'from public.bom_votes v where not v.held and p_metric');
  f := replace(f, 'public._lb_scores(', 'public._lb_scores_raw(');
  if position('not v.held' in f) = 0 or position('_lb_scores_raw(' in f) = 0 then raise exception 'lb edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.follower_counts()'::regprocedure);
  f := replace(f, 'from public.follows f group by', 'from public.follows f where not public._member_held(f.user_id) group by');
  if position('_member_held' in f) = 0 then raise exception 'followers edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.going_counts()'::regprocedure);
  f := replace(f, 'and e.cancelled_at is null group by', 'and e.cancelled_at is null and not public._member_held(g.user_id) group by');
  if position('_member_held' in f) = 0 then raise exception 'going edit did not apply'; end if;
  execute f;

  f := regexp_replace(pg_get_functiondef('public._push_title(text)'::regprocedure), 'when ''admin_message'' then', 'when ''safety_flag'' then ''Safety check'' when ''admin_message'' then');
  if position('safety_flag' in f) = 0 then raise exception 'push title edit did not apply'; end if;
  execute f;
end $mig$;

create or replace function public._lb_scores(p_kind text, p_metric text, p_from date, p_to date) returns table(id text, n numeric)
language sql stable security definer set search_path = '' as $$
  select x.id, x.n from public._lb_scores_raw(p_kind, p_metric, p_from, p_to) x where not public._biz_held(p_kind, x.id)
$$;
revoke all on function public._lb_scores_raw(text, text, date, date) from public, anon, authenticated;

-- The daily scan.
create or replace function public._safety_scan() returns int
language plpgsql security definer set search_path = '' as $$
declare made int := 0; n int; r record; a uuid;
begin
  -- Members: more than 300 points, or more than 8 verified visits, in 24 hours.
  for r in select user_id::text t, sum(amount)::int pts from public.points_all
           where created_at > now() - interval '24 hours' and amount > 0 and reason <> 'adjust' group by user_id having sum(amount) > 300 loop
    insert into public.safety_flags (kind, target, reason, detail) values ('member', r.t, 'fast_points', r.pts || ' points earned in the last 24 hours')
      on conflict (kind, target) where resolved_at is null do nothing;
    get diagnostics n = row_count; made := made + n;
  end loop;
  for r in select user_id::text t, count(*)::int c from public.visits
           where confirmed_at > now() - interval '24 hours' group by user_id having count(*) > 8 loop
    insert into public.safety_flags (kind, target, reason, detail) values ('member', r.t, 'many_visits', r.c || ' verified visits in the last 24 hours')
      on conflict (kind, target) where resolved_at is null do nothing;
    get diagnostics n = row_count; made := made + n;
  end loop;
  -- Bars and acts: points from customers in 24 hours above 60 and over 5 times their daily average for the 30 days before.
  for r in select b.kind, b.target, sum(b.amount) filter (where b.created_at > now() - interval '24 hours')::int recent,
                  coalesce(sum(b.amount) filter (where b.created_at <= now() - interval '24 hours'), 0)::numeric / 30 avg_day
           from public.biz_points b
           where b.created_at > now() - interval '31 days' and b.amount > 0 and b.reason not in ('achievement','award')
             and not exists (select 1 from public.venues v where b.kind = 'venue' and v.id = b.target and v.test_only)
             and not exists (select 1 from public.acts x where b.kind = 'act' and x.id = b.target and x.test_only)
           group by b.kind, b.target loop
    if coalesce(r.recent, 0) > greatest(60, 5 * r.avg_day) then
      insert into public.safety_flags (kind, target, reason, detail) values (r.kind, r.target, 'fast_points',
        r.recent || ' points from customers in the last 24 hours (usually about ' || round(r.avg_day) || ' a day)')
        on conflict (kind, target) where resolved_at is null do nothing;
      get diagnostics n = row_count; made := made + n;
    end if;
  end loop;
  -- Bars: 10 or more check-ins in 24 hours, at least 70% from accounts less than a week old.
  for r in select v.venue_id t, count(*)::int c, count(*) filter (where u.created_at > now() - interval '7 days')::int fresh
           from public.visits v join auth.users u on u.id = v.user_id join public.venues ve on ve.id = v.venue_id and not ve.test_only
           where v.started_at > now() - interval '24 hours' group by v.venue_id loop
    if r.c >= 10 and r.fresh >= 0.7 * r.c then
      insert into public.safety_flags (kind, target, reason, detail) values ('venue', r.t, 'new_accounts',
        r.fresh || ' of ' || r.c || ' check-ins in the last 24 hours came from accounts less than a week old')
        on conflict (kind, target) where resolved_at is null do nothing;
      get diagnostics n = row_count; made := made + n;
    end if;
  end loop;
  -- Nothing new to say about accounts already frozen or banned.
  update public.safety_flags f set resolved_at = now(), resolution = 'already_held'
   where f.resolved_at is null and exists (select 1 from public.account_holds h where h.kind = f.kind and h.target = f.target);
  if made > 0 then
    n := (select count(*) from public.safety_flags where resolved_at is null);
    for a in select user_id from public.admins loop
      insert into public.notifications (user_id, kind, body) values (a, 'safety_flag',
        '🛡️ Daily safety check: ' || n || case when n = 1 then ' account is' else ' accounts are' end || ' gaining points unusually fast. Dismiss or freeze in Admin → Safety.');
    end loop;
  end if;
  return made;
end $$;
revoke all on function public._safety_scan() from public, anon, authenticated;

create or replace function public._hold_name(p_kind text, p_target text) returns text
language sql stable security definer set search_path = '' as $$
  select case p_kind when 'member' then coalesce((select username from public.profiles where id::text = p_target), 'A member without a display name')
                     when 'venue' then (select name from public.venues where id = p_target)
                     else (select name from public.acts where id = p_target) end
$$;
revoke all on function public._hold_name(text, text) from public, anon, authenticated;

create or replace function public.admin_safety() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'flags', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'k', f.kind, 't', f.target, 'name', public._hold_name(f.kind, f.target),
                'reason', f.reason, 'detail', f.detail, 'at', f.created_at) order by f.created_at desc)
              from public.safety_flags f where f.resolved_at is null), '[]'),
    'holds', coalesce((select jsonb_agg(jsonb_build_object('k', h.kind, 't', h.target, 'name', public._hold_name(h.kind, h.target), 'status', h.status, 'since', h.since,
                'pts', case when h.kind = 'member' then (select coalesce(sum(amount), 0) from public.points_held where user_id::text = h.target)
                            else (select coalesce(sum(amount), 0) from public.biz_points_held where kind = h.kind and target = h.target) end) order by h.since desc)
              from public.account_holds h), '[]'));
end $$;
revoke all on function public.admin_safety() from public, anon;
grant execute on function public.admin_safety() to authenticated;

create or replace function public.admin_safety_flag(p_flag uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare f record;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into f from public.safety_flags where id = p_flag and resolved_at is null;
  if not found then raise exception 'no_such_flag'; end if;
  if p_action = 'freeze' then
    insert into public.account_holds (kind, target, held_by) values (f.kind, f.target, (select auth.uid())) on conflict do nothing;
  elsif p_action <> 'dismiss' then raise exception 'bad_action'; end if;
  update public.safety_flags set resolved_at = now(), resolution = case when p_action = 'freeze' then 'frozen' else 'dismissed' end, resolved_by = (select auth.uid()) where id = p_flag;
  return case when p_action = 'freeze' then 'frozen' else 'dismissed' end;
end $$;
revoke all on function public.admin_safety_flag(uuid, text) from public, anon;
grant execute on function public.admin_safety_flag(uuid, text) to authenticated;

create or replace function public.admin_hold(p_kind text, p_target text, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare h record; uid uuid; r record; owner uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into h from public.account_holds where kind = p_kind and target = p_target;
  if not found then raise exception 'not_held'; end if;
  if p_action = 'unfreeze' then
    delete from public.account_holds where kind = p_kind and target = p_target;
    perform set_config('cn.biz_quiet', 'on', true);
    if p_kind = 'member' then
      uid := p_target::uuid;
      delete from public.checkin_blocks where user_id = uid and h.status = 'banned';
      insert into public.points_ledger overriding system value select * from public.points_held where user_id = uid on conflict do nothing;
      delete from public.points_held where user_id = uid;
      update public.bom_votes set held = false where user_id = uid;
      for r in select distinct kind, target from public.biz_points_held where src_user = uid and not public._biz_held(kind, target) loop
        insert into public.biz_points select id, kind, target, amount, reason, ref, night, event_id, created_at from public.biz_points_held
          where src_user = uid and kind = r.kind and target = r.target on conflict do nothing;
        delete from public.biz_points_held where src_user = uid and kind = r.kind and target = r.target;
        perform public._biz_award(r.kind, r.target, 100000);
      end loop;
      perform public._award(uid);
    else
      insert into public.biz_points select id, kind, target, amount, reason, ref, night, event_id, created_at from public.biz_points_held
        where kind = p_kind and target = p_target and not public._member_held(src_user) on conflict do nothing;
      delete from public.biz_points_held where kind = p_kind and target = p_target and not public._member_held(src_user);
      perform public._biz_award(p_kind, p_target, 100000);
    end if;
    perform set_config('cn.biz_quiet', 'off', true);
    return 'unfrozen';
  elsif p_action = 'ban' then
    update public.account_holds set status = 'banned' where kind = p_kind and target = p_target;
    if p_kind = 'member' then
      uid := p_target::uuid;
      delete from public.points_held where user_id = uid;
      delete from public.biz_points_held where src_user = uid;
      delete from public.bom_votes where user_id = uid and held;
      delete from public.reviews rv using public.review_authors ra where ra.review_id = rv.id and ra.user_id = uid and rv.created_at >= h.since;
      insert into public.checkin_blocks (user_id) values (uid) on conflict do nothing;
      update public.profiles set on_leaderboard = false where id = uid;
      insert into public.notifications (user_id, kind, body) values (uid, 'account_notice',
        'Your account has been suspended after a safety check found unusual activity. Points, reviews and votes since the check have been removed, and check-ins are turned off. If you think this is a mistake, please use Report a problem at the bottom of the page.');
    else
      delete from public.biz_points_held where kind = p_kind and target = p_target;
      if p_kind = 'venue' then select claimed_by into owner from public.venues where id = p_target; else select claimed_by into owner from public.acts where id = p_target; end if;
      if owner is not null then
        insert into public.notifications (user_id, kind, venue_id, act_id, body) values (owner, 'account_notice',
          case when p_kind = 'venue' then p_target end, case when p_kind = 'act' then p_target end,
          'After a safety check found unusual activity, ' || public._hold_name(p_kind, p_target) || ' no longer earns points or appears on leaderboards or in Bar of the Month. Your page and shows stay up. If you think this is a mistake, please use Report a problem at the bottom of the page.');
      end if;
    end if;
    return 'banned';
  end if;
  raise exception 'bad_action';
end $$;
revoke all on function public.admin_hold(text, text, text) from public, anon;
grant execute on function public.admin_hold(text, text, text) to authenticated;

select cron.schedule('daily-safety-check', '7 2 * * *', 'select public._safety_scan()');
