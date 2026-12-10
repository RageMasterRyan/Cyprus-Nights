-- 039: Unique display names (usernames) and the leaderboard.
-- The owner decided: every account must choose a unique display name, and it's what the app uses for anything public
-- (reviews posted with a name, shared night plans, the leaderboard). Real names from Google are only seen by admins.

alter table public.profiles add column if not exists username text;
alter table public.profiles add column if not exists username_changed_at timestamptz;
alter table public.profiles add column if not exists on_leaderboard boolean not null default true;
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles add constraint profiles_username_format check (username is null or username ~ '^[A-Za-z][A-Za-z0-9_]{2,19}$');
create unique index if not exists profiles_username_lower on public.profiles (lower(username));

-- Why a name can't be used (null = fine): too_short, too_long, bad_start, bad_chars, reserved, taken
create or replace function public._username_problem(p_name text, p_uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select case
    when p_name is null or length(p_name) < 3 then 'too_short'
    when length(p_name) > 20 then 'too_long'
    when p_name !~ '^[A-Za-z]' then 'bad_start'
    when p_name !~ '^[A-Za-z][A-Za-z0-9_]*$' then 'bad_chars'
    when lower(p_name) ~ '(admin|moderat|cyprusnight|cyprus_night|official|support|staff|anonymous|visitor|^mod$|^mods$|^team$|^help$|^owner$|^system$|^root$|^null$|^undefined$)' then 'reserved'
    when lower(p_name) ~ '(fuck|shit|cunt|nigg|fag|whore|slut|bitch|dick|cock|pussy|porn|rape|nazi|hitler|wank|twat|bastard|retard)' then 'reserved'
    when exists (select 1 from public.profiles where lower(username) = lower(p_name) and id is distinct from p_uid) then 'taken'
    else null end
$$;
revoke all on function public._username_problem(text, uuid) from public, anon, authenticated;

-- Live check while typing
create or replace function public.username_status(p_name text) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(public._username_problem(btrim(p_name), (select auth.uid())), 'ok')
$$;
revoke all on function public.username_status(text) from public, anon;
grant execute on function public.username_status(text) to authenticated;

-- The only way to set or change a display name. Changing it again is allowed once every 30 days.
create or replace function public.set_username(p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); nm text := btrim(p_name); prob text; cur public.profiles;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into cur from public.profiles where id = uid;
  if not found then raise exception 'no_profile'; end if;
  if cur.username = nm then return nm; end if;
  if cur.username is not null and lower(cur.username) <> lower(nm) and cur.username_changed_at > now() - interval '30 days' then raise exception 'too_soon'; end if;
  prob := public._username_problem(nm, uid);
  if prob is not null then raise exception '%', prob; end if;
  perform set_config('cn.username_ok', 'on', true);
  update public.profiles set username = nm, username_changed_at = now() where id = uid;
  perform set_config('cn.username_ok', 'off', true);
  return nm;
end $$;
revoke all on function public.set_username(text) from public, anon;
grant execute on function public.set_username(text) to authenticated;

-- Nobody can change a username except through set_username
create or replace function public._guard_username() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.username is distinct from old.username and current_setting('cn.username_ok', true) is distinct from 'on' then
    raise exception 'use_set_username';
  end if;
  if new.username_changed_at is distinct from old.username_changed_at and current_setting('cn.username_ok', true) is distinct from 'on' then
    raise exception 'use_set_username';
  end if;
  return new;
end $$;
revoke all on function public._guard_username() from public, anon, authenticated;
drop trigger if exists profiles_guard_username on public.profiles;
create trigger profiles_guard_username before update on public.profiles for each row execute function public._guard_username();

-- Reviews posted with a name follow the display name
create or replace function public._sync_username() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.username is distinct from old.username and new.username is not null then
    update public.reviews r set author_name = new.username
    from public.review_authors ra where ra.review_id = r.id and ra.user_id = new.id and r.shown_as = 'name';
  end if;
  return null;
end $$;
revoke all on function public._sync_username() from public, anon, authenticated;
drop trigger if exists profiles_sync_username on public.profiles;
create trigger profiles_sync_username after update of username on public.profiles for each row execute function public._sync_username();

-- Existing named reviews stop showing real names until their author chooses a display name
update public.reviews r set author_name = 'Cyprus Nights member'
from public.review_authors ra join public.profiles p on p.id = ra.user_id
where ra.review_id = r.id and r.shown_as = 'name' and p.username is null;

-- The public name of an account
create or replace function public._pub_name(p_uid uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce((select username from public.profiles where id = p_uid), 'A Cyprus Nights member')
$$;
revoke all on function public._pub_name(uuid) from public, anon, authenticated;

-- Shared plans and reviews use the display name instead of the Google name
do $mig$
declare f text; def text; n int;
begin
  foreach f in array array['public.delete_plan(uuid)','public.get_shared_plan(uuid,uuid)','public.join_plan(uuid,uuid)',
                           'public.my_joined_plans()','public.save_plan(uuid,text,date,jsonb,text)'] loop
    def := pg_get_functiondef(f::regprocedure);
    def := regexp_replace(def, 'public\._short_name\(\(select display_name from public\.profiles where id = ([a-z_.]+)\)\)', 'public._pub_name(\1)', 'g');
    def := replace(def, 'public._short_name(pr.display_name)', 'coalesce(pr.username, ''A Cyprus Nights member'')');
    if def ~ 'display_name' then raise exception 'display_name still used in %', f; end if;
    execute def;
  end loop;
  def := pg_get_functiondef('public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)'::regprocedure);
  n := length(def);
  def := replace(def, 'select display_name into nm from public.profiles where id = uid;',
                      'select username into nm from public.profiles where id = uid; if nm is null then raise exception ''username_required''; end if;');
  if length(def) = n then raise exception 'submit_visit_review not patched'; end if;
  execute def;
end $mig$;

-- Leaderboard: points earned this month (Cyprus time) or ever. Display names only, never bars or places.
create or replace function public.leaderboard(p_period text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); since timestamptz;
begin
  since := case when p_period = 'month' then (date_trunc('month', now() at time zone 'Asia/Nicosia') at time zone 'Asia/Nicosia') else '-infinity'::timestamptz end;
  return (with pts as (
      select l.user_id, sum(l.amount)::int points from public.points_ledger l
      where l.amount > 0 and l.created_at >= since group by l.user_id),
    ranked as (
      select pts.user_id, p.username, pts.points, p.badge,
             (select coalesce(sum(amount),0) from public.points_ledger x where x.user_id = pts.user_id and x.amount > 0)::int earned,
             rank() over (order by pts.points desc) rk
      from pts join public.profiles p on p.id = pts.user_id
      where p.username is not null and p.on_leaderboard)
    select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(jsonb_build_object('rank', rk, 'name', username, 'points', points, 'earned', earned,
                         'badge', case when exists (select 1 from public.achievements a where a.user_id = r.user_id and a.code = r.badge) then r.badge end,
                         'me', r.user_id = uid) order by rk, username)
                        from (select * from ranked order by rk, username limit 25) r), '[]'),
      'me', (select jsonb_build_object('rank', rk, 'points', points) from ranked where user_id = uid),
      'total', (select count(*) from ranked)));
end $$;
revoke all on function public.leaderboard(text) from public;
grant execute on function public.leaderboard(text) to anon, authenticated;
