-- 037: Points. A ledger of points each account has earned, kept for a later use (rewards).
-- Each entry is unique per (account, reason, ref), so nothing can be earned twice.
--   visit 2 (each verified visit: one bar, one night) · new_bar 3 (first ever verified visit to a bar)
--   review 5 · report 5 (a problem report the team marked fixed)
--   achievement 10 / 25 / 50 / 100 (bronze / silver / gold / legendary)
-- Spending later will add negative entries; levels use points earned, so spending never lowers a level.

create table if not exists public.points_ledger (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount int not null,
  reason text not null check (reason in ('visit','new_bar','review','report','achievement','spend')),
  ref text not null,
  created_at timestamptz not null default now(),
  unique (user_id, reason, ref)
);
create index if not exists points_ledger_user on public.points_ledger (user_id, created_at desc);
alter table public.points_ledger enable row level security;
drop policy if exists "points own read" on public.points_ledger;
create policy "points own read" on public.points_ledger for select to authenticated using (user_id = (select auth.uid()));

create or replace function public._give_points(p_uid uuid, p_amount int, p_reason text, p_ref text) returns void
language sql security definer set search_path = '' as $$
  insert into public.points_ledger (user_id, amount, reason, ref) values (p_uid, p_amount, p_reason, p_ref) on conflict do nothing;
$$;

create or replace function public._achv_points(p_code text) returns int
language sql immutable set search_path = '' as $$
  select case
    when p_code in ('first_round','bar_hopper','sundowner','night_owl','first_verdict') then 10
    when p_code in ('connoisseur','triple','weekend_4','local','regular','critic') then 25
    when p_code in ('marathon','countdown','weekend_8','voice') then 50
    when p_code in ('legend','weekend_12','island') then 100
    else 0 end
$$;

-- Points for a stamp (and a bonus for a bar never visited before)
create or replace function public._points_stamp() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._give_points(new.user_id, 2, 'visit', new.venue_id || ':' || new.night);
  perform public._give_points(new.user_id, 3, 'new_bar', new.venue_id);
  return null;
end $$;
drop trigger if exists stamps_points on public.stamps;
create trigger stamps_points after insert on public.stamps for each row execute function public._points_stamp();

create or replace function public._points_achievement() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public._give_points(new.user_id, public._achv_points(new.code), 'achievement', new.code); return null; end $$;
drop trigger if exists achievements_points on public.achievements;
create trigger achievements_points after insert on public.achievements for each row execute function public._points_achievement();

create or replace function public._points_review() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public._give_points(new.user_id, 5, 'review', new.review_id::text); return null; end $$;
drop trigger if exists review_authors_points on public.review_authors;
create trigger review_authors_points after insert on public.review_authors for each row execute function public._points_review();

create or replace function public._points_report() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'fixed' and old.status is distinct from 'fixed' and new.user_id is not null
     and new.user_id is distinct from new.resolved_by then
    perform public._give_points(new.user_id, 5, 'report', new.id::text);
  end if;
  return null;
end $$;
drop trigger if exists reports_points on public.reports;
create trigger reports_points after update of status on public.reports for each row execute function public._points_report();

revoke all on function public._give_points(uuid,int,text,text) from public, anon, authenticated;
revoke all on function public._points_stamp() from public, anon, authenticated;
revoke all on function public._points_achievement() from public, anon, authenticated;
revoke all on function public._points_review() from public, anon, authenticated;
revoke all on function public._points_report() from public, anon, authenticated;

-- The passport now also returns points: balance, total earned and the latest entries
create or replace function public.my_passport() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  return jsonb_build_object(
    'progress', coalesce((select jsonb_object_agg(code, jsonb_build_array(cur, target)) from public._achv_progress(uid)), '{}'),
    'unlocked', coalesce((select jsonb_object_agg(code, unlocked_at) from public.achievements where user_id = uid), '{}'),
    'stamps', coalesce((select jsonb_agg(jsonb_build_object('v', venue_id, 'n', night, 'h', hour) order by night desc, hour desc)
                        from public.stamps where user_id = uid), '[]'),
    'points', coalesce((select sum(amount) from public.points_ledger where user_id = uid), 0),
    'earned', coalesce((select sum(amount) from public.points_ledger where user_id = uid and amount > 0), 0),
    'history', coalesce((select jsonb_agg(jsonb_build_object('a', amount, 'r', reason, 'f', ref, 't', created_at) order by created_at desc, id desc)
                         from (select * from public.points_ledger where user_id = uid order by created_at desc, id desc limit 30) x), '[]'));
end $$;

-- Points for what people have already done
insert into public.points_ledger (user_id, amount, reason, ref)
select user_id, public._achv_points(code), 'achievement', code from public.achievements on conflict do nothing;
insert into public.points_ledger (user_id, amount, reason, ref)
select user_id, 5, 'review', review_id::text from public.review_authors on conflict do nothing;
insert into public.points_ledger (user_id, amount, reason, ref)
select user_id, 2, 'visit', venue_id || ':' || night from public.stamps on conflict do nothing;
insert into public.points_ledger (user_id, amount, reason, ref)
select distinct user_id, 3, 'new_bar', venue_id from public.stamps on conflict do nothing;
insert into public.points_ledger (user_id, amount, reason, ref)
select user_id, 5, 'report', id::text from public.reports
where status = 'fixed' and user_id is not null and user_id is distinct from resolved_by on conflict do nothing;
