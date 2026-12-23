-- 257: the counters on badges ("×3") are worked out in the background
--
-- Every opening of the app asks for biz_flair_all() (the looks and badges of bars and acts) and review_flair() (the same for the people
-- who wrote reviews). Both worked out everybody's repeated badges from scratch, each time: on 23 Dec 2026 that was 149 of the 170 ms the
-- database needed for an opening, with 26 businesses and hardly any reviews, and it grew with every bar, member and review. In a test
-- with 100 members, 200 reviews and 50 businesses an opening took 1.3 seconds of database time, and with 1,000 members, 2,000 reviews and
-- 400 businesses 16 seconds; guests are cut off after 3. After this change: 0.04 and 0.3 seconds, with the same answers.
--
-- Now the counters are kept in two small tables. Every 10 minutes the ones of whoever did something since are worked out again, and once
-- a night everybody's (a day that has passed counts too: shows held, months with a full calendar). Everything else (chosen badges, frames,
-- names, taglines, points) is still read at that moment, so what people choose or buy shows straight away. A person's own passport and
-- a business's own page still work it out live.

create table if not exists public.member_repeats (
  user_id uuid primary key references auth.users(id) on delete cascade,
  reps jsonb not null default '{}', at timestamptz not null default now());
create table if not exists public.biz_repeats (
  kind text not null check (kind in ('venue', 'act')), target text not null,
  reps jsonb not null default '{}', at timestamptz not null default now(), primary key (kind, target));
alter table public.member_repeats enable row level security;
alter table public.biz_repeats enable row level security;
revoke all on public.member_repeats, public.biz_repeats from public, anon, authenticated;
grant select, insert, update, delete on public.member_repeats, public.biz_repeats to service_role;

-- p_all: everybody (at night). Otherwise whoever did something in the last 25 minutes, or isn't in the tables yet.
create or replace function public._repeats_save(p_all boolean default false) returns integer
 language plpgsql security definer set search_path to ''
as $function$
declare since timestamptz := now() - interval '25 minutes'; n int; m int;
begin
  -- only people whose name is on a review: nobody else's counters are read from here
  with w as (select distinct ra.user_id from public.review_authors ra join public.reviews r on r.id = ra.review_id where r.shown_as = 'name'),
  todo as (select w.user_id from w where p_all or not exists (select 1 from public.member_repeats k where k.user_id = w.user_id)
      or exists (select 1 from public.points_ledger l where l.user_id = w.user_id and l.created_at > since)
      or exists (select 1 from public.stamps s where s.user_id = w.user_id and s.created_at > since)
      or exists (select 1 from public.visits v where v.user_id = w.user_id and v.confirmed_at > since)
      or exists (select 1 from public.review_authors ra join public.reviews r on r.id = ra.review_id where ra.user_id = w.user_id and r.created_at > since))
  insert into public.member_repeats as k (user_id, reps) select user_id, public._achv_repeats(user_id) from todo
  on conflict (user_id) do update set reps = excluded.reps, at = now() where k.reps is distinct from excluded.reps;
  get diagnostics n = row_count;

  with w as (select kind, target from public.biz_points union select kind, target from public.biz_flair),
  todo as (select w.kind, w.target from w where p_all or not exists (select 1 from public.biz_repeats k where k.kind = w.kind and k.target = w.target)
      or exists (select 1 from public.biz_points b where b.kind = w.kind and b.target = w.target and b.created_at > since))
  insert into public.biz_repeats as k (kind, target, reps) select kind, target, public._biz_repeats(kind, target) from todo
  on conflict (kind, target) do update set reps = excluded.reps, at = now() where k.reps is distinct from excluded.reps;
  get diagnostics m = row_count;

  if p_all then
    delete from public.biz_repeats k where not exists (select 1 from public.biz_points b where b.kind = k.kind and b.target = k.target)
      and not exists (select 1 from public.biz_flair f where f.kind = k.kind and f.target = k.target);
    delete from public.member_repeats k where not exists (select 1 from public.review_authors ra join public.reviews r on r.id = ra.review_id where ra.user_id = k.user_id and r.shown_as = 'name');
  end if;
  return n + m;
end $function$;
revoke all on function public._repeats_save(boolean) from public, anon, authenticated;
grant execute on function public._repeats_save(boolean) to service_role;

-- One pass over each table instead of several look-ups per business. The badges shown are the chosen ones that are really theirs, or else
-- the best one they have: the same rule as _biz_featured() (keep the two alike).
create or replace function public.biz_flair_all() returns jsonb
 language sql stable security definer set search_path to ''
as $function$
  with p as materialized (select kind, target, coalesce(sum(amount) filter (where ((amount > 0 and reason <> 'grant') or reason = 'adjust')), 0)::int pts
      from public.biz_points group by kind, target),
  k as materialized (select coalesce(p.kind, f.kind) kind, coalesce(p.target, f.target) target, coalesce(p.pts, 0) pts, f.featured, f.banner, f.frame, f.style, f.tagline
      from p full join public.biz_flair f on f.kind = p.kind and f.target = p.target),
  o as materialized (select kind, target, array_agg(item) items from public.biz_owned group by kind, target),
  best as materialized (select distinct on (a.kind, a.target) a.kind, a.target, a.code from public.biz_achievements a join public._biz_achv_list() l on l.kind = a.kind and l.code = a.code
      order by a.kind, a.target, case l.tier when 'legend' then 4 when 'gold' then 3 when 'silver' then 2 else 1 end desc, a.unlocked_at desc, a.code)
  select coalesce(jsonb_object_agg(k.kind || ':' || k.target, jsonb_build_object('p', k.pts,
    'f', to_jsonb(coalesce((select array_agg(x) from unnest(k.featured) x where public._biz_badge_ok(k.kind, k.target, x)), case when best.code is not null then array[best.code] end, '{}')),
    'r', coalesce(r.reps, '{}'::jsonb),
    'b', case when 'ban:' || k.banner = any (o.items) then k.banner end, 'fr', case when 'frame:' || k.frame = any (o.items) then k.frame end,
    'st', case when 'name:' || k.style = any (o.items) then k.style end, 'tl', case when 'tagline' = any (o.items) then k.tagline end)), '{}')
  from k left join o on o.kind = k.kind and o.target = k.target left join best on best.kind = k.kind and best.target = k.target
    left join public.biz_repeats r on r.kind = k.kind and r.target = k.target
$function$;

-- Each author is worked out once, not once per review, and "a Regular on that day" only for people who had been there three nights by then.
create or replace function public.review_flair()
 returns table(review_id uuid, badge text, badges text[], frame text, earned integer, reps jsonb, regular boolean, name text, banner text)
 language sql stable security definer set search_path to ''
as $function$
  with a as materialized (
    select p.id, p.username,
      case when exists (select 1 from public.achievements a where a.user_id = p.id and a.code = p.badge) then p.badge end badge,
      coalesce((select array_agg(b) from unnest(p.badges) b where public._member_badge_ok(p.id, b)), '{}') badges,
      case when exists (select 1 from public.owned_items o where o.user_id = p.id and o.item = 'frame:' || p.frame) then p.frame end frame,
      coalesce((select sum(amount) from public.points_ledger l where l.user_id = p.id and (((l.amount > 0 and l.reason <> 'grant') or l.reason = 'adjust'))), 0)::int earned,
      coalesce((select k.reps from public.member_repeats k where k.user_id = p.id), '{}'::jsonb) reps,
      public._member_banner(p.id) banner
    from public.profiles p
    where p.username is not null and p.id in (select ra.user_id from public.review_authors ra join public.reviews r on r.id = ra.review_id where r.shown_as = 'name'))
  select r.id, a.badge, a.badges, a.frame, a.earned, a.reps,
    case when r.kind = 'venue' and r.visit_date is not null and (select count(*) from public.stamps s where s.user_id = a.id and s.venue_id = r.target_id and s.night <= r.visit_date) >= 3
      then public._regular_on(r.target_id, a.id, r.visit_date) else false end,
    a.username, a.banner
  from public.reviews r join public.review_authors ra on ra.review_id = r.id join a on a.id = ra.user_id
  where r.shown_as = 'name'
$function$;

select public._repeats_save(true);
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('repeats-save', '4-59/10 * * * *', $c$select public._repeats_save()$c$);
    perform cron.schedule('repeats-save-all', '18 4 * * *', $c$select public._repeats_save(true)$c$);
  end if;
end $$;
