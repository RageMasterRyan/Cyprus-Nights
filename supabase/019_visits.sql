-- 019: Verified visits. Check in at a bar, then after 30 minutes confirm "Still here?" (location checked again).
-- A confirmed visit can be reviewed (the venue, and acts on that night) for 7 days, then it expires.
-- Locations are only compared with the bar's position here and are never stored.

create table if not exists public.visits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  venue_id text not null references public.venues(id) on delete cascade,
  started_at timestamptz not null default now(),
  confirmed_at timestamptz,
  expires_at timestamptz
);
create index if not exists visits_user on public.visits (user_id, venue_id);
alter table public.visits enable row level security;
drop policy if exists "visits own read" on public.visits;
create policy "visits own read" on public.visits for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.visits from anon, authenticated;

alter table public.review_authors add column if not exists visit_id uuid references public.visits(id) on delete set null;

-- Are you within 150 m (plus your device's accuracy, up to 100 m) of the bar's map position?
create or replace function public._near_venue(p_venue text, p_lat double precision, p_lng double precision, p_acc double precision) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select 2*6371000*asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2)))
                   <= 150 + least(greatest(coalesce(p_acc,0),0),100)
                   from public.venues v where v.id = p_venue and v.lat is not null and v.lng is not null), false)
$$;
revoke all on function public._near_venue(text,double precision,double precision,double precision) from public, anon, authenticated;

-- Check in. An unconfirmed check-in at the same bar from the last 6 hours is reused.
create or replace function public.start_visit(p_venue text, p_lat double precision, p_lng double precision, p_acc double precision)
returns table (id uuid, started_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); vid uuid; st timestamptz;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not exists (select 1 from public.venues v where v.id = p_venue) then raise exception 'unknown_venue'; end if;
  if not public._near_venue(p_venue, p_lat, p_lng, p_acc) then raise exception 'not_here'; end if;
  delete from public.visits v where v.user_id = uid and v.confirmed_at is null and v.started_at < now() - interval '6 hours';
  select v.id, v.started_at into vid, st from public.visits v
    where v.user_id = uid and v.venue_id = p_venue and v.confirmed_at is null and v.started_at > now() - interval '6 hours';
  if vid is null then
    if (select count(*) from public.visits v where v.user_id = uid and v.started_at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
    insert into public.visits (user_id, venue_id) values (uid, p_venue) returning visits.id, visits.started_at into vid, st;
  end if;
  return query select vid, st;
end $$;
revoke all on function public.start_visit(text,double precision,double precision,double precision) from public, anon;
grant execute on function public.start_visit(text,double precision,double precision,double precision) to authenticated;

-- "Still here?": at least 30 minutes after checking in, and within 6 hours. Unlocks reviews for 7 days.
create or replace function public.confirm_visit(p_visit uuid, p_lat double precision, p_lng double precision, p_acc double precision)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.visits;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid;
  if not found then raise exception 'unknown_visit'; end if;
  if v.confirmed_at is not null then return v.expires_at; end if;
  if now() < v.started_at + interval '30 minutes' then raise exception 'too_soon'; end if;
  if now() > v.started_at + interval '6 hours' then raise exception 'too_late'; end if;
  if not public._near_venue(v.venue_id, p_lat, p_lng, p_acc) then raise exception 'not_here'; end if;
  update public.visits set confirmed_at = now(), expires_at = now() + interval '7 days' where id = p_visit;
  return now() + interval '7 days';
end $$;
revoke all on function public.confirm_visit(uuid,double precision,double precision,double precision) from public, anon;
grant execute on function public.confirm_visit(uuid,double precision,double precision,double precision) to authenticated;

-- Your check-ins that still matter: waiting for "Still here?", or verified and not yet expired
create or replace function public.my_visits()
returns table (id uuid, venue_id text, started_at timestamptz, confirmed_at timestamptz, expires_at timestamptz, venue_reviewed boolean, acts_reviewed text[])
language sql stable security definer set search_path = '' as $$
  select v.id, v.venue_id, v.started_at, v.confirmed_at, v.expires_at,
         exists (select 1 from public.review_authors a join public.reviews r on r.id = a.review_id where a.visit_id = v.id and r.kind = 'venue'),
         coalesce((select array_agg(r.target_id) from public.review_authors a join public.reviews r on r.id = a.review_id where a.visit_id = v.id and r.kind = 'act'), '{}')
  from public.visits v
  where v.user_id = (select auth.uid())
    and ((v.confirmed_at is null and v.started_at > now() - interval '6 hours') or v.expires_at > now())
  order by v.started_at desc
$$;
revoke all on function public.my_visits() from public, anon;
grant execute on function public.my_visits() to authenticated;

-- Review a verified visit: the venue once, and each act that was on that night once
create or replace function public.submit_visit_review(p_visit uuid, p_kind text, p_target text, p_rating numeric, p_aspects jsonb, p_body text, p_shown_as text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.visits; rid uuid; nm text; d date; mins int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid;
  if not found or v.confirmed_at is null then raise exception 'not_verified'; end if;
  if v.expires_at <= now() then raise exception 'visit_expired'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad_rating'; end if;
  if p_kind = 'venue' and p_target <> v.venue_id then raise exception 'bad_target'; end if;
  d := (v.started_at at time zone 'Asia/Nicosia')::date;
  -- an act must have been on at this bar that night (a show dated the day before counts after midnight)
  if p_kind = 'act' and not exists (select 1 from public.events e where e.venue_id = v.venue_id and p_target = any(e.act_ids)
       and e.cancelled_at is null and e.event_date in (d, d - 1)) then raise exception 'act_not_on'; end if;
  -- you can't review a profile you own or have claimed
  if exists (select 1 from public.claims where user_id = uid and kind = p_kind and target_id = p_target and status in ('pending','verified')) then
    raise exception 'own_profile'; end if;
  if (p_kind = 'venue' and exists (select 1 from public.venues where id = p_target and claimed_by = uid))
     or (p_kind = 'act' and exists (select 1 from public.acts where id = p_target and claimed_by = uid)) then raise exception 'own_profile'; end if;
  -- one review per profile per visit, and per visit day
  if exists (select 1 from public.reviews r join public.review_authors a on a.review_id = r.id
             where a.user_id = uid and r.kind = p_kind and r.target_id = p_target and (a.visit_id = p_visit or r.visit_date = d)) then
    raise exception 'already_reviewed'; end if;
  if p_shown_as = 'name' then select display_name into nm from public.profiles where id = uid; end if;
  mins := greatest(30, least(720, ceil(extract(epoch from (v.confirmed_at - v.started_at))/60)::int));
  insert into public.reviews (kind, target_id, venue_id, rating, aspects, body, shown_as, author_name, visit_date, visit_minute, visit_minutes)
  values (p_kind, p_target, v.venue_id, round(p_rating, 1), case when p_kind = 'venue' then p_aspects end, nullif(left(trim(coalesce(p_body,'')), 2000), ''),
          case when p_shown_as = 'name' then 'name' else 'anonymous' end,
          case when p_shown_as = 'name' then regexp_replace(trim(coalesce(nm,'Visitor')), '^(\S+)\s+.*?(\S)\S*$', '\1 \2.') end,
          d, extract(hour from v.started_at at time zone 'Asia/Nicosia')::int*60 + extract(minute from v.started_at at time zone 'Asia/Nicosia')::int, mins)
  returning id into rid;
  insert into public.review_authors (review_id, user_id, visit_id) values (rid, uid, p_visit);
  return rid;
end $$;
revoke all on function public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text) from public, anon;
grant execute on function public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text) to authenticated;

-- The old review function (no stored visit) is dropped once the new app is live:
-- drop function public.submit_review(text,text,text,numeric,jsonb,text,text,date,integer,integer);

-- (applied as migration "visits_cleanup")
-- Check-in records are deleted once they're no longer needed: unconfirmed after 6 hours, verified after their 7 days.
-- Runs whenever anyone checks in (start_visit calls it); pg_cron isn't enabled on this project.
create or replace function public._clean_visits() returns void
language sql security definer set search_path = '' as $$
  delete from public.visits where (confirmed_at is null and started_at < now() - interval '6 hours') or expires_at < now();
$$;
revoke all on function public._clean_visits() from public, anon, authenticated;
-- start_visit was re-created with "perform public._clean_visits();" in place of its own delete.

-- (applied as migration "drop_old_submit_review", after the new app went live)
drop function if exists public.submit_review(text,text,text,numeric,jsonb,text,text,date,integer,integer);
