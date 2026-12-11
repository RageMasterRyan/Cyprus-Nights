-- 088: Closed periods. Owners (and admins) of a bar or taxi firm can mark a single day or a close-and-return range.
-- Everyone can read them; the app treats those days as closed whatever the weekly hours say.
create table if not exists public.closures (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('venue','taxi')),
  target text not null,
  from_date date not null,
  to_date date not null,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index if not exists closures_target on public.closures(kind, target, to_date);
alter table public.closures enable row level security;
drop policy if exists "closures public read" on public.closures;
create policy "closures public read" on public.closures for select using (true);

create or replace function public._closure_ok(p_kind text, p_target text) returns boolean
language sql stable security definer set search_path = '' as $$
  select (select auth.uid()) is not null and (
    public.is_admin()
    or (p_kind = 'venue' and exists (select 1 from public.venues where id = p_target and claimed_by = (select auth.uid())))
    or (p_kind = 'taxi' and exists (select 1 from public.taxis where id = p_target and claimed_by = (select auth.uid()))))
$$;
revoke all on function public._closure_ok(text,text) from public, anon, authenticated;

create or replace function public.add_closure(p_kind text, p_target text, p_from date, p_to date, p_note text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date; nid uuid; nm text; txt text;
begin
  if not public._closure_ok(p_kind, p_target) then raise exception 'not_owner'; end if;
  p_to := coalesce(p_to, p_from);
  if p_from is null or p_to < p_from or p_to < today or p_from > today + 730 or p_to - p_from > 366 then raise exception 'bad_dates'; end if;
  if length(coalesce(p_note, '')) > 120 then raise exception 'bad_note'; end if;
  if (select count(*) from public.closures where kind = p_kind and target = p_target and to_date >= today) >= 20 then raise exception 'too_many'; end if;
  insert into public.closures (kind, target, from_date, to_date, note, created_by)
  values (p_kind, p_target, p_from, p_to, nullif(trim(p_note), ''), (select auth.uid())) returning id into nid;
  -- Tell a bar's followers when the closure starts within the next 30 days, so nobody turns up to a closed door
  if p_kind = 'venue' and p_from <= today + 30 then
    select name into nm from public.venues where id = p_target;
    txt := '🚪 ' || nm || ' is closed ' || case when p_from = p_to then 'on ' || to_char(p_from, 'FMDay FMDD FMMonth')
      else 'from ' || to_char(p_from, 'FMDy FMDD FMMon') || ' and back on ' || to_char(p_to + 1, 'FMDy FMDD FMMon') end
      || coalesce('. ' || nullif(trim(p_note), ''), '') || '.';
    insert into public.notifications (user_id, kind, body, venue_id)
    select f.user_id, 'venue_closed', left(txt, 400), p_target from public.follows f
    where f.kind = 'venue' and f.target_id = p_target
      and f.user_id is distinct from (select auth.uid());
  end if;
  return nid;
end $$;
revoke all on function public.add_closure(text,text,date,date,text) from public, anon;
grant execute on function public.add_closure(text,text,date,date,text) to authenticated;

create or replace function public.delete_closure(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.closures;
begin
  select * into c from public.closures where id = p_id;
  if not found then raise exception 'not_found'; end if;
  if not public._closure_ok(c.kind, c.target) then raise exception 'not_owner'; end if;
  delete from public.closures where id = p_id;
end $$;
revoke all on function public.delete_closure(uuid) from public, anon;
grant execute on function public.delete_closure(uuid) to authenticated;

-- Phone notifications: link closure notices to the bar and give them a title
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._queue_push()'::regprocedure);
  f := replace(f, $a$'perk_used','regular_thanks') and n.venue_id$a$, $a$'perk_used','regular_thanks','venue_closed') and n.venue_id$a$);
  if position('venue_closed' in f) = 0 then raise exception '_queue_push edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._push_title(text)'::regprocedure);
  f := replace(f, $a$when 'regular_thanks' then 'A thank-you from your bar'$a$, $a$when 'regular_thanks' then 'A thank-you from your bar'
    when 'venue_closed' then 'A bar you follow is closed'$a$);
  if position('venue_closed' in f) = 0 then raise exception '_push_title edit did not apply'; end if;
  execute f;
end $mig$;
