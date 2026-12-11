-- Error reports from people's phones and browsers, so admins can see when something breaks.
-- No personal details: the message, where in the app, app/web version and the browser name. Signed-in reports keep the account id (admins only).
create table if not exists public.client_errors (
  id bigint generated always as identity primary key,
  msg text not null, stack text, place text, app text, ua text,
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists client_errors_at on public.client_errors (created_at desc);
alter table public.client_errors enable row level security; -- no policies: only the functions below touch it

create or replace function public.log_client_error(p_msg text, p_stack text, p_where text, p_app text, p_ua text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(trim(p_msg), '') = '' then return; end if;
  -- cheap flood guards: 30 an hour per account, 600 an hour overall
  if auth.uid() is not null and (select count(*) from public.client_errors where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 30 then return; end if;
  if (select count(*) from public.client_errors where created_at > now() - interval '1 hour') >= 600 then return; end if;
  insert into public.client_errors (msg, stack, place, app, ua, user_id)
  values (left(p_msg, 300), left(p_stack, 1500), left(p_where, 60), left(p_app, 40), left(p_ua, 200), auth.uid());
  delete from public.client_errors where created_at < now() - interval '60 days';
end $$;
revoke all on function public.log_client_error(text,text,text,text,text) from public;
grant execute on function public.log_client_error(text,text,text,text,text) to anon, authenticated;

create or replace function public.admin_client_errors() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(x order by x->>'last' desc) from (
    select jsonb_build_object('msg', msg, 'n', count(*), 'people', count(distinct user_id), 'last', max(created_at), 'first', min(created_at),
      'places', (array_agg(distinct place))[1:4], 'apps', (array_agg(distinct app))[1:4], 'stack', (array_agg(stack order by created_at desc))[1]) x
    from public.client_errors where created_at > now() - interval '30 days' group by msg order by max(created_at) desc limit 60) q), '[]');
end $$;
revoke all on function public.admin_client_errors() from public, anon;
grant execute on function public.admin_client_errors() to authenticated;

create or replace function public.admin_client_errors_clear(p_msg text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  delete from public.client_errors where p_msg is null or msg = p_msg;
end $$;
revoke all on function public.admin_client_errors_clear(text) from public, anon;
grant execute on function public.admin_client_errors_clear(text) to authenticated;
