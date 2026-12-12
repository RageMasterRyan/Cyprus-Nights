-- 078: Admin tools: member lookup (with points adjustments and pausing), merging duplicate bars or acts,
-- listing health (quiet bars, missing pictures, stale hours, broken websites, seasonal reminders),
-- calendar feeds for the schedule check, and an announcement banner for everyone.
-- Every function checks is_admin() itself and writes a line to the admin activity log.

-- ===== Member lookup =====
create or replace function public.admin_member_search(p_q text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare q text := lower(trim(coalesce(p_q, '')));
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if length(q) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'name') from (
    select jsonb_build_object('id', p.id, 'name', p.username, 'joined', p.created_at,
      'level', public._member_level(coalesce((select sum(amount) from public.points_all pa where pa.user_id = p.id and (amount > 0 or reason = 'adjust')), 0)::int),
      'held', (select status from public.account_holds h where h.kind = 'member' and h.target = p.id::text)) x
    from public.profiles p where p.username is not null and lower(p.username) like '%' || replace(replace(q, '%', ''), '_', '\_') || '%'
    order by (lower(p.username) = q) desc, length(p.username) limit 20) s), '[]'::jsonb);
end $$;

create or replace function public.admin_member(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p record; earned int; bal int;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into p from public.profiles where id = p_user;
  if not found then raise exception 'no_such_member'; end if;
  select coalesce(sum(amount) filter (where amount > 0 or reason = 'adjust'), 0), coalesce(sum(amount), 0) into earned, bal from public.points_all where user_id = p_user;
  return jsonb_build_object(
    'id', p.id, 'name', p.username, 'joined', p.created_at, 'earned', earned, 'balance', bal, 'level', public._member_level(earned),
    'on_board', p.on_leaderboard,
    'hold', (select jsonb_build_object('status', status, 'since', since) from public.account_holds where kind = 'member' and target = p_user::text),
    'paused', exists (select 1 from public.checkin_blocks where user_id = p_user),
    'history', coalesce((select jsonb_agg(jsonb_build_object('a', amount, 'r', reason, 'f', ref, 't', created_at) order by created_at desc, id desc)
       from (select * from public.points_all where user_id = p_user order by created_at desc, id desc limit 30) h), '[]'::jsonb),
    'visits', coalesce((select jsonb_agg(jsonb_build_object('venue', v.venue_id, 'name', ve.name, 'at', v.started_at, 'ok', v.confirmed_at is not null) order by v.started_at desc)
       from (select * from public.visits where user_id = p_user order by started_at desc limit 20) v left join public.venues ve on ve.id = v.venue_id), '[]'::jsonb),
    'reviews', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'target', r.target_id, 'name', coalesce(ve.name, ac.name, r.target_id), 'rating', r.rating, 'at', r.created_at) order by r.created_at desc)
       from (select rv.* from public.reviews rv join public.review_authors ra on ra.review_id = rv.id where ra.user_id = p_user order by rv.created_at desc limit 20) r
       left join public.venues ve on r.kind = 'venue' and ve.id = r.target_id left join public.acts ac on r.kind = 'act' and ac.id = r.target_id), '[]'::jsonb),
    'owns', coalesce((select jsonb_agg(o) from (
        select jsonb_build_object('kind', 'venue', 'id', id, 'name', name) o from public.venues where claimed_by = p_user
        union all select jsonb_build_object('kind', 'act', 'id', id, 'name', name) from public.acts where claimed_by = p_user
        union all select jsonb_build_object('kind', 'taxi', 'id', id, 'name', name) from public.taxis where claimed_by = p_user) s), '[]'::jsonb));
end $$;

create or replace function public.admin_adjust_points(p_user uuid, p_amount int, p_reason text) returns int
language plpgsql security definer set search_path = '' as $$
declare r text := trim(coalesce(p_reason, '')); nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 10000 then raise exception 'bad_points'; end if;
  if length(r) < 3 or length(r) > 200 then raise exception 'bad_reason'; end if;
  select username into nm from public.profiles where id = p_user;
  if not found then raise exception 'no_such_member'; end if;
  perform public._admin_log('admin_adjust_points', jsonb_build_object('p_user', p_user, 'p_amount', p_amount, 'p_reason', r),
    coalesce(nm, 'a member') || ' · ' || case when p_amount > 0 then '+' else '' end || p_amount || ' points · ' || r);
  insert into public.points_ledger (user_id, reason, amount, ref) values (p_user, 'adjust', p_amount, 'admin:' || gen_random_uuid() || ':' || r);
  insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
    'The Cyprus Nights team ' || case when p_amount > 0 then 'added ' || p_amount || ' points to' else 'took ' || abs(p_amount) || ' points off' end
    || ' your account: ' || r || '. If you have a question, please use Report a problem at the bottom of the page.');
  return (select coalesce(sum(amount), 0) from public.points_all where user_id = p_user);
end $$;

-- Freeze a member, bar or act straight away (the same hold the daily safety check uses; unfreeze and ban stay in admin_hold).
create or replace function public.admin_freeze(p_kind text, p_target text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind not in ('member', 'venue', 'act') then raise exception 'bad_kind'; end if;
  perform public._admin_log('admin_freeze', jsonb_build_object('p_kind', p_kind, 'p_target', p_target),
    coalesce((select username from public.profiles where id::text = p_target), (select name from public.venues where id = p_target),
      (select name from public.acts where id = p_target), p_target) || ' · frozen');
  insert into public.account_holds (kind, target, held_by) values (p_kind, p_target, auth.uid()) on conflict do nothing;
  return 'frozen';
end $$;

-- ===== Merge duplicate bars or acts =====
-- Moves every row that points at p_drop over to p_keep; where the kept profile already has the same row
-- (the same follower, the same stamp...), the spare copy is removed. Daily view counts are added together.
create or replace function public._merge_col(p_table text, p_col text, p_kindcol text, p_kind text, p_keep text, p_drop text) returns int
language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  for r in execute format('select ctid c from public.%I where %I = $1', p_table, p_col)
             || case when p_kindcol is null then '' else format(' and %I = %L', p_kindcol, p_kind) end using p_drop loop
    begin
      execute format('update public.%I set %I = $1 where ctid = $2', p_table, p_col) using p_keep, r.c;
      n := n + 1;
    exception when unique_violation then
      execute format('delete from public.%I where ctid = $1', p_table) using r.c;
    end;
  end loop;
  return n;
end $$;
revoke all on function public._merge_col(text, text, text, text, text, text) from public, anon, authenticated;

create or replace function public.admin_merge(p_kind text, p_keep text, p_drop text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare k record; d record; moved int := 0; t text[]; kname text; dname text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind not in ('venue', 'act') then raise exception 'bad_kind'; end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then raise exception 'same_profile'; end if;
  if p_kind = 'venue' then
    select * into k from public.venues where id = p_keep; if not found then raise exception 'no_such_profile'; end if;
    select * into d from public.venues where id = p_drop; if not found then raise exception 'no_such_profile'; end if;
  else
    select * into k from public.acts where id = p_keep; if not found then raise exception 'no_such_profile'; end if;
    select * into d from public.acts where id = p_drop; if not found then raise exception 'no_such_profile'; end if;
  end if;
  if k.claimed_by is not null and d.claimed_by is not null and k.claimed_by <> d.claimed_by then raise exception 'both_claimed'; end if;
  if k.test_only <> d.test_only then raise exception 'test_mismatch'; end if;
  kname := k.name; dname := d.name;
  perform public._admin_log('admin_merge', jsonb_build_object('p_kind', p_kind, 'p_keep', p_keep, 'p_drop', p_drop),
    dname || ' merged into ' || kname);

  -- Daily counts: add them together.
  insert into public.profile_views (kind, target_id, day, n) select kind, p_keep, day, n from public.profile_views where kind = p_kind and target_id = p_drop
    on conflict (kind, target_id, day) do update set n = public.profile_views.n + excluded.n;
  delete from public.profile_views where kind = p_kind and target_id = p_drop;
  insert into public.profile_stats (kind, target_id, day, metric, n) select kind, p_keep, day, metric, n from public.profile_stats where kind = p_kind and target_id = p_drop
    on conflict (kind, target_id, day, metric) do update set n = public.profile_stats.n + excluded.n;
  delete from public.profile_stats where kind = p_kind and target_id = p_drop;

  -- Tables that name the profile with a kind column.
  foreach t slice 1 in array array[
      ['follows','target_id','kind'], ['favourites','target_id','kind'], ['reviews','target_id','kind'], ['claims','target_id','kind'],
      ['claim_disputes','target_id','kind'], ['reports','target_id','kind'], ['account_holds','target','kind'], ['safety_flags','target','kind'],
      ['biz_points','target','kind'], ['biz_points_held','target','kind'], ['biz_achievements','target','kind'], ['biz_owned','target','kind'],
      ['biz_flair','target','kind'], ['lb_awards','target','kind']] loop
    moved := moved + public._merge_col(t[1], t[2], t[3], p_kind, p_keep, p_drop);
  end loop;

  if p_kind = 'venue' then
    foreach t slice 1 in array array[
        ['events','venue_id'], ['reviews','venue_id'], ['visits','venue_id'], ['stamps','venue_id'], ['visit_flags','venue_id'], ['missions','venue_id'],
        ['bom_votes','venue_id'], ['bom_winners','venue_id'], ['boy_winners','venue_id'], ['deals','venue_id'], ['biz_challenges','venue_id'],
        ['booking_requests','venue_id'], ['taxi_recs','venue_id'], ['notifications','venue_id'], ['schedule_finds','venue_id'], ['schedule_gone','venue_id'],
        ['act_queue','venue_id'], ['venue_submissions','venue_id'], ['sched_feeds','venue_id'], ['acts','home_venue'], ['act_submissions','home_venue']] loop
      moved := moved + public._merge_col(t[1], t[2], null, null, p_keep, p_drop);
    end loop;
    update public.collections set venues = (select array_agg(distinct x) from unnest(array_replace(venues, p_drop, p_keep)) x) where p_drop = any(venues);
    update public.venues set osm_ref = null where id = p_drop and k.osm_ref is null;
    update public.venues v set
      pic_url = coalesce(v.pic_url, d.pic_url), banner_url = coalesce(v.banner_url, d.banner_url), website = coalesce(nullif(v.website, ''), d.website),
      phone = coalesce(nullif(v.phone, ''), d.phone), bio = coalesce(nullif(v.bio, ''), d.bio), booking_url = coalesce(v.booking_url, d.booking_url),
      links = coalesce(v.links, d.links), osm_ref = coalesce(v.osm_ref, d.osm_ref), claimed_by = coalesce(v.claimed_by, d.claimed_by),
      tags = coalesce((select array_agg(distinct x) from unnest(coalesce(v.tags, '{}') || coalesce(d.tags, '{}')) x), '{}'),
      hours = case when v.hours is null or v.hours in ('{}'::jsonb, '[]'::jsonb, 'null'::jsonb) then d.hours else v.hours end,
      hours_lines = case when v.hours is null or v.hours in ('{}'::jsonb, '[]'::jsonb, 'null'::jsonb) then d.hours_lines else v.hours_lines end,
      hours_note = coalesce(v.hours_note, d.hours_note)
    where v.id = p_keep;
    delete from public.venues where id = p_drop;
  else
    foreach t slice 1 in array array[['act_queue','act_id'], ['act_queue','suggest_act'], ['act_submissions','act_id'], ['booking_requests','act_id'],
        ['notifications','act_id'], ['act_aliases','act_id']] loop
      moved := moved + public._merge_col(t[1], t[2], null, null, p_keep, p_drop);
    end loop;
    update public.events set act_ids = (select array_agg(distinct x) from unnest(array_replace(act_ids, p_drop, p_keep)) x) where p_drop = any(act_ids);
    update public.acts a set
      pic_url = coalesce(a.pic_url, d.pic_url), banner_url = coalesce(a.banner_url, d.banner_url), bio = coalesce(nullif(a.bio, ''), d.bio),
      descr = coalesce(nullif(a.descr, ''), d.descr), slot = coalesce(nullif(a.slot, ''), d.slot), home_venue = coalesce(a.home_venue, d.home_venue),
      links = coalesce(a.links, d.links), claimed_by = coalesce(a.claimed_by, d.claimed_by),
      tags = coalesce((select array_agg(distinct x) from unnest(coalesce(a.tags, '{}') || coalesce(d.tags, '{}')) x), '{}')
    where a.id = p_keep;
    delete from public.acts where id = p_drop;
    -- The spare name keeps pointing at the kept act, so the schedule check recognises it next time.
    insert into public.act_aliases (name_norm, act_id, decided_by) values (public._sched_norm(dname), p_keep, auth.uid())
      on conflict (name_norm) do update set act_id = excluded.act_id, decided_by = excluded.decided_by, decided_at = now();
  end if;
  return jsonb_build_object('kept', p_keep, 'name', kname, 'moved', moved);
end $$;

-- What would move, shown before the admin confirms.
create or replace function public.admin_merge_preview(p_kind text, p_keep text, p_drop text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'events', case when p_kind = 'venue' then (select count(*) from public.events where venue_id = p_drop) else (select count(*) from public.events where p_drop = any(act_ids)) end,
    'followers', (select count(*) from public.follows where kind = p_kind and target_id = p_drop),
    'reviews', (select count(*) from public.reviews where kind = p_kind and target_id = p_drop),
    'visits', case when p_kind = 'venue' then (select count(*) from public.visits where venue_id = p_drop) else 0 end,
    'points', (select coalesce(sum(amount), 0) from public.biz_points where kind = p_kind and target = p_drop),
    'keep_claimed', case when p_kind = 'venue' then (select claimed_by is not null from public.venues where id = p_keep) else (select claimed_by is not null from public.acts where id = p_keep) end,
    'drop_claimed', case when p_kind = 'venue' then (select claimed_by is not null from public.venues where id = p_drop) else (select claimed_by is not null from public.acts where id = p_drop) end);
end $$;

-- ===== Listing health =====
alter table public.venues add column if not exists hours_changed_at timestamptz not null default now();
create or replace function public._venue_hours_touch() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.hours is distinct from old.hours or new.hours_lines is distinct from old.hours_lines then new.hours_changed_at := now(); end if;
  return new;
end $$;
drop trigger if exists venue_hours_touch on public.venues;
create trigger venue_hours_touch before update on public.venues for each row execute function public._venue_hours_touch();

create table if not exists public.site_status (
  venue_id text primary key references public.venues(id) on delete cascade,
  url text not null, ok boolean not null, status int, error text, fails int not null default 0, checked_at timestamptz not null default now()
);
alter table public.site_status enable row level security;

create table if not exists public.admin_reminders (
  id bigint generated always as identity primary key,
  venue_id text references public.venues(id) on delete cascade,
  month smallint not null check (month between 1 and 12),
  note text not null check (length(note) between 3 and 300),
  done_year int, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
alter table public.admin_reminders enable row level security;
insert into public.admin_reminders (venue_id, month, note)
  select 'v1138', 5, 'Switch Ethers to its summer hours: daily 10:30am–1am.' where exists (select 1 from public.venues where id = 'v1138')
  and not exists (select 1 from public.admin_reminders where venue_id = 'v1138' and month = 5);

create or replace function public.admin_listing_health() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date; mo int := extract(month from now() at time zone 'Asia/Nicosia'); yr int := extract(year from now() at time zone 'Asia/Nicosia');
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'reminders_due', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'venue', r.venue_id, 'name', v.name, 'month', r.month, 'note', r.note) order by r.month)
       from public.admin_reminders r left join public.venues v on v.id = r.venue_id
       where (r.month = mo or r.month = mo % 12 + 1) and coalesce(r.done_year, 0) < yr), '[]'::jsonb),
    'reminders', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'venue', r.venue_id, 'name', v.name, 'month', r.month, 'note', r.note, 'done', r.done_year) order by r.month, r.id)
       from public.admin_reminders r left join public.venues v on v.id = r.venue_id), '[]'::jsonb),
    'sites_down', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'url', s.url, 'status', s.status, 'error', s.error, 'fails', s.fails, 'at', s.checked_at) order by v.name)
       from public.site_status s join public.venues v on v.id = s.venue_id where not s.ok and not v.test_only), '[]'::jsonb),
    'sites_checked', (select max(checked_at) from public.site_status),
    'quiet', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'name', v.name, 'district', v.district,
         'last', (select max(event_date) from public.events e where e.venue_id = v.id and e.cancelled_at is null)) order by v.district, v.name)
       from public.venues v where not v.test_only and v.lat is not null
         and not exists (select 1 from public.events e where e.venue_id = v.id and e.cancelled_at is null and e.event_date >= today - 60)), '[]'::jsonb),
    'no_pic', coalesce((select jsonb_agg(x order by x->>'kind' desc, x->>'name') from (
         select jsonb_build_object('kind', 'venue', 'id', id, 'name', name) x from public.venues where not test_only and lat is not null and coalesce(pic_url, '') = ''
         union all select jsonb_build_object('kind', 'act', 'id', id, 'name', name) from public.acts where not test_only and coalesce(pic_url, '') = '') s), '[]'::jsonb),
    'stale_hours', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'since', hours_changed_at) order by hours_changed_at)
       from public.venues where not test_only and lat is not null and hours_changed_at < now() - interval '1 year'), '[]'::jsonb),
    'acts_idle', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'last', (select max(event_date) from public.events e where a.id = any(e.act_ids))) order by a.name)
       from public.acts a where not a.test_only
         and not exists (select 1 from public.events e where a.id = any(e.act_ids) and e.cancelled_at is null and e.event_date >= today - 90)), '[]'::jsonb));
end $$;

create or replace function public.admin_reminder(p_action text, p_id bigint default null, p_venue text default null, p_month int default null, p_note text default null) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  perform public._admin_log('admin_reminder', jsonb_build_object('p_action', p_action, 'p_id', p_id, 'p_venue', p_venue, 'p_month', p_month, 'p_note', p_note),
    'Reminder · ' || p_action || coalesce(' · ' || left(coalesce(p_note, (select note from public.admin_reminders where id = p_id)), 80), ''));
  if p_action = 'add' then
    if p_month is null or p_month not between 1 and 12 then raise exception 'bad_month'; end if;
    if length(trim(coalesce(p_note, ''))) < 3 then raise exception 'bad_note'; end if;
    insert into public.admin_reminders (venue_id, month, note, created_by) values (nullif(p_venue, ''), p_month, trim(p_note), auth.uid());
  elsif p_action = 'done' then update public.admin_reminders set done_year = extract(year from now() at time zone 'Asia/Nicosia') where id = p_id;
  elsif p_action = 'delete' then delete from public.admin_reminders where id = p_id;
  else raise exception 'bad_action'; end if;
  return 'ok';
end $$;

-- Website checks: the schedule-check function reads the list and saves what it found (weekly, its own timer).
create or replace function public._site_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('venue', id, 'url', website)), '[]'::jsonb) from public.venues
  where not test_only and coalesce(website, '') ~* '^https?://';
$$;
create or replace function public._site_save(p_rows jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare r jsonb;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    insert into public.site_status (venue_id, url, ok, status, error, fails, checked_at)
      values (r->>'venue', r->>'url', (r->>'ok')::boolean, (r->>'status')::int, r->>'error', case when (r->>'ok')::boolean then 0 else 1 end, now())
      on conflict (venue_id) do update set url = excluded.url, ok = excluded.ok, status = excluded.status, error = excluded.error, checked_at = now(),
        fails = case when excluded.ok then 0 else public.site_status.fails + 1 end;
  end loop;
end $$;
revoke all on function public._site_list() from public, anon, authenticated;
revoke all on function public._site_save(jsonb) from public, anon, authenticated;

create or replace function public._kick_site_check() returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/schedule-check',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{"mode":"sites"}'::jsonb, timeout_milliseconds := 60000);
end $$;
revoke all on function public._kick_site_check() from public, anon, authenticated;
select cron.schedule('site-check', '23 3 * * 3', $c$select public._kick_site_check()$c$);

create or replace function public.admin_run_site_check() returns text language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  perform public._admin_log('admin_run_site_check', '{}'::jsonb, 'Checked every bar website');
  perform public._kick_site_check();
  return 'started';
end $$;

-- ===== Calendar feeds for the schedule check =====
create table if not exists public.sched_feeds (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id) on delete cascade,
  url text not null check (url ~* '^https://'),
  kind text not null check (kind in ('ics', 'tribe')),
  enabled boolean not null default false,
  test_status text not null default 'testing' check (test_status in ('testing', 'ok', 'error')),
  test_error text, preview jsonb, test_at timestamptz,
  last_run_at timestamptz, last_new int, last_error text,
  added_by uuid references auth.users(id), created_at timestamptz not null default now(),
  unique (venue_id, url)
);
alter table public.sched_feeds enable row level security;

create or replace function public._kick_feed_test(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/schedule-check',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := jsonb_build_object('mode', 'test', 'feed', p_id), timeout_milliseconds := 60000);
end $$;
revoke all on function public._kick_feed_test(uuid) from public, anon, authenticated;

create or replace function public.admin_feed_add(p_venue text, p_url text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare u text := trim(coalesce(p_url, '')); k text; fid uuid; m text[];
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if not exists (select 1 from public.venues where id = p_venue) then raise exception 'no_such_profile'; end if;
  u := regexp_replace(u, '^webcal://', 'https://', 'i');
  -- A Google Calendar page link becomes its public calendar file.
  m := regexp_match(u, 'calendar\.google\.com/calendar/(?:u/\d+/)?embed\?(?:.*&)?src=([^&]+)', 'i');
  if m is not null then u := 'https://calendar.google.com/calendar/ical/' || m[1] || '/public/basic.ics'; end if;
  if u !~* '^https://[^ ]+\.[^ ]+' then raise exception 'bad_url'; end if;
  if u ~* '/wp-json/tribe/events/' then k := 'tribe';
  elsif u ~* '/events/?$' and u !~* '\.ics' then k := 'tribe'; u := regexp_replace(u, '/events/?$', '', 'i') || '/wp-json/tribe/events/v1/events?per_page=50';
  else k := 'ics'; end if;
  perform public._admin_log('admin_feed_add', jsonb_build_object('p_venue', p_venue, 'p_url', u),
    'Calendar feed for ' || (select name from public.venues where id = p_venue) || ' · ' || left(u, 90));
  insert into public.sched_feeds (venue_id, url, kind, added_by) values (p_venue, u, k, auth.uid())
    on conflict (venue_id, url) do update set test_status = 'testing', test_error = null, preview = null
    returning id into fid;
  perform public._kick_feed_test(fid);
  return fid;
end $$;

create or replace function public.admin_feed(p_id uuid, p_action text) returns text
language plpgsql security definer set search_path = '' as $$
declare f record;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select sf.*, v.name vname into f from public.sched_feeds sf join public.venues v on v.id = sf.venue_id where sf.id = p_id;
  if not found then raise exception 'no_such_feed'; end if;
  perform public._admin_log('admin_feed', jsonb_build_object('p_id', p_id, 'p_action', p_action), 'Calendar feed for ' || f.vname || ' · ' || p_action);
  if p_action = 'on' then
    if f.test_status <> 'ok' then raise exception 'not_tested'; end if;
    update public.sched_feeds set enabled = true where id = p_id;
  elsif p_action = 'off' then update public.sched_feeds set enabled = false where id = p_id;
  elsif p_action = 'test' then update public.sched_feeds set test_status = 'testing', test_error = null where id = p_id; perform public._kick_feed_test(p_id);
  elsif p_action = 'delete' then delete from public.sched_feeds where id = p_id;
  else raise exception 'bad_action'; end if;
  return 'ok';
end $$;

create or replace function public.admin_feeds() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'venue', f.venue_id, 'name', v.name, 'url', f.url, 'kind', f.kind, 'enabled', f.enabled,
      'test', f.test_status, 'test_error', f.test_error, 'preview', f.preview, 'test_at', f.test_at, 'last_run', f.last_run_at, 'last_new', f.last_new, 'last_error', f.last_error)
      order by v.name) from public.sched_feeds f join public.venues v on v.id = f.venue_id), '[]'::jsonb);
end $$;

-- For the schedule-check function only.
create or replace function public._feed_get(p_id uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'venue', venue_id, 'url', url, 'kind', kind) from public.sched_feeds where id = p_id;
$$;
create or replace function public._feed_list() returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'venue', f.venue_id, 'name', v.name, 'url', f.url, 'kind', f.kind)), '[]'::jsonb)
  from public.sched_feeds f join public.venues v on v.id = f.venue_id where f.enabled;
$$;
create or replace function public._feed_tested(p_id uuid, p_ok boolean, p_error text, p_preview jsonb) returns void language sql security definer set search_path = '' as $$
  update public.sched_feeds set test_status = case when p_ok then 'ok' else 'error' end, test_error = p_error, preview = p_preview, test_at = now() where id = p_id;
$$;
create or replace function public._feed_ran(p_id uuid, p_new int, p_error text) returns void language sql security definer set search_path = '' as $$
  update public.sched_feeds set last_run_at = now(), last_new = p_new, last_error = p_error where id = p_id;
$$;
revoke all on function public._feed_get(uuid) from public, anon, authenticated;
revoke all on function public._feed_list() from public, anon, authenticated;
revoke all on function public._feed_tested(uuid, boolean, text, jsonb) from public, anon, authenticated;
revoke all on function public._feed_ran(uuid, int, text) from public, anon, authenticated;

-- ===== Announcement banner =====
create table if not exists public.announcements (
  id bigint generated always as identity primary key,
  body text not null check (length(body) between 3 and 200),
  link text check (link is null or link ~* '^(https://|\./)'),
  starts_at timestamptz not null default now(), ends_at timestamptz not null,
  ended_at timestamptz, created_by uuid references auth.users(id), created_at timestamptz not null default now()
);
alter table public.announcements enable row level security;

create or replace function public.current_announcement() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'body', body, 'link', link, 'ends', ends_at) from public.announcements
  where ended_at is null and now() >= starts_at and now() < ends_at order by created_at desc limit 1;
$$;
grant execute on function public.current_announcement() to anon, authenticated;

create or replace function public.admin_announce(p_body text, p_link text, p_hours int) returns bigint
language plpgsql security definer set search_path = '' as $$
declare b text := trim(coalesce(p_body, '')); l text := nullif(trim(coalesce(p_link, '')), ''); nid bigint;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if length(b) < 3 or length(b) > 200 then raise exception 'bad_message'; end if;
  if l is not null and l !~* '^(https://|\./)' then raise exception 'bad_link'; end if;
  if p_hours is null or p_hours < 1 or p_hours > 24 * 60 then raise exception 'bad_time'; end if;
  perform public._admin_log('admin_announce', jsonb_build_object('p_body', b, 'p_link', l, 'p_hours', p_hours), 'Banner: ' || left(b, 90));
  update public.announcements set ended_at = now() where ended_at is null and ends_at > now();
  insert into public.announcements (body, link, ends_at, created_by) values (b, l, now() + make_interval(hours => p_hours), auth.uid()) returning id into nid;
  return nid;
end $$;

create or replace function public.admin_announce_end(p_id bigint) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  perform public._admin_log('admin_announce_end', jsonb_build_object('p_id', p_id), 'Banner taken down: ' || left(coalesce((select body from public.announcements where id = p_id), ''), 80));
  update public.announcements set ended_at = now() where id = p_id and ended_at is null;
  return 'ok';
end $$;

create or replace function public.admin_announcements() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'body', a.body, 'link', a.link, 'starts', a.starts_at, 'ends', a.ends_at, 'ended', a.ended_at,
      'live', a.ended_at is null and now() < a.ends_at, 'by', p.username) order by a.created_at desc)
    from (select * from public.announcements order by created_at desc limit 20) a left join public.profiles p on p.id = a.created_by), '[]'::jsonb);
end $$;

-- Admin functions are for signed-in admins only (each also checks is_admin itself).
do $g$
declare f text;
begin
  foreach f in array array['admin_member_search(text)', 'admin_member(uuid)', 'admin_adjust_points(uuid,integer,text)', 'admin_freeze(text,text)',
      'admin_merge(text,text,text)', 'admin_merge_preview(text,text,text)', 'admin_listing_health()', 'admin_reminder(text,bigint,text,integer,text)',
      'admin_run_site_check()', 'admin_feed_add(text,text)', 'admin_feed(uuid,text)', 'admin_feeds()', 'admin_announce(text,text,integer)',
      'admin_announce_end(bigint)', 'admin_announcements()'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $g$;
