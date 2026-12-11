-- 103: Android app notifications through Firebase Cloud Messaging.
-- The app registers its device token here; send-reminders sends every queued notification to these as well as to browsers.
create table if not exists public.app_push (
  token text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  platform text not null default 'android',
  created_at timestamptz not null default now()
);
create index if not exists app_push_user on public.app_push(user_id);
alter table public.app_push enable row level security;
revoke all on public.app_push from public, anon, authenticated;

create or replace function public.save_app_push(p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_token is null or length(p_token) not between 20 and 4096 or p_token ~ '\s' then raise exception 'bad_token'; end if;
  insert into public.app_push (token, user_id) values (p_token, uid)
    on conflict (token) do update set user_id = excluded.user_id, created_at = now();
  delete from public.app_push where user_id = uid and token in (select token from public.app_push where user_id = uid order by created_at desc offset 10);
  return true;
end $$;
create or replace function public.delete_app_push(p_token text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return false; end if;
  delete from public.app_push where token = p_token and user_id = (select auth.uid());
  return found;
end $$;
revoke all on function public.save_app_push(text), public.delete_app_push(text) from public, anon;
grant execute on function public.save_app_push(text), public.delete_app_push(text) to authenticated;

-- Count app devices wherever "has a device for notifications" is checked.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._queue_push()'::regprocedure);
  f := replace(f, $a$exists (select 1 from public.push_subs p where p.user_id = n.user_id)$a$,
                  $a$(exists (select 1 from public.push_subs p where p.user_id = n.user_id) or exists (select 1 from public.app_push a where a.user_id = n.user_id))$a$);
  if position('app_push' in f) = 0 then raise exception '_queue_push edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.set_visit_reminder(uuid)'::regprocedure);
  f := replace(f, $a$if not exists (select 1 from public.push_subs where user_id = uid)$a$,
                  $a$if not exists (select 1 from public.push_subs where user_id = uid) and not exists (select 1 from public.app_push where user_id = uid)$a$);
  if position('app_push' in f) = 0 then raise exception 'set_visit_reminder edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public.admin_overview()'::regprocedure);
  f := replace(f, $a$'push', (select count(distinct user_id) from public.push_subs),$a$,
                  $a$'push', (select count(distinct user_id) from (select user_id from public.push_subs union select user_id from public.app_push) d),$a$);
  if position('app_push' in f) = 0 then raise exception 'admin_overview edit did not apply'; end if;
  execute f;
end $mig$;
