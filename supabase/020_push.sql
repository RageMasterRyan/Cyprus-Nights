-- 020: Push notifications, starting with the "Still here?" reminder 30 minutes after checking in.
-- Devices that allowed notifications are kept in push_subs (never readable by the browser).
-- A once-a-minute job calls the send-reminders edge function, but only when a reminder is due.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.push_subs (
  endpoint text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on public.push_subs (user_id);
alter table public.push_subs enable row level security; -- no policies: only the functions below and the edge function use it
revoke all on public.push_subs from anon, authenticated;

-- Save this device for push notifications to the signed-in person
create or replace function public.save_push_sub(p_endpoint text, p_p256dh text, p_auth text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(coalesce(p_p256dh,'')) not between 40 and 200 or length(coalesce(p_auth,'')) not between 10 and 100 then raise exception 'bad_subscription'; end if;
  insert into public.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, uid, p_p256dh, p_auth)
    on conflict (endpoint) do update set user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- keep each person's 10 most recent devices
  delete from public.push_subs where user_id = uid and endpoint in (select endpoint from public.push_subs where user_id = uid order by created_at desc offset 10);
  return true;
end $$;
revoke all on function public.save_push_sub(text,text,text) from public, anon;
grant execute on function public.save_push_sub(text,text,text) to authenticated;

-- Reminders: one per visit, due 30 minutes after checking in
create table if not exists public.visit_reminders (
  visit_id uuid primary key references public.visits(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  due_at timestamptz not null,
  sent_at timestamptz
);
create index if not exists visit_reminders_due on public.visit_reminders (due_at) where sent_at is null;
alter table public.visit_reminders enable row level security;
revoke all on public.visit_reminders from anon, authenticated;

create or replace function public.set_visit_reminder(p_visit uuid) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.visits;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid;
  if not found then raise exception 'unknown_visit'; end if;
  if v.confirmed_at is not null then raise exception 'already_verified'; end if;
  if not exists (select 1 from public.push_subs where user_id = uid) then raise exception 'no_device'; end if;
  insert into public.visit_reminders (visit_id, user_id, due_at) values (p_visit, uid, v.started_at + interval '30 minutes')
    on conflict (visit_id) do nothing;
  return v.started_at + interval '30 minutes';
end $$;
revoke all on function public.set_visit_reminder(uuid) from public, anon;
grant execute on function public.set_visit_reminder(uuid) to authenticated;

-- Which of my unconfirmed visits have a reminder set (so the app can say "We'll remind you at ...")
create or replace function public.my_reminders() returns table (visit_id uuid, due_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.visit_id, r.due_at from public.visit_reminders r where r.user_id = (select auth.uid()) and r.sent_at is null
$$;
revoke all on function public.my_reminders() from public, anon;
grant execute on function public.my_reminders() to authenticated;

-- Used by the edge function: take the due reminders (marking them sent so they go out once)
-- and return only those whose visit still needs "Still here?".
create or replace function public._take_due_reminders()
returns table (visit_id uuid, user_id uuid, venue_id text, venue_name text)
language sql security definer set search_path = '' as $$
  with due as (
    update public.visit_reminders r set sent_at = now()
    where r.sent_at is null and r.due_at <= now()
    returning r.visit_id, r.user_id
  )
  select d.visit_id, d.user_id, v.venue_id, ve.name
  from due d join public.visits v on v.id = d.visit_id join public.venues ve on ve.id = v.venue_id
  where v.confirmed_at is null and v.started_at > now() - interval '6 hours'
$$;
revoke all on function public._take_due_reminders() from public, anon, authenticated;
grant execute on function public._take_due_reminders() to service_role;

-- A shared secret between the timer and the edge function, kept in the database vault
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'push_cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'push_cron_secret');
  end if;
end $$;
create or replace function public._push_cron_ok(p text) returns boolean
language sql stable security definer set search_path = '' as $$
  select p is not null and p = (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')
$$;
revoke all on function public._push_cron_ok(text) from public, anon, authenticated;
grant execute on function public._push_cron_ok(text) to service_role;

-- Every minute: if a reminder is due, ask the edge function to send it
select cron.unschedule('send-reminders') where exists (select 1 from cron.job where jobname = 'send-reminders');
select cron.schedule('send-reminders', '* * * * *', $job$
  select net.http_post(
    url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := '{}'::jsonb)
  where exists (select 1 from public.visit_reminders where sent_at is null and due_at <= now());
$job$);

-- Visits cleanup also clears old reminders (they cascade with the visit); tidy daily as well now that pg_cron is on
select cron.unschedule('clean-visits') where exists (select 1 from cron.job where jobname = 'clean-visits');
select cron.schedule('clean-visits', '17 3 * * *', 'select public._clean_visits()');

-- (applied as migration "push_keys")
-- The push "VAPID" key pair is created by the send-reminders edge function on its first run.
-- The private key is kept only in the vault; the public key (safe to share) is readable by the app.
create table if not exists public.app_config (key text primary key, value text not null);
alter table public.app_config enable row level security;
revoke all on public.app_config from anon, authenticated;

create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = '' as $$
  select value from public.app_config where key = 'vapid_public'
$$;
grant execute on function public.push_public_key() to anon, authenticated;

create or replace function public._vapid_keys() returns table (pub text, priv text)
language sql stable security definer set search_path = '' as $$
  select (select value from public.app_config where key = 'vapid_public'),
         (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private')
$$;
revoke all on function public._vapid_keys() from public, anon, authenticated;
grant execute on function public._vapid_keys() to service_role;

create or replace function public._vapid_init(p_pub text, p_priv text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(778201);
  if exists (select 1 from public.app_config where key = 'vapid_public') then return false; end if;
  insert into public.app_config (key, value) values ('vapid_public', p_pub);
  delete from vault.secrets where name = 'vapid_private';
  perform vault.create_secret(p_priv, 'vapid_private');
  return true;
end $$;
revoke all on function public._vapid_init(text,text) from public, anon, authenticated;
grant execute on function public._vapid_init(text,text) to service_role;
