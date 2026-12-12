-- 022: Favourites (bars and acts), "Going" to shows with a reminder before they start,
-- and a notice to people going when a show is cancelled.

-- ===== Favourites =====
create table if not exists public.favourites (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('venue','act')),
  target_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);
alter table public.favourites enable row level security;
drop policy if exists "favourites own read" on public.favourites;
create policy "favourites own read" on public.favourites for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.favourites from anon, authenticated;

create or replace function public.set_favourite(p_kind text, p_target text, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if not p_on then delete from public.favourites where user_id = uid and kind = p_kind and target_id = p_target; return false; end if;
  if (p_kind = 'venue' and not exists (select 1 from public.venues where id = p_target))
     or (p_kind = 'act' and not exists (select 1 from public.acts where id = p_target)) then raise exception 'unknown_profile'; end if;
  if (select count(*) from public.favourites where user_id = uid) >= 500 then raise exception 'too_many'; end if;
  insert into public.favourites (user_id, kind, target_id) values (uid, p_kind, p_target) on conflict do nothing;
  return true;
end $$;
revoke all on function public.set_favourite(text,text,boolean) from public, anon;
grant execute on function public.set_favourite(text,text,boolean) to authenticated;

-- ===== When does a show start? Reads "8:30pm", "from 9pm", "1:30–3:30pm", "20:00" and similar. =====
create or replace function public._show_start(p_date date, p_time text) returns timestamptz
language plpgsql stable set search_path = '' as $$
declare m text[]; h int; mi int;
begin
  m := regexp_match(coalesce(p_time,''), '(\d{1,2})(?::(\d{2}))?\s*(?:[–-]\s*\d{1,2}(?::\d{2})?\s*)?(am|pm)', 'i');
  if m is not null then
    h := m[1]::int; mi := coalesce(m[2], '0')::int;
    if h < 1 or h > 12 or mi > 59 then return null; end if;
    if lower(m[3]) = 'pm' and h < 12 then h := h + 12; end if;
    if lower(m[3]) = 'am' and h = 12 then h := 0; end if;
  else
    m := regexp_match(coalesce(p_time,''), '(?:^|[^\d])([01]?\d|2[0-3])[:.]([0-5]\d)(?![\d])');
    if m is null then return null; end if;
    h := m[1]::int; mi := m[2]::int;
  end if;
  -- times from midnight to 6am belong to the night of the listed date
  return ((p_date + case when h < 6 then 1 else 0 end) + make_time(h, mi, 0)) at time zone 'Asia/Nicosia';
end $$;

-- ===== Going =====
create table if not exists public.going (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now(),
  remind_at timestamptz,
  reminded_at timestamptz,
  primary key (user_id, event_id)
);
create index if not exists going_event on public.going (event_id);
create index if not exists going_remind on public.going (remind_at) where reminded_at is null;
alter table public.going enable row level security;
drop policy if exists "going own read" on public.going;
create policy "going own read" on public.going for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.going from anon, authenticated;

-- Going (p_on = true) or not. A reminder is set for an hour before the start, or 6pm on the day if the time isn't known.
create or replace function public.set_going(p_event uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); e public.events; st timestamptz; rem timestamptz;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not p_on then delete from public.going where user_id = uid and event_id = p_event; return jsonb_build_object('going', false); end if;
  select * into e from public.events where id = p_event;
  if not found or e.cancelled_at is not null then raise exception 'unknown_show'; end if;
  if e.event_date < ((now() at time zone 'Asia/Nicosia') - interval '6 hours')::date then raise exception 'show_over'; end if;
  if (select count(*) from public.going g join public.events x on x.id = g.event_id where g.user_id = uid and x.event_date >= current_date) >= 200 then raise exception 'too_many'; end if;
  st := public._show_start(e.event_date, e.time_text);
  rem := coalesce(st - interval '1 hour', (e.event_date + time '18:00') at time zone 'Asia/Nicosia');
  if rem <= now() then rem := null; end if;
  insert into public.going (user_id, event_id, remind_at) values (uid, p_event, rem)
    on conflict (user_id, event_id) do nothing;
  return jsonb_build_object('going', true, 'remind_at', (select remind_at from public.going where user_id = uid and event_id = p_event));
end $$;
revoke all on function public.set_going(uuid,boolean) from public, anon;
grant execute on function public.set_going(uuid,boolean) to authenticated;

-- Public: how many people are going to each upcoming show (never who)
create or replace function public.going_counts() returns table (event_id uuid, n bigint)
language sql stable security definer set search_path = '' as $$
  select g.event_id, count(*) from public.going g join public.events e on e.id = g.event_id
  where e.event_date >= current_date - 1 and e.cancelled_at is null group by g.event_id
$$;
grant execute on function public.going_counts() to anon, authenticated;

-- Every minute: turn due reminders into notifications (which are also pushed to phones that allowed it)
create or replace function public._fire_show_reminders() returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with due as (
    update public.going g set reminded_at = now()
    where g.reminded_at is null and g.remind_at is not null and g.remind_at <= now()
    returning g.user_id, g.event_id, g.remind_at
  ), ins as (
    insert into public.notifications (user_id, body, kind, venue_id, event_id)
    select d.user_id,
           left(e.title || ' at ' || coalesce(v.name, 'the bar') ||
             case when public._show_start(e.event_date, e.time_text) is not null
                  then ' starts at ' || coalesce(nullif(split_part(e.time_text, ' · ', 1), ''), e.time_text) || '. See you there!'
                  else ' is on tonight. See you there!' end, 400),
           'show_reminder', e.venue_id, e.id
    from due d join public.events e on e.id = d.event_id left join public.venues v on v.id = e.venue_id
    where e.cancelled_at is null and d.remind_at > now() - interval '3 hours'
    returning 1
  ) select count(*) into n from ins;
  return n;
end $$;
revoke all on function public._fire_show_reminders() from public, anon, authenticated;
select cron.unschedule('show-reminders') where exists (select 1 from cron.job where jobname = 'show-reminders');
select cron.schedule('show-reminders', '* * * * *', 'select public._fire_show_reminders()');

-- People going are told when a show is cancelled
create or replace function public._notify_going_cancelled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, body, kind, venue_id, event_id)
  select g.user_id, left('Cancelled: ' || n.title || ' at ' || coalesce(v.name, 'the bar') || ' on ' || to_char(n.event_date, 'FMDay FMDD FMMonth') || '. Sorry!', 400),
         'going_cancelled', n.venue_id, n.id
  from new_rows n join old_rows o on o.id = n.id
  join public.going g on g.event_id = n.id
  left join public.venues v on v.id = n.venue_id
  where o.cancelled_at is null and n.cancelled_at is not null and n.event_date >= current_date - 1;
  return null;
end $$;
revoke all on function public._notify_going_cancelled() from public, anon, authenticated;
drop trigger if exists events_going_cancelled on public.events;
create trigger events_going_cancelled after update on public.events
  referencing old table as old_rows new table as new_rows for each statement execute function public._notify_going_cancelled();

-- Push titles and links for the new kinds
create or replace function public._push_title(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'new_show' then 'New show'
    when 'show_reminder' then 'Starting soon'
    when 'going_cancelled' then 'Show cancelled'
    when 'new_follower' then 'New follower'
    when 'taxi_recommended' then 'Your taxi firm was recommended'
    when 'booking_request' then 'New booking request'
    when 'booking_reply' then 'Booking update'
    when 'show_cancelled' then 'Show cancelled'
    when 'claim_verified' then 'Claim verified'
    when 'claim_declined' then 'Claim not approved'
    when 'claim_removed' then 'Claim removed'
    when 'venue_added' then 'Now on the map'
    when 'act_added' then 'New act'
    when 'act_added_own' then 'Your act is on Cyprus Nights'
    when 'act_declined' then 'Act not added'
    when 'dispute_upheld' then 'Dispute update'
    when 'dispute_declined' then 'Dispute update'
    else 'Cyprus Nights' end
$$;
create or replace function public._queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.push_queue (user_id, title, body, url, tag)
  select n.user_id, public._push_title(n.kind), left(n.body, 300),
         case when n.kind in ('new_show','show_reminder') and n.event_id is not null then './?show=' || n.event_id
              when n.kind = 'going_cancelled' and n.venue_id is not null then './?bar=' || n.venue_id
              else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $$;
