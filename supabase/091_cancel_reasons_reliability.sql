-- 091: Every cancellation records who cancelled (the bar or the act) and why; bars and acts get a public
-- schedule-reliability figure: the share of their shows cancelled more than 1 hour after being added
-- (quick corrections of a mistake don't count).
alter table public.events add column if not exists cancelled_by uuid references auth.users(id) on delete set null;
alter table public.events add column if not exists cancelled_as text check (cancelled_as in ('venue','act'));
alter table public.events add column if not exists cancelled_act text;
alter table public.events add column if not exists cancel_reason text check (cancel_reason is null or char_length(cancel_reason) between 10 and 300);

drop function if exists public.cancel_shows(uuid[], text);
create or replace function public.cancel_shows(p_ids uuid[], p_as text, p_reason text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); n int; e record; me text; t date := public.cy_today(); why text := btrim(coalesce(p_reason, '')); my_act text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_as not in ('venue','act') or coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 400 then raise exception 'bad_request'; end if;
  if char_length(why) < 10 or char_length(why) > 300 then raise exception 'reason_required'; end if;
  if exists (
    select 1 from public.events ev where ev.id = any(p_ids) and (ev.cancelled_at is not null
      or (p_as = 'venue' and not public.can_manage_venue(ev.venue_id))
      or (p_as = 'act' and not exists (select 1 from public.acts a where a.id = any(ev.act_ids) and public.can_manage_act(a.id)))))
  or (select count(*) from public.events where id = any(p_ids)) <> (select count(distinct x) from unnest(p_ids) x)
  then raise exception 'not_allowed'; end if;

  update public.events ev set cancelled_at = now(), cancelled_by = uid, cancelled_as = p_as, cancel_reason = why,
    cancelled_act = case when p_as = 'act' then (select a.id from public.acts a where a.id = any(ev.act_ids) and public.can_manage_act(a.id) order by a.id limit 1) end
  where ev.id = any(p_ids);
  get diagnostics n = row_count;

  for e in
    select ev.venue_id, ev.title, ev.act_ids, count(*) c, min(ev.event_date) d
    from public.events ev where ev.id = any(p_ids) group by ev.venue_id, ev.title, ev.act_ids
  loop
    if p_as = 'venue' then
      select name into me from public.venues where id = e.venue_id;
      perform public._notify(a.claimed_by, left(me || ' cancelled “' || e.title || '” (' ||
        case when e.c = 1 then to_char(e.d, 'FMDay FMDD FMMonth') else e.c || ' dates from ' || to_char(e.d, 'FMDD FMMonth') end || '). Reason: ' || why, 600), 'show_cancelled', e.venue_id, a.id)
      from public.acts a where a.id = any(e.act_ids) and a.claimed_by is not null and (a.claimed_by <> uid or a.test_only or public._test_venue(e.venue_id));
    else
      select a.name into me from public.acts a where a.id = any(e.act_ids) and public.can_manage_act(a.id) limit 1;
      perform public._notify(v.claimed_by, left(me || ' cancelled “' || e.title || '” (' ||
        case when e.c = 1 then to_char(e.d, 'FMDay FMDD FMMonth') else e.c || ' dates from ' || to_char(e.d, 'FMDD FMMonth') end || '). Reason: ' || why, 600), 'show_cancelled', e.venue_id, null)
      from public.venues v where v.id = e.venue_id and v.claimed_by is not null and (v.claimed_by <> uid or v.test_only);
    end if;
  end loop;

  update public.booking_requests br set status = 'cancelled'
  where br.status = 'confirmed' and br.id::text in (select series_id from public.events where id = any(p_ids) and series_id is not null)
    and not exists (select 1 from public.events ev where ev.series_id = br.id::text and ev.cancelled_at is null and ev.event_date >= t);
  return n;
end $$;
revoke all on function public.cancel_shows(uuid[], text, text) from public, anon;
grant execute on function public.cancel_shows(uuid[], text, text) to authenticated;

-- A show removed from the bar's own website and cancelled from the prompt: the reason says so
create or replace function public.sched_gone_decide(p_event uuid, p_cancel boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.schedule_gone;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into g from public.schedule_gone where event_id = p_event and status = 'pending' for update;
  if not found then return 'gone'; end if;
  if not public.can_manage_venue(g.venue_id) then raise exception 'not_allowed'; end if;
  if p_cancel and exists (select 1 from public.events where id = p_event and cancelled_at is null) then
    perform public.cancel_shows(array[p_event], 'venue', 'Taken off the bar’s own website.');
  end if;
  update public.schedule_gone set status = case when p_cancel then 'cancelled' else 'kept' end, decided_at = now(), decided_by = auth.uid()
    where event_id = p_event;
  update public.notifications set read = true where kind = 'sched_removed' and event_id = p_event;
  return case when p_cancel then 'cancelled' else 'kept' end;
end $$;

-- People who were going hear why
create or replace function public._notify_going_cancelled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, body, kind, venue_id, event_id)
  select u.user_id, left('Cancelled: ' || n.title || ' at ' || coalesce(v.name, 'the bar') || ' on ' || to_char(n.event_date, 'FMDay FMDD FMMonth') || '.'
           || coalesce(' Reason given by ' || case when n.cancelled_as = 'act' then coalesce((select a.name from public.acts a where a.id = n.cancelled_act), 'the act') else coalesce(v.name, 'the bar') end || ': ' || n.cancel_reason, ' Sorry!'), 400),
         'going_cancelled', n.venue_id, n.id
  from new_rows n join old_rows o on o.id = n.id
  join (select user_id, event_id from public.going union select user_id, event_id from public.my_calendar) u on u.event_id = n.id
  left join public.venues v on v.id = n.venue_id
  where o.cancelled_at is null and n.cancelled_at is not null and n.event_date >= current_date - 1;
  return null;
end $$;

-- Public reliability figure for a bar ('venue') or an act, over shows dated in the last 12 months or coming up.
-- Shows cancelled within an hour of being added are left out entirely (treated as a correction).
create or replace function public.schedule_reliability(p_kind text, p_id text) returns jsonb
language sql stable security definer set search_path = '' as $$
  with ev as (
    select e.* from public.events e
    where (case when p_kind = 'venue' then e.venue_id = p_id when p_kind = 'act' then p_id = any(e.act_ids) else false end)
      and e.event_date >= public.cy_today() - 365
      and not (e.cancelled_at is not null and e.cancelled_at < e.created_at + interval '1 hour')
  ), late as (select * from ev where cancelled_at is not null)
  select jsonb_build_object(
    'total', (select count(*) from ev),
    'late', (select count(*) from late),
    'by_bar', (select count(*) from late where cancelled_as = 'venue'),
    'by_act', (select count(*) from late where cancelled_as = 'act'),
    'unknown', (select count(*) from late where cancelled_as is null),
    'list', coalesce((select jsonb_agg(jsonb_build_object(
        'id', l.id, 'title', l.title, 'date', l.event_date, 'venue', l.venue_id, 'cancelled_at', l.cancelled_at,
        'as', l.cancelled_as, 'act', l.cancelled_act,
        'who', case when l.cancelled_as = 'venue' then (select name from public.venues where id = l.venue_id)
                    when l.cancelled_as = 'act' then (select name from public.acts where id = l.cancelled_act) end,
        'reason', l.cancel_reason) order by l.cancelled_at desc)
      from (select * from late order by cancelled_at desc limit 50) l), '[]'));
$$;
grant execute on function public.schedule_reliability(text, text) to anon, authenticated;
