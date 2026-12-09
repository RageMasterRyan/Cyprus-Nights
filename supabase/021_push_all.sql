-- 021: Every in-app notification is also sent as a push notification to devices whose owner allowed it.
-- A trigger on notifications queues the push and asks the send-reminders edge function to send it straight away;
-- the once-a-minute timer picks up anything left in the queue.

create table if not exists public.push_queue (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  body text not null,
  url text not null,
  tag text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists push_queue_unsent on public.push_queue (created_at) where sent_at is null;
alter table public.push_queue enable row level security;
revoke all on public.push_queue from anon, authenticated;

create or replace function public._push_title(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'new_show' then 'New show'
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

-- Ask the edge function to send now (pg_net sends it after this transaction commits)
create or replace function public._kick_push() returns void
language sql security definer set search_path = '' as $$
  select net.http_post(
    url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb);
$$;
revoke all on function public._kick_push() from public, anon, authenticated;

create or replace function public._queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.push_queue (user_id, title, body, url, tag)
  select n.user_id, public._push_title(n.kind), left(n.body, 300),
         case when n.kind = 'new_show' and n.event_id is not null then './?show=' || n.event_id else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $$;
revoke all on function public._queue_push() from public, anon, authenticated;
drop trigger if exists notifications_push on public.notifications;
create trigger notifications_push after insert on public.notifications
  referencing new table as new_rows for each statement execute function public._queue_push();

-- Used by the edge function: take the queued pushes (marking them sent) and tidy old ones
create or replace function public._take_pushes()
returns table (user_id uuid, title text, body text, url text, tag text)
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.push_queue where sent_at < now() - interval '7 days';
  return query
    update public.push_queue q set sent_at = now()
    where q.sent_at is null and q.created_at > now() - interval '1 day'
    returning q.user_id, q.title, q.body, q.url, q.tag;
end $$;
revoke all on function public._take_pushes() from public, anon, authenticated;
grant execute on function public._take_pushes() to service_role;

-- The timer now also sends anything left in the queue
select cron.unschedule('send-reminders') where exists (select 1 from cron.job where jobname = 'send-reminders');
select cron.schedule('send-reminders', '* * * * *', $job$
  select public._kick_push()
  where exists (select 1 from public.visit_reminders where sent_at is null and due_at <= now())
     or exists (select 1 from public.push_queue where sent_at is null and created_at < now() - interval '30 seconds');
$job$);

-- (applied as migration "push_unsubscribe")
-- Signing out (or turning notifications off) removes this device from the account's push list
create or replace function public.delete_push_sub(p_endpoint text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return false; end if;
  delete from public.push_subs where endpoint = p_endpoint and user_id = (select auth.uid());
  return found;
end $$;
revoke all on function public.delete_push_sub(text) from public, anon;
grant execute on function public.delete_push_sub(text) to authenticated;
