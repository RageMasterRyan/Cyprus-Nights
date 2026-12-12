-- 050: Cheating safeguards, the starter quest, and the Superfan / Genre Explorer achievements.

-- ===== Part 1: cheating safeguards =====
-- Suspicious check-ins are recorded for admins; nobody else can read them (no policies).
create table if not exists public.visit_flags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  venue_id text references public.venues(id) on delete set null,
  reason text not null check (reason in ('impossible_travel','night_limit')),
  detail text,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolution text
);
alter table public.visit_flags enable row level security;
create index if not exists visit_flags_user on public.visit_flags (user_id);
create index if not exists visit_flags_open on public.visit_flags (created_at) where resolved_at is null;

-- Accounts whose check-ins an admin has stopped. Kept apart from profiles so nobody can lift their own block.
create table if not exists public.checkin_blocks (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.checkin_blocks enable row level security;

-- Admins can take points back: a negative 'adjust' entry that also lowers points earned (level and leaderboard).
-- 'starter' is for the starter quest below.
alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check check (reason in
  ('visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection','challenge','adjust','starter'));

do $mig$
declare fn text; f text;
begin
  foreach fn in array array['public.review_badges','public.my_passport','public.leaderboard','public.review_flair','public._weekly_recaps','public.public_profile'] loop
    for f in select pg_get_functiondef(p.oid) from pg_proc p where p.oid = to_regproc(fn) loop
      f := regexp_replace(f, '(\m[a-z]\.)?amount > 0', '(\1amount > 0 or \1reason = ''adjust'')', 'g');
      execute f;
    end loop;
  end loop;
end $mig$;

drop function if exists public.start_visit(text, double precision, double precision, double precision);
create function public.start_visit(p_venue text, p_lat double precision, p_lng double precision, p_acc double precision)
returns table(id uuid, started_at timestamptz, refused text)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); vid uuid; st timestamptz; me public.venues; prev record; km double precision; hrs double precision;
        night date := ((now() at time zone 'Asia/Nicosia') - interval '6 hours')::date; n int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into me from public.venues v where v.id = p_venue;
  if not found then raise exception 'unknown_venue'; end if;
  if exists (select 1 from public.checkin_blocks b where b.user_id = uid) then raise exception 'checkins_blocked'; end if;
  if p_acc is not null and p_acc > 250 then raise exception 'poor_accuracy'; end if;
  if not public._near_venue(p_venue, p_lat, p_lng, p_acc) then raise exception 'not_here'; end if;
  perform public._clean_visits();
  select v.id, v.started_at into vid, st from public.visits v
    where v.user_id = uid and v.venue_id = p_venue and v.confirmed_at is null and v.started_at > now() - interval '6 hours';
  if vid is null then
    -- Impossible travel: the last check-in elsewhere was too far away to get here this quickly.
    select v.venue_id, v.started_at, ve.lat, ve.lng, ve.name into prev from public.visits v join public.venues ve on ve.id = v.venue_id
     where v.user_id = uid and v.venue_id <> p_venue and v.started_at > now() - interval '3 hours' and ve.lat is not null
     order by v.started_at desc limit 1;
    if found and me.lat is not null then
      km := 2*6371*asin(sqrt(power(sin(radians(me.lat - prev.lat)/2),2) + cos(radians(prev.lat))*cos(radians(me.lat))*power(sin(radians(me.lng - prev.lng)/2),2)));
      hrs := greatest(extract(epoch from now() - prev.started_at) / 3600.0, 1/60.0);
      if km > 5 and km / hrs > 150 then
        insert into public.visit_flags (user_id, venue_id, reason, detail)
        values (uid, p_venue, 'impossible_travel', 'Checked in at ' || prev.name || ' ' || round(hrs * 60) || ' minutes earlier, ' || round(km::numeric, 1) || ' km away');
        return query select null::uuid, null::timestamptz, 'impossible_travel'::text; return;
      end if;
    end if;
    -- A sensible limit on different bars in one night.
    select count(distinct v.venue_id) into n from public.visits v
     where v.user_id = uid and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = night;
    if n >= 8 then
      if not exists (select 1 from public.visit_flags f where f.user_id = uid and f.reason = 'night_limit' and f.created_at > now() - interval '12 hours') then
        insert into public.visit_flags (user_id, venue_id, reason, detail) values (uid, p_venue, 'night_limit', 'Tried a 9th different bar in one night');
      end if;
      return query select null::uuid, null::timestamptz, 'night_limit'::text; return;
    end if;
    if (select count(*) from public.visits v where v.user_id = uid and v.started_at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
    insert into public.visits (user_id, venue_id) values (uid, p_venue) returning visits.id, visits.started_at into vid, st;
  end if;
  return query select vid, st, null::text;
end $$;
revoke all on function public.start_visit(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.start_visit(text, double precision, double precision, double precision) to authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.confirm_visit(uuid,double precision,double precision,double precision)'::regprocedure);
  f := replace(f, $a$  if v.confirmed_at is not null then return v.expires_at; end if;$a$,
                  $a$  if v.confirmed_at is not null then return v.expires_at; end if;
  if exists (select 1 from public.checkin_blocks b where b.user_id = uid) then raise exception 'checkins_blocked'; end if;$a$);
  execute f;
  if position('checkin_blocks' in pg_get_functiondef('public.confirm_visit(uuid,double precision,double precision,double precision)'::regprocedure)) = 0 then
    raise exception 'confirm_visit edit did not apply'; end if;
end $mig$;

create or replace function public.admin_flags() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(u order by (u->>'last') desc) from (
    select jsonb_build_object(
      'user', p.id,
      'name', coalesce(p.username, p.display_name, 'Unnamed account'),
      'blocked', exists (select 1 from public.checkin_blocks b where b.user_id = p.id),
      'balance', coalesce((select sum(amount) from public.points_ledger l where l.user_id = p.id), 0),
      'week', coalesce((select sum(amount) from public.points_ledger l where l.user_id = p.id and l.amount > 0 and l.created_at > now() - interval '7 days'), 0),
      'last', greatest((select max(created_at) from public.visit_flags f where f.user_id = p.id and f.resolved_at is null),
                       (select created_at from public.checkin_blocks b where b.user_id = p.id)),
      'flags', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'reason', f.reason, 'detail', f.detail, 'bar', ve.name, 'at', f.created_at) order by f.created_at desc)
                         from public.visit_flags f left join public.venues ve on ve.id = f.venue_id where f.user_id = p.id and f.resolved_at is null), '[]')) u
    from public.profiles p
    where exists (select 1 from public.visit_flags f where f.user_id = p.id and f.resolved_at is null)
       or exists (select 1 from public.checkin_blocks b where b.user_id = p.id)) x), '[]');
end $$;

create or replace function public.admin_resolve(p_user uuid, p_action text, p_points int default null) returns text
language plpgsql security definer set search_path = '' as $$
declare res text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_action = 'dismiss' then res := 'dismissed';
  elsif p_action = 'take_back' then
    if p_points is null or p_points < 1 or p_points > 100000 then raise exception 'bad_points'; end if;
    insert into public.points_ledger (user_id, reason, amount, ref) values (p_user, 'adjust', -p_points, 'adjust:' || gen_random_uuid());
    insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
      p_points || ' points were removed from your account after a check of some unusual check-ins. If you think this is a mistake, please use Report a problem at the bottom of the page.');
    res := 'points_taken';
  elsif p_action = 'block' then
    insert into public.checkin_blocks (user_id) values (p_user) on conflict do nothing;
    insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
      'Check-ins are paused on your account after a check of some unusual check-ins. If you think this is a mistake, please use Report a problem at the bottom of the page.');
    res := 'blocked';
  elsif p_action = 'unblock' then
    delete from public.checkin_blocks where user_id = p_user;
    insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice', 'Check-ins are back on for your account. Thanks for your patience.');
    return 'unblocked';
  else raise exception 'bad_action'; end if;
  update public.visit_flags set resolved_at = now(), resolution = res where user_id = p_user and resolved_at is null;
  return res;
end $$;
revoke all on function public.admin_flags() from public, anon;
revoke all on function public.admin_resolve(uuid, text, int) from public, anon;
grant execute on function public.admin_flags() to authenticated;
grant execute on function public.admin_resolve(uuid, text, int) to authenticated;

-- ===== Part 2: starter quest =====
-- Five first steps, 5 points each, and 10 more for finishing all of them. Checked on the server, so it can't be faked.
create or replace function public.starter_quest() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.profiles; steps jsonb := '[]'; k text; ok boolean; done int := 0; got int := 0;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into p from public.profiles where id = uid;
  foreach k in array array['name','prefs','follow','visit','review'] loop
    ok := case k
      when 'name' then p.username is not null
      when 'prefs' then coalesce(cardinality(p.prefs),0) + coalesce(cardinality(p.needs),0) + coalesce(cardinality(p.dislikes),0)
                        + coalesce(cardinality(p.refuses),0) + coalesce(cardinality(p.like_districts),0) + coalesce(cardinality(p.dislike_districts),0) > 0
      when 'follow' then exists (select 1 from public.follows f where f.user_id = uid and f.kind = 'venue')
      when 'visit' then exists (select 1 from public.stamps s where s.user_id = uid)
      when 'review' then exists (select 1 from public.review_authors r where r.user_id = uid) end;
    if ok then
      done := done + 1;
      insert into public.points_ledger (user_id, reason, amount, ref) values (uid, 'starter', 5, 'starter:' || k) on conflict do nothing;
      if found then got := got + 5; end if;
    end if;
    steps := steps || jsonb_build_object('k', k, 'done', ok);
  end loop;
  if done = 5 then
    insert into public.points_ledger (user_id, reason, amount, ref) values (uid, 'starter', 10, 'starter:all') on conflict do nothing;
    if found then got := got + 10; end if;
  end if;
  return jsonb_build_object('steps', steps, 'complete', done = 5, 'new', got);
end $$;
revoke all on function public.starter_quest() from public, anon;
grant execute on function public.starter_quest() to authenticated;

-- ===== Part 3: Superfan and Genre Explorer =====
-- A show "counts" when a verified visit was at the bar on the night the act played there.
create or replace function public._achv_points(p_code text) returns integer
language sql immutable set search_path = '' as $$
  select case
    when p_code in ('first_round','bar_hopper','sundowner','night_owl','first_verdict','halloween','valentine') then 10
    when p_code in ('connoisseur','triple','weekend_4','local','regular','critic','xmas','trailblazer','genre_explorer') then 25
    when p_code in ('marathon','countdown','weekend_8','voice','summer','mission_master','many_hats','superfan') then 50
    when p_code in ('legend','weekend_12','island','grand_tour') then 100
    else 0 end
$$;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._achv_progress(uuid)'::regprocedure);
  f := replace(f, $a$is not null)::int missions,$a$, $a$is not null)::int missions,
      coalesce((select max(c) from (select count(distinct sv.night) c from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night
         and e.cancelled_at is null cross join unnest(e.act_ids) a(act) group by a.act) x), 0)::int superfan,
      (select count(distinct t) from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night and e.cancelled_at is null
         cross join unnest(e.act_ids) a(act) join public.acts ac on ac.id = a.act cross join unnest(ac.tags) t
         where t in ('rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute'))::int genres,$a$);
  f := regexp_replace(f, '(m\.hats,\s*3\))', E'\\1,\n    (''superfan'', ''Superfan'', m.superfan, 5),\n    (''genre_explorer'', ''Genre Explorer'', m.genres, 5)');
  execute f;
  f := pg_get_functiondef('public._achv_progress(uuid)'::regprocedure);
  if position('genre_explorer' in f) = 0 or position('m.superfan' in f) = 0 then raise exception '_achv_progress edit did not apply'; end if;

  f := pg_get_functiondef('public._achv_repeats(uuid)'::regprocedure);
  f := replace(f, $a$      from (values ('first_verdict',1),('critic',10),('voice',25)) x(code, g))$a$,
                  $a$      from (values ('first_verdict',1),('critic',10),('voice',25)) x(code, g)
    union all select 'superfan', coalesce(sum(n / 5), 0)::int, max(last) filter (where n >= 5)
      from (select a.act, count(distinct sv.night) n, max(sv.night) last from s sv join public.events e on e.venue_id = sv.venue_id
            and e.event_date = sv.night and e.cancelled_at is null cross join unnest(e.act_ids) a(act) group by a.act) z
    union all select 'genre_explorer', (count(distinct t) / 5)::int, max(night)
      from (select sv.night, t from s sv join public.events e on e.venue_id = sv.venue_id and e.event_date = sv.night and e.cancelled_at is null
            cross join unnest(e.act_ids) a(act) join public.acts ac on ac.id = a.act cross join unnest(ac.tags) t
            where t in ('rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute')) g)$a$);
  execute f;
  if position('genre_explorer' in pg_get_functiondef('public._achv_repeats(uuid)'::regprocedure)) = 0 then raise exception '_achv_repeats edit did not apply'; end if;
end $mig$;
