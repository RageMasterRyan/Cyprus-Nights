-- 016: Follow bars and acts. Followers get a notification, with a link to the show,
-- when a followed bar or act adds a show (posted by the owner, the act or an admin;
-- automatic listings read from websites don't notify anyone).

create table if not exists public.follows (
  user_id uuid not null references auth.users(id) on delete cascade,
  kind text not null check (kind in ('venue','act')),
  target_id text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, kind, target_id)
);
create index if not exists follows_target on public.follows (kind, target_id);
alter table public.follows enable row level security;
drop policy if exists "follows own read" on public.follows;
create policy "follows own read" on public.follows for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.follows from anon, authenticated;

-- Follow (p_on = true) or unfollow (false). Returns whether you now follow it.
create or replace function public.set_follow(p_kind text, p_target text, p_on boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if p_on then
    if (p_kind = 'venue' and not exists (select 1 from public.venues where id = p_target))
       or (p_kind = 'act' and not exists (select 1 from public.acts where id = p_target)) then raise exception 'unknown_profile'; end if;
    if (select count(*) from public.follows where user_id = uid) >= 500 then raise exception 'too_many'; end if;
    insert into public.follows (user_id, kind, target_id) values (uid, p_kind, p_target) on conflict do nothing;
  else
    delete from public.follows where user_id = uid and kind = p_kind and target_id = p_target;
  end if;
  return p_on;
end $$;
revoke all on function public.set_follow(text,text,boolean) from public, anon;
grant execute on function public.set_follow(text,text,boolean) to authenticated;

-- Notifications can now point at a show
alter table public.notifications add column if not exists event_id uuid references public.events(id) on delete cascade;
create index if not exists notifications_event on public.notifications (event_id);

-- After shows are added: one notification per follower per new show (a weekly slot counts once,
-- linked to its first date). Not sent to the person who posted it.
create or replace function public._notify_followers() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, body, kind, venue_id, act_id, event_id)
  select distinct on (f.user_id, g.grp)
         f.user_id,
         left(case when f.kind = 'act'
                then coalesce(a.name, 'An act you follow') || ' has a new show at ' || coalesce(v.name, 'a bar') || ': '
                else coalesce(v.name, 'A bar you follow') || ' added a new show: ' end
              || g.title || ', ' || trim(to_char(g.event_date, 'Dy FMDD Mon'))
              || case when coalesce(g.time_text, '') <> '' then ' · ' || g.time_text else '' end, 400),
         'new_show', g.venue_id, case when f.kind = 'act' then f.target_id end, g.id
  from (
    select distinct on (coalesce(n.series_id, n.id::text)) coalesce(n.series_id, n.id::text) grp, n.*
    from new_rows n
    where n.source in ('owner','act','act_confirmed','bar_confirmed','admin')
      and n.event_date >= current_date and n.cancelled_at is null
    order by coalesce(n.series_id, n.id::text), n.event_date
  ) g
  join public.follows f on (f.kind = 'venue' and f.target_id = g.venue_id) or (f.kind = 'act' and f.target_id = any(g.act_ids))
  left join public.venues v on v.id = g.venue_id
  left join public.acts a on f.kind = 'act' and a.id = f.target_id
  where f.user_id is distinct from (select auth.uid()) and f.user_id is distinct from g.posted_by
  order by f.user_id, g.grp, (f.kind = 'act') desc;
  return null;
end $$;
revoke all on function public._notify_followers() from public, anon, authenticated;
drop trigger if exists events_notify_followers on public.events;
create trigger events_notify_followers after insert on public.events
  referencing new table as new_rows for each statement execute function public._notify_followers();
