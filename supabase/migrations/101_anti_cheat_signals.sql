-- 101: Silent anti-cheat signals on check-in, confirm and automatic location checks.
-- Members never see anything different: nothing is refused because of these, they only raise flags
-- for admins (Admin -> Check-ins), where "Not genuine: undo it" or a ban can follow.
-- We don't store anyone's location: only the distance to the bar (to the metre), the reported accuracy,
-- a one-way fingerprint of the reading (to spot the exact same coordinates repeated) and a random
-- per-install device code. Signals are deleted after 30 days.
create table if not exists public.visit_signals (
  id bigserial primary key, visit_id uuid not null, user_id uuid not null, step text not null check (step in ('start','confirm','ping')),
  at timestamptz not null default now(), dist_m int, acc int, fix text, mock boolean, device text);
create index if not exists visit_signals_visit on public.visit_signals (visit_id);
create index if not exists visit_signals_device on public.visit_signals (device, at) where device is not null;
alter table public.visit_signals enable row level security;
revoke all on public.visit_signals from anon, authenticated;

alter table public.visit_flags drop constraint if exists visit_flags_reason_check;
alter table public.visit_flags add constraint visit_flags_reason_check check (reason in
  ('impossible_travel','night_limit','mock_location','frozen_gps','pin_perfect','odd_accuracy','shared_device'));

-- one flag per reason per check-in; admins hear about the first flag on an account in 6 hours
create or replace function public._flag_visit(p_visit uuid, p_reason text, p_detail text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.visits; a uuid; nm text;
begin
  select * into v from public.visits where id = p_visit;
  if not found or exists (select 1 from public.visit_flags where visit_id = p_visit and reason = p_reason) then return; end if;
  insert into public.visit_flags (user_id, venue_id, reason, detail, visit_id, started_at) values (v.user_id, v.venue_id, p_reason, p_detail, p_visit, v.started_at);
  if (select count(*) from public.visit_flags where user_id = v.user_id and created_at > now() - interval '6 hours') = 1 then
    nm := coalesce((select username from public.profiles where id = v.user_id), 'An account with no display name');
    for a in select user_id from public.admins loop
      insert into public.notifications (user_id, kind, body) values (a, 'safety_flag',
        '🛡️ Anti-cheat: ' || nm || ' at ' || coalesce((select name from public.venues where id = v.venue_id), 'a bar') || '. ' || p_detail || '. See Admin → Check-ins.');
    end loop;
  end if;
end $$;
revoke all on function public._flag_visit(uuid, text, text) from public, anon, authenticated;

create or replace function public._visit_signal(p_visit uuid, p_step text, p_lat double precision, p_lng double precision, p_acc double precision, p_mock boolean, p_device text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.visits; ve public.venues; d int; fx text; dev text := nullif(left(regexp_replace(coalesce(p_device, ''), '[^A-Za-z0-9-]', '', 'g'), 64), ''); other text;
begin
  select * into v from public.visits where id = p_visit; if not found then return; end if;
  select * into ve from public.venues where id = v.venue_id;
  if ve.lat is not null and p_lat is not null then
    d := round(2*6371000*asin(sqrt(power(sin(radians(ve.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(ve.lat))*power(sin(radians(ve.lng - p_lng)/2),2))));
  end if;
  fx := case when p_lat is not null then md5('cn-fix:' || p_lat::text || ',' || p_lng::text) end;
  -- 1. the phone itself says the location is fake (Android app: a mock-location app is in use)
  if p_mock then perform public._flag_visit(p_visit, 'mock_location', 'The phone reported that the location came from a fake-location app'); end if;
  -- 2. exactly the same coordinates as an earlier reading on this check-in (real GPS always wobbles)
  if p_step <> 'start' and fx is not null and exists (select 1 from public.visit_signals s where s.visit_id = p_visit and s.fix = fx and s.at < now() - interval '5 minutes') then
    perform public._flag_visit(p_visit, 'frozen_gps', 'Exactly the same coordinates as a reading ' || (select round(extract(epoch from now() - min(s.at)) / 60) from public.visit_signals s where s.visit_id = p_visit and s.fix = fx) || ' minutes earlier, which real GPS almost never gives');
  end if;
  -- 3. every reading lands on the bar's map pin (someone copying the pin's coordinates)
  if p_step = 'confirm' and d is not null and d <= 3 and exists (select 1 from public.visit_signals s where s.visit_id = p_visit and s.step = 'start' and s.dist_m <= 3) then
    perform public._flag_visit(p_visit, 'pin_perfect', 'Both location readings were within 3 m of the bar''s map pin');
  end if;
  -- 4. accuracy of 0 m, which real phones don't report
  if p_acc is not null and p_acc < 1 and exists (select 1 from public.visit_signals s where s.visit_id = p_visit and s.acc = 0) then
    perform public._flag_visit(p_visit, 'odd_accuracy', 'The phone reported a perfect 0 m accuracy more than once');
  end if;
  -- 5. the same phone used by another account in the last 30 days
  if dev is not null and p_step = 'start' then
    select string_agg(distinct coalesce(p.username, 'an account with no display name'), ', ') into other
      from public.visit_signals s left join public.profiles p on p.id = s.user_id
      where s.device = dev and s.user_id <> v.user_id and s.at > now() - interval '30 days';
    if other is not null then perform public._flag_visit(p_visit, 'shared_device', 'This phone was also used to check in by ' || other || ' in the last 30 days'); end if;
  end if;
  insert into public.visit_signals (visit_id, user_id, step, dist_m, acc, fix, mock, device)
    values (p_visit, v.user_id, p_step, d, case when p_acc is not null then round(p_acc) end, fx, p_mock, dev);
end $$;
revoke all on function public._visit_signal(uuid, text, double precision, double precision, double precision, boolean, text) from public, anon, authenticated;

-- start_visit, confirm_visit and visit_ping take two optional extras (p_mock, p_device) and record a signal.
do $mig$
declare f text; g text;
begin
  f := pg_get_functiondef('public.start_visit(text,double precision,double precision,double precision)'::regprocedure);
  f := replace(f, 'p_acc double precision)', 'p_acc double precision, p_mock boolean DEFAULT NULL, p_device text DEFAULT NULL)');
  f := replace(f, $a$  return query select vid, st, null::text;$a$, $a$  perform public._visit_signal(vid, 'start', p_lat, p_lng, p_acc, p_mock, p_device);
  return query select vid, st, null::text;$a$);
  if position('_visit_signal' in f) = 0 or position('p_device text' in f) = 0 then raise exception 'start_visit edit did not apply'; end if;
  drop function public.start_visit(text,double precision,double precision,double precision);
  execute f;

  f := pg_get_functiondef('public.confirm_visit(uuid,double precision,double precision,double precision)'::regprocedure);
  f := replace(f, 'p_acc double precision)', 'p_acc double precision, p_mock boolean DEFAULT NULL, p_device text DEFAULT NULL)');
  f := replace(f, $a$  return now() + interval '7 days';$a$, $a$  perform public._visit_signal(p_visit, 'confirm', p_lat, p_lng, p_acc, p_mock, p_device);
  return now() + interval '7 days';$a$);
  if position('_visit_signal' in f) = 0 or position('p_device text' in f) = 0 then raise exception 'confirm_visit edit did not apply'; end if;
  drop function public.confirm_visit(uuid,double precision,double precision,double precision);
  execute f;

  f := pg_get_functiondef('public.visit_ping(uuid,double precision,double precision,double precision)'::regprocedure);
  f := replace(f, 'p_acc double precision)', 'p_acc double precision, p_mock boolean DEFAULT NULL, p_device text DEFAULT NULL)');
  g := $a$  near := public._near_venue(v.venue_id, p_lat, p_lng, p_acc);$a$;
  f := replace(f, g, $a$  perform public._visit_signal(p_visit, 'ping', p_lat, p_lng, p_acc, p_mock, p_device);
$a$ || g);
  if position('_visit_signal' in f) = 0 or position('p_device text' in f) = 0 then raise exception 'visit_ping edit did not apply'; end if;
  drop function public.visit_ping(uuid,double precision,double precision,double precision);
  execute f;
end $mig$;
revoke all on function public.start_visit(text,double precision,double precision,double precision,boolean,text) from public, anon;
revoke all on function public.confirm_visit(uuid,double precision,double precision,double precision,boolean,text) from public, anon;
revoke all on function public.visit_ping(uuid,double precision,double precision,double precision,boolean,text) from public, anon;
grant execute on function public.start_visit(text,double precision,double precision,double precision,boolean,text) to authenticated;
grant execute on function public.confirm_visit(uuid,double precision,double precision,double precision,boolean,text) to authenticated;
grant execute on function public.visit_ping(uuid,double precision,double precision,double precision,boolean,text) to authenticated;

-- daily safety check: an account with 3 or more anti-cheat flags in a week is raised on the Safety page too
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._safety_scan()'::regprocedure);
  f := replace(f, $a$  update public.safety_flags f set resolved_at = now(), resolution = 'already_held'$a$,
   $a$  for r in select user_id::text t, count(*)::int c from public.visit_flags
           where created_at > now() - interval '7 days' and resolved_at is null group by user_id having count(*) >= 3 loop
    insert into public.safety_flags (kind, target, reason, detail) values ('member', r.t, 'cheat_signals', r.c || ' check-ins flagged by the anti-cheat checks in the last 7 days')
      on conflict (kind, target) where resolved_at is null do nothing;
    get diagnostics n = row_count; made := made + n;
  end loop;
  update public.safety_flags f set resolved_at = now(), resolution = 'already_held'$a$);
  f := replace(f, $a$' gaining points unusually fast. Dismiss or freeze in Admin → Safety.'$a$, $a$' to look at (points gained unusually fast or repeated anti-cheat flags). Dismiss, freeze or ban in Admin → Safety.'$a$);
  if position('cheat_signals' in f) = 0 then raise exception '_safety_scan edit did not apply'; end if;
  execute f;
end $mig$;

-- signals are kept 30 days
select cron.schedule('tidy-visit-signals', '43 4 * * *', $c$delete from public.visit_signals where at < now() - interval '30 days'$c$);
