-- 129: friends can message each other; each message also arrives as a notification, and both keep the history.
create table if not exists public.friend_messages (
  id bigint generated always as identity primary key,
  from_id uuid not null references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists friend_messages_pair on public.friend_messages (from_id, to_id, created_at desc);
create index if not exists friend_messages_to on public.friend_messages (to_id, read_at);
alter table public.friend_messages enable row level security;
drop policy if exists "friend messages own read" on public.friend_messages;
create policy "friend messages own read" on public.friend_messages for select to authenticated
  using (from_id = (select auth.uid()) or to_id = (select auth.uid()));
revoke insert, update, delete on public.friend_messages from anon, authenticated;

alter table public.notifications add column if not exists member text;

create or replace function public.send_friend_message(p_name text, p_body text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t uuid; me text; txt text := btrim(coalesce(p_body, '')); m public.friend_messages;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select username into me from public.profiles where id = uid;
  if me is null then raise exception 'username_required'; end if;
  select id into t from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null then raise exception 'no_such_member'; end if;
  if not public._is_friend(uid, t) then raise exception 'not_friends'; end if;
  if char_length(txt) = 0 then raise exception 'empty'; end if;
  if char_length(txt) > 500 then raise exception 'too_long'; end if;
  if (select count(*) from public.friend_messages where from_id = uid and created_at > now() - interval '1 hour') >= 60 then raise exception 'too_many'; end if;
  insert into public.friend_messages (from_id, to_id, body) values (uid, t, txt) returning * into m;
  -- one notification per chat: replace their older unread one from you
  delete from public.notifications where user_id = t and kind = 'friend_message' and member = me and not read;
  insert into public.notifications (user_id, kind, member, body)
    values (t, 'friend_message', me, '💬 ' || me || ': ' || case when char_length(txt) > 140 then left(txt, 137) || '…' else txt end);
  return jsonb_build_object('id', m.id, 'me', true, 'body', m.body, 't', m.created_at);
end $$;
revoke all on function public.send_friend_message(text, text) from public, anon;
grant execute on function public.send_friend_message(text, text) to authenticated;

create or replace function public.my_chat(p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); t uuid; nm text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select id, username into t, nm from public.profiles where lower(username) = lower(btrim(p_name));
  if t is null then raise exception 'no_such_member'; end if;
  update public.friend_messages set read_at = now() where to_id = uid and from_id = t and read_at is null;
  update public.notifications set read = true where user_id = uid and kind = 'friend_message' and member = nm and not read;
  return jsonb_build_object('name', nm, 'friend', public._is_friend(uid, t),
    'msgs', coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'me', x.from_id = uid, 'body', x.body, 't', x.created_at, 'seen', x.read_at is not null) order by x.created_at)
      from (select * from public.friend_messages where (from_id = uid and to_id = t) or (from_id = t and to_id = uid) order by created_at desc limit 200) x), '[]'::jsonb));
end $$;
revoke all on function public.my_chat(text) from public, anon;
grant execute on function public.my_chat(text) to authenticated;

create or replace function public.my_conversations() returns jsonb
language sql stable security definer set search_path = '' as $$
  with mine as (
    select case when from_id = (select auth.uid()) then to_id else from_id end other, from_id = (select auth.uid()) me, body, created_at, read_at
    from public.friend_messages where from_id = (select auth.uid()) or to_id = (select auth.uid())),
  last as (select distinct on (other) other, me, body, created_at from mine order by other, created_at desc)
  select coalesce(jsonb_agg(jsonb_build_object('name', p.username, 'last', l.body, 'me', l.me, 't', l.created_at,
      'unread', (select count(*) from mine m where m.other = l.other and not m.me and m.read_at is null)) order by l.created_at desc), '[]'::jsonb)
  from last l join public.profiles p on p.id = l.other where p.username is not null;
$$;
revoke all on function public.my_conversations() from public, anon;
grant execute on function public.my_conversations() to authenticated;
