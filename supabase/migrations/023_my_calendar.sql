-- 023: "My calendar": shows a person saves to a private calendar on their profile page.
-- Separate from "going" (which is counted publicly and sends a reminder). Only the owner can read their own rows.
create table if not exists public.my_calendar (
  user_id uuid not null references auth.users(id) on delete cascade,
  event_id uuid not null references public.events(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, event_id)
);
create index if not exists my_calendar_event_idx on public.my_calendar (event_id);
alter table public.my_calendar enable row level security;
drop policy if exists "read own calendar" on public.my_calendar;
create policy "read own calendar" on public.my_calendar for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.my_calendar from anon, authenticated;

create or replace function public.set_my_calendar(p_event uuid, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not p_on then delete from public.my_calendar where user_id = uid and event_id = p_event; return false; end if;
  if not exists (select 1 from public.events where id = p_event and cancelled_at is null) then raise exception 'unknown_show'; end if;
  if (select count(*) from public.my_calendar where user_id = uid) >= 500 then raise exception 'too_many'; end if;
  insert into public.my_calendar (user_id, event_id) values (uid, p_event) on conflict do nothing;
  return true;
end $$;
revoke all on function public.set_my_calendar(uuid,boolean) from public, anon;
grant execute on function public.set_my_calendar(uuid,boolean) to authenticated;

-- A cancelled show is also announced to people who had it in their calendar (once each, even if also going)
create or replace function public._notify_going_cancelled() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, body, kind, venue_id, event_id)
  select u.user_id, left('Cancelled: ' || n.title || ' at ' || coalesce(v.name, 'the bar') || ' on ' || to_char(n.event_date, 'FMDay FMDD FMMonth') || '. Sorry!', 400),
         'going_cancelled', n.venue_id, n.id
  from new_rows n join old_rows o on o.id = n.id
  join (select user_id, event_id from public.going union select user_id, event_id from public.my_calendar) u on u.event_id = n.id
  left join public.venues v on v.id = n.venue_id
  where o.cancelled_at is null and n.cancelled_at is not null and n.event_date >= current_date - 1;
  return null;
end $$;
revoke all on function public._notify_going_cancelled() from public, anon, authenticated;
