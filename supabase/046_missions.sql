-- 046: Liked and disliked districts, weekly missions and first-review bonuses.
-- Weekly mission: each Cyprus week (Monday to Sunday) a signed-in visitor gets one bar, chosen at random from
-- bars with their own website (the checked listings), in a district they like (or any district they don't
-- dislike), never one with something they refuse, preferring bars they haven't been to. A verified visit there
-- that week earns +15 bonus points, and a review of that visit earns +15 more. One free swap a week, before visiting.
-- First reviews: +10 for the first ever review of a bar, +10 for the first ever review of an act, and +5 for the
-- first review of an act's show on a given night when the act already had reviews.

alter table public.profiles add column if not exists like_districts text[] not null default '{}';
alter table public.profiles add column if not exists dislike_districts text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_districts_known;
alter table public.profiles add constraint profiles_districts_known check (
  like_districts <@ array['Paphos','Limassol','Larnaca','Nicosia','Famagusta']::text[]
  and dislike_districts <@ array['Paphos','Limassol','Larnaca','Nicosia','Famagusta']::text[]
  and not (like_districts && dislike_districts));

alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check
  check (reason in ('visit','new_bar','review','report','achievement','spend','mission','first_review'));

create table if not exists public.missions (
  user_id uuid not null references auth.users(id) on delete cascade,
  week date not null,
  venue_id text not null references public.venues(id) on delete cascade,
  swapped boolean not null default false,
  visited_at timestamptz,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (user_id, week)
);
create index if not exists missions_venue on public.missions (venue_id);
alter table public.missions enable row level security;
drop policy if exists "missions own read" on public.missions;
create policy "missions own read" on public.missions for select to authenticated using (user_id = (select auth.uid()));

create or replace function public._cy_week(p timestamptz default now()) returns date
language sql stable set search_path = '' as $$
  select date_trunc('week', (p at time zone 'Asia/Nicosia'))::date;
$$;

-- Picks a mission bar for a user, avoiding p_skip. Returns null when nothing fits.
create or replace function public._pick_mission(p_uid uuid, p_skip text default null) returns text
language plpgsql volatile security definer set search_path = '' as $$
declare likes text[]; dislikes text[]; refs text[]; v text;
begin
  select coalesce(like_districts,'{}'), coalesce(dislike_districts,'{}'), coalesce(refuses,'{}')
    into likes, dislikes, refs from public.profiles where id = p_uid;
  likes := coalesce(likes,'{}'); dislikes := coalesce(dislikes,'{}'); refs := coalesce(refs,'{}');
  select x.id into v from public.venues x
   where not x.test_only and coalesce(x.website,'') <> ''
     and x.claimed_by is distinct from p_uid
     and (p_skip is null or x.id <> p_skip)
     and not (x.district = any(dislikes))
     and (cardinality(likes) = 0 or x.district = any(likes))
     and not (coalesce(x.tags,'{}') && refs)
   order by (exists (select 1 from public.stamps st where st.user_id = p_uid and st.venue_id = x.id)), random()
   limit 1;
  return v;
end $$;

create or replace function public._mission_json(m public.missions) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('week', m.week, 'ends', m.week + 6, 'venue_id', m.venue_id,
    'district', (select district from public.venues where id = m.venue_id),
    'swapped', m.swapped, 'visited_at', m.visited_at, 'reviewed_at', m.reviewed_at,
    'bonus_visit', 15, 'bonus_review', 15,
    'likes', (select coalesce(like_districts,'{}') from public.profiles where id = m.user_id));
$$;

-- Returns this week's mission, choosing one the first time it's asked for.
create or replace function public.my_mission() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wk date := public._cy_week(); m public.missions; v text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into m from public.missions where user_id = uid and week = wk;
  if not found then
    v := public._pick_mission(uid);
    if v is null then return jsonb_build_object('none', true, 'ends', wk + 6); end if;
    insert into public.missions (user_id, week, venue_id) values (uid, wk, v)
      on conflict (user_id, week) do nothing;
    select * into m from public.missions where user_id = uid and week = wk;
  end if;
  return public._mission_json(m);
end $$;

-- One free swap a week, only before the mission bar has been visited.
create or replace function public.swap_mission() returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare uid uuid := auth.uid(); wk date := public._cy_week(); m public.missions; v text;
begin
  if uid is null then raise exception 'not_signed_in'; end if;
  select * into m from public.missions where user_id = uid and week = wk for update;
  if not found then raise exception 'no_mission'; end if;
  if m.swapped then raise exception 'already_swapped'; end if;
  if m.visited_at is not null then raise exception 'already_visited'; end if;
  v := public._pick_mission(uid, m.venue_id);
  if v is null then raise exception 'nothing_else'; end if;
  update public.missions set venue_id = v, swapped = true where user_id = uid and week = wk returning * into m;
  return public._mission_json(m);
end $$;

-- A verified visit (a stamp) at the mission bar during the mission's week.
create or replace function public._mission_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
declare wk date := date_trunc('week', new.night)::date; nm text;
begin
  update public.missions set visited_at = now()
   where user_id = new.user_id and week = wk and venue_id = new.venue_id and visited_at is null;
  if found then
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 15, 'mission', 'visit:' || wk) on conflict do nothing;
    if not found then return null; end if;
    select name into nm from public.venues where id = new.venue_id;
    insert into public.notifications (user_id, kind, body, venue_id)
    values (new.user_id, 'mission', 'Mission complete: you visited ' || coalesce(nm,'your mission bar')
      || '. +15 bonus points! Review this visit within 7 days for +15 more.', new.venue_id);
  end if;
  return null;
end $$;
drop trigger if exists stamps_mission on public.stamps;
create trigger stamps_mission after insert on public.stamps for each row execute function public._mission_stamp();

-- Reviews: the mission review bonus and first-review bonuses.
create or replace function public._review_bonus() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.reviews; vv public.visits; wk date; nm text; tot int := 0; parts text[] := '{}';
begin
  select * into r from public.reviews where id = new.review_id;
  if not found then return null; end if;
  -- Mission review: a review of the mission bar itself, from the visit that completed the mission's week.
  if r.kind = 'venue' and new.visit_id is not null then
    select * into vv from public.visits where id = new.visit_id;
    if found then
      wk := public._cy_week(vv.started_at);
      update public.missions set reviewed_at = now()
       where user_id = new.user_id and week = wk and venue_id = r.target_id and visited_at is not null and reviewed_at is null;
      if found then
        insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 15, 'mission', 'review:' || wk) on conflict do nothing;
        if found then tot := tot + 15; parts := array_append(parts, 'mission review +15'); end if;
      end if;
    end if;
  end if;
  -- First ever review of this bar or act.
  if not exists (select 1 from public.reviews o where o.kind = r.kind and o.target_id = r.target_id and o.id <> r.id
                   and (o.created_at, o.id) < (r.created_at, r.id)) then
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 10, 'first_review', r.kind || ':' || r.target_id) on conflict do nothing;
    if found then tot := tot + 10; parts := array_append(parts, 'first ever review of this ' || case when r.kind = 'venue' then 'bar' else 'act' end || ' +10'); end if;
  elsif r.kind = 'act' and r.visit_date is not null and not exists (
      select 1 from public.reviews o where o.kind = 'act' and o.target_id = r.target_id and o.venue_id is not distinct from r.venue_id
        and o.visit_date = r.visit_date and o.id <> r.id and (o.created_at, o.id) < (r.created_at, r.id)) then
    insert into public.points_ledger (user_id, amount, reason, ref) values (new.user_id, 5, 'first_review', 'show:' || r.target_id || ':' || coalesce(r.venue_id,'') || ':' || r.visit_date) on conflict do nothing;
    if found then tot := tot + 5; parts := array_append(parts, 'first review of this show +5'); end if;
  end if;
  if tot > 0 then
    select case when r.kind = 'venue' then (select name from public.venues where id = r.target_id)
                else (select name from public.acts where id = r.target_id) end into nm;
    insert into public.notifications (user_id, kind, body, venue_id, act_id)
    values (new.user_id, 'mission', 'Bonus points for your review of ' || coalesce(nm,'this place') || ': '
      || array_to_string(parts, ', ') || '. Thanks for helping everyone choose!',
      case when r.kind = 'venue' then r.target_id end, case when r.kind = 'act' then r.target_id end);
  end if;
  return null;
end $$;
drop trigger if exists review_authors_bonus on public.review_authors;
create trigger review_authors_bonus after insert on public.review_authors for each row execute function public._review_bonus();

revoke all on function public._pick_mission(uuid,text) from public, anon, authenticated;
revoke all on function public._mission_json(public.missions) from public, anon, authenticated;
revoke all on function public._mission_stamp() from public, anon, authenticated;
revoke all on function public._review_bonus() from public, anon, authenticated;
revoke all on function public.my_mission() from public, anon;
revoke all on function public.swap_mission() from public, anon;
grant execute on function public.my_mission() to authenticated;
grant execute on function public.swap_mission() to authenticated;

-- Push notifications: title "Mission" / "Bonus points", opening the passport.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._push_title(text)'::regprocedure);
  f := replace(f, $a$when 'biz_achievement' then 'Business achievement'$a$, $a$when 'biz_achievement' then 'Business achievement'
    when 'mission' then 'Bonus points'$a$);
  execute f;
  f := pg_get_functiondef('public._queue_push()'::regprocedure);
  f := replace(f, $a$when n.kind in ('achievement','streak','streak_frozen') then './?passport'$a$,
                  $a$when n.kind in ('achievement','streak','streak_frozen','mission') then './?passport'$a$);
  execute f;
  if position('mission' in pg_get_functiondef('public._queue_push()'::regprocedure)) = 0
     or position('mission' in pg_get_functiondef('public._push_title(text)'::regprocedure)) = 0 then
    raise exception 'push edits did not apply';
  end if;
end $mig$;
