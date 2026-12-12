-- 143: longer automatic stays earn more; the group bonus is per stop (reviews written later
-- in the 7-day window still get it); plan stats for bars and acts.

-- A. Stay time: automatic verified stays earn +1 for every full 30 minutes after the first 30, up to +8.
alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check check (reason = any (array[
  'visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection',
  'challenge','adjust','starter','gift','grant','plan_bonus','stay']));
alter table public.points_held drop constraint if exists points_ledger_reason_check;
alter table public.points_held add constraint points_ledger_reason_check check (reason = any (array[
  'visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection',
  'challenge','adjust','starter','gift','grant','plan_bonus','stay']));

create or replace function public._stay_pts(v public.visits) returns int
language sql immutable set search_path = '' as $$
  select case when not coalesce(v.auto, false) or v.confirmed_at is null then 0
    else least(8, greatest(0, floor((extract(epoch from (coalesce(v.left_at, v.last_seen_at, v.confirmed_at) - v.started_at)) / 60 - 30) / 30)::int)) end
$$;

create or replace function public._points_stay() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p int := public._stay_pts(new);
begin
  if p < 1 then return null; end if;
  if public._member_held(new.user_id) then
    insert into public.points_held (user_id, amount, reason, ref) values (new.user_id, p, 'stay', new.id::text)
      on conflict (user_id, reason, ref) do update set amount = greatest(public.points_held.amount, excluded.amount);
  else
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, p, 'stay', new.id::text)
      on conflict (user_id, reason, ref) do update set amount = greatest(public.points_ledger.amount, excluded.amount);
  end if;
  return null;
end $$;
drop trigger if exists visits_stay_points on public.visits;
create trigger visits_stay_points after insert or update of last_seen_at, left_at, confirmed_at on public.visits
  for each row when (new.auto and new.confirmed_at is not null) execute function public._points_stay();
revoke all on function public._points_stay() from public, anon, authenticated;

-- B. Group bonus per stop.
create table if not exists public.plan_stop_bonuses (
  plan_id uuid not null references public.night_plans(id) on delete cascade,
  venue_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  night date not null,
  attendees int not null,
  pct int not null,
  base int not null default 0,
  bonus int not null default 0,
  counted text[] not null default '{}',
  late int not null default 0,
  created_at timestamptz not null default now(),
  primary key (plan_id, venue_id, user_id));
create index if not exists plan_stop_bonuses_user on public.plan_stop_bonuses (user_id, venue_id, night);
alter table public.plan_stop_bonuses enable row level security;
drop policy if exists "read own stop bonuses" on public.plan_stop_bonuses;
create policy "read own stop bonuses" on public.plan_stop_bonuses for select to authenticated using (user_id = (select auth.uid()));

-- ledger entries that count as "their points at this stop that night"
create or replace function public._stop_points(p_uid uuid, p_venue text, p_night date)
returns table (reason text, ref text, amount int)
language sql stable security definer set search_path = '' as $$
  select l.reason, l.ref, l.amount from public.points_ledger l
  where l.user_id = p_uid and l.amount > 0 and (
    (l.reason = 'visit' and l.ref = p_venue || ':' || p_night)
    or (l.reason = 'stay' and exists (select 1 from public.visits v where v.id::text = l.ref and v.user_id = p_uid and v.venue_id = p_venue
          and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = p_night))
    or (l.reason = 'review' and exists (select 1 from public.reviews r join public.review_authors ra on ra.review_id = r.id
          where r.id::text = l.ref and ra.user_id = p_uid and r.venue_id = p_venue and r.visit_date = p_night))
    or (l.reason = 'first_review' and (l.ref like 'show:%:' || p_venue || ':' || p_night or exists (
          select 1 from public.reviews r join public.review_authors ra on ra.review_id = r.id
          where ra.user_id = p_uid and r.venue_id = p_venue and r.visit_date = p_night and l.ref = r.kind || ':' || r.target_id))))
$$;
revoke all on function public._stop_points(uuid, text, date) from public, anon, authenticated;

create or replace function public._award_plan_bonuses() returns integer
language plpgsql security definer set search_path = '' as $$
declare p record; who uuid[]; att uuid[]; u uuid; n int; pct int; base int; bonus int; refs text[]; s text; vname text;
  sent int := 0; night date := ((now() at time zone 'Asia/Nicosia') - interval '6 hours')::date;
begin
  for p in select * from public.night_plans where bonus_done_at is null and plan_date < night and plan_date >= night - 7 loop
    who := array[p.user_id] || coalesce((select array_agg(m.user_id) from public.plan_members m where m.plan_id = p.id), '{}');
    for s in select distinct x->>'bar' from jsonb_array_elements(coalesce(p.stops, '[]'::jsonb)) x where x->>'bar' is not null loop
      select coalesce(array_agg(distinct v.user_id), '{}') into att from public.visits v
        where v.user_id = any(who) and v.venue_id = s and v.confirmed_at is not null
          and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = p.plan_date
          and not public._member_held(v.user_id);
      n := coalesce(array_length(att, 1), 0); pct := public._plan_bonus_pct(n);
      if pct = 0 then continue; end if;
      select name into vname from public.venues where id = s;
      foreach u in array att loop
        select coalesce(sum(sp.amount), 0), coalesce(array_agg(sp.reason || ':' || sp.ref), '{}') into base, refs
          from public._stop_points(u, s, p.plan_date) sp;
        bonus := ceil(base * pct / 100.0)::int;
        insert into public.plan_stop_bonuses (plan_id, venue_id, user_id, night, attendees, pct, base, bonus, counted)
          values (p.id, s, u, p.plan_date, n, pct, base, bonus, refs) on conflict do nothing;
        if not found or bonus < 1 then continue; end if;
        insert into public.points_ledger (user_id, amount, reason, ref) values (u, bonus, 'plan_bonus', 'plan:' || p.plan_date || ':' || s) on conflict do nothing;
        insert into public.notifications (user_id, kind, body, plan_id)
          values (u, 'plan_bonus', '🤝 Group bonus! ' || n || ' of you made it to ' || coalesce(vname, 'a stop') || ' on “' || p.name || '”, so you get +' || pct || '%: '
            || bonus || ' extra points on top of your ' || base || '. Review it within 7 days of the night and your review gets the bonus too.', p.id);
        perform public._award(u);
        sent := sent + 1;
      end loop;
    end loop;
    update public.night_plans set bonus_done_at = now() where id = p.id;
  end loop;
  return sent;
end $$;
revoke all on function public._award_plan_bonuses() from public, anon, authenticated;

-- C. A review (or its points changing) after the bonus was worked out still gets the stop's bonus, up to 7 days after the night.
create or replace function public._plan_bonus_late() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r record; g public.plan_stop_bonuses; k text := new.reason || ':' || new.ref; extra int; vname text;
begin
  if new.reason not in ('review','first_review') or new.amount <= 0 then return null; end if;
  for g in select b.* from public.plan_stop_bonuses b where b.user_id = new.user_id and b.night >= public.cy_today() - 7
             and exists (select 1 from public._stop_points(new.user_id, b.venue_id, b.night) sp where sp.reason = new.reason and sp.ref = new.ref) loop
    if k = any(g.counted) then continue; end if;
    extra := ceil(new.amount * g.pct / 100.0)::int;
    if extra < 1 then continue; end if;
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, extra, 'plan_bonus', 'planrev:' || k)
      on conflict (user_id, reason, ref) do update set amount = greatest(public.points_ledger.amount, excluded.amount);
    if tg_op = 'INSERT' then
      update public.plan_stop_bonuses set late = late + extra where plan_id = g.plan_id and venue_id = g.venue_id and user_id = g.user_id;
      select name into vname from public.venues where id = g.venue_id;
      insert into public.notifications (user_id, kind, body, plan_id) values (new.user_id, 'plan_bonus',
        '🤝 Your review from ' || coalesce(vname, 'that night') || ' got the group bonus: +' || g.pct || '%, ' || extra || ' extra points.', g.plan_id);
    end if;
    exit;
  end loop;
  return null;
end $$;
drop trigger if exists points_plan_bonus_late on public.points_ledger;
create trigger points_plan_bonus_late after insert or update of amount on public.points_ledger
  for each row when (new.reason in ('review','first_review')) execute function public._plan_bonus_late();
revoke all on function public._plan_bonus_late() from public, anon, authenticated;

-- "does my review of this stop get a group bonus?" for the review screen
create or replace function public.my_group_bonus(p_venue text, p_date date) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('pct', b.pct, 'attendees', b.attendees, 'plan', p.name, 'until', b.night + 7)
  from public.plan_stop_bonuses b join public.night_plans p on p.id = b.plan_id
  where b.user_id = auth.uid() and b.venue_id = p_venue and b.night = p_date and b.night >= public.cy_today() - 7
  order by b.pct desc limit 1
$$;
revoke all on function public.my_group_bonus(text, date) from public, anon;
grant execute on function public.my_group_bonus(text, date) to authenticated;

-- a check-in found not to be genuine also loses its stay-time and group-bonus points
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._undo_visit(uuid)'::regprocedure);
  f := replace(f, $a$  delete from public.visits where id = f.visit_id;$a$,
$a$  with del as (delete from public.points_ledger where user_id = u and reason = 'stay' and ref = f.visit_id::text returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  with del as (delete from public.points_ledger where user_id = u and reason = 'plan_bonus' and ref = 'plan:' || n || ':' || v returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  delete from public.plan_stop_bonuses where user_id = u and venue_id = v and night = n;
  delete from public.visits where id = f.visit_id;$a$);
  if position('reason = ''stay''' in f) = 0 then raise exception '_undo_visit edit did not apply'; end if;
  execute f;
end $mig$;

-- D. Plan stats for bars and acts: how often they're in plans, who turns up, who stays longer than planned
-- and which plans end there instead of moving on.
create or replace function public.biz_plan_stats(p_kind text, p_id text, p_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := public.cy_today(); d0 date; res jsonb;
begin
  if p_kind = 'venue' then
    if not public.can_manage_venue(p_id) then raise exception 'not_allowed'; end if;
  elsif p_kind = 'act' then
    if not public.can_manage_act(p_id) then raise exception 'not_allowed'; end if;
  else raise exception 'bad_request'; end if;
  d0 := t - greatest(7, least(coalesce(p_days, 30), 365));
  with st as (
    select p.id plan_id, p.user_id owner, p.plan_date, x.ord::int ord, x.val->>'bar' bar, x.val->>'ev' ev,
           jsonb_array_length(p.stops) nstops, p.stops
    from public.night_plans p, jsonb_array_elements(coalesce(p.stops, '[]'::jsonb)) with ordinality x(val, ord)
    where p.plan_date >= d0),
  here as (
    select distinct on (st.plan_id) st.* from st
    where (p_kind = 'venue' and st.bar = p_id)
       or (p_kind = 'act' and exists (select 1 from public.events e where e.id::text = st.ev and p_id = any(e.act_ids)))
    order by st.plan_id, st.ord),
  ppl as (
    select h.plan_id, h.owner u from here h
    union select h.plan_id, m.user_id from here h join public.plan_members m on m.plan_id = h.plan_id),
  went as (
    select h.plan_id, v.user_id, v.auto, coalesce(v.left_at, v.last_seen_at) ended
    from here h join ppl on ppl.plan_id = h.plan_id
    join public.visits v on v.user_id = ppl.u and v.venue_id = h.bar and v.confirmed_at is not null
      and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = h.plan_date
    where h.plan_date < t),
  nxt as (
    select h.plan_id, h.plan_date, n.val->>'bar' next_bar,
      case when n.val->>'time' ~ '^\d{1,2}:\d{2}$' then
        ((h.plan_date + (case when (n.val->>'time')::time < '06:00' then 1 else 0 end) + (n.val->>'time')::time) at time zone 'Asia/Nicosia') end leave_at,
      array(select y->>'bar' from jsonb_array_elements(h.stops) with ordinality z(y, o) where o > h.ord) later_bars
    from here h cross join lateral (select y val from jsonb_array_elements(h.stops) with ordinality z(y, o) where o = h.ord + 1) n),
  late as (
    select w.plan_id, w.user_id, extract(epoch from (w.ended - x.leave_at)) / 60 extra
    from went w join nxt x on x.plan_id = w.plan_id
    where w.auto and w.ended is not null and x.leave_at is not null and w.ended > x.leave_at + interval '15 minutes'),
  stuck as (
    select x.plan_id from nxt x
    where x.plan_date < t and exists (select 1 from went w where w.plan_id = x.plan_id)
      and not exists (select 1 from went w join public.visits v on v.user_id = w.user_id and v.venue_id = any(x.later_bars)
                        and v.confirmed_at is not null
                        and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = x.plan_date
                      where w.plan_id = x.plan_id))
  select jsonb_build_object(
    'upcoming_plans', (select count(*) from here where plan_date >= t),
    'upcoming_people', (select count(*) from ppl join here h using (plan_id) where h.plan_date >= t),
    'past_plans', (select count(*) from here where plan_date < t),
    'past_people', (select count(*) from ppl join here h using (plan_id) where h.plan_date < t),
    'turned_up', (select count(*) from (select distinct plan_id, user_id from went) q),
    'first', (select count(*) from here where ord = 1 and nstops > 1),
    'middle', (select count(*) from here where ord > 1 and ord < nstops),
    'last', (select count(*) from here where ord = nstops and nstops > 1),
    'only', (select count(*) from here where nstops = 1),
    'moving_on', (select count(*) from nxt where plan_date < t and exists (select 1 from went w where w.plan_id = nxt.plan_id)),
    'auto_moving_on', (select count(*) from (select distinct w.plan_id, w.user_id from went w join nxt x using (plan_id) where w.auto and x.leave_at is not null) q),
    'stayed_longer', (select count(*) from (select distinct plan_id, user_id from late) q),
    'stayed_longer_mins', (select round(avg(extra)) from late),
    'ended_here', (select count(*) from stuck),
    'next_bars', (select coalesce(jsonb_agg(jsonb_build_object('name', coalesce(v.name, q.next_bar), 'plans', q.n) order by q.n desc), '[]'::jsonb)
                  from (select next_bar, count(*) n from nxt where next_bar is not null group by next_bar order by count(*) desc limit 3) q
                  left join public.venues v on v.id = q.next_bar),
    'days', t - d0) into res;
  return res;
end $$;
revoke all on function public.biz_plan_stats(text, text, int) from public, anon;
grant execute on function public.biz_plan_stats(text, text, int) to authenticated;
