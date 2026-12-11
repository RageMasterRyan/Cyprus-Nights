-- 094: Automatic stay tracking (phone app). A visit can be "automatic": the app confirms it at 30 minutes and then
-- keeps checking every 30 minutes (and whenever the phone moves) until the bar's closing time or until the person leaves.
-- The leave time gives the stay length. Manual visits stay as before ("stayed at least 30 minutes").
alter table public.visits add column if not exists auto boolean not null default false;
alter table public.visits add column if not exists last_seen_at timestamptz;
alter table public.visits add column if not exists left_at timestamptz;
alter table public.visits add column if not exists end_reason text;
alter table public.reviews add column if not exists visit_auto boolean;

-- When the bar closes on the night a visit started (Cyprus time). hours = 7 [open, close] pairs in minutes, Sunday first;
-- close past 1440 means after midnight. No hours: 6 hours after arriving. Never more than 12 hours.
create or replace function public._visit_close_at(p_venue text, p_start timestamptz) returns timestamptz
language plpgsql stable security definer set search_path = '' as $$
declare loc timestamp := p_start at time zone 'Asia/Nicosia'; h jsonb; d date; pr jsonb; o timestamp; c timestamp;
begin
  select hours into h from public.venues where id = p_venue;
  if h is not null and jsonb_typeof(h) = 'array' then
    foreach d in array array[loc::date - 1, loc::date] loop
      pr := h -> extract(dow from d)::int;
      if pr is not null and jsonb_typeof(pr) = 'array' and jsonb_array_length(pr) >= 2 then
        o := d + make_interval(mins => (pr->>0)::int); c := d + make_interval(mins => (pr->>1)::int);
        if c <= o then c := c + interval '1 day'; end if;
        if loc >= o - interval '1 hour' and loc < c then return least(c at time zone 'Asia/Nicosia', p_start + interval '12 hours'); end if;
      end if;
    end loop;
  end if;
  return p_start + interval '6 hours';
end $$;
revoke all on function public._visit_close_at(text, timestamptz) from public, anon, authenticated;

-- Turn automatic checking on (or off) for one of your own visits that is still going
create or replace function public.set_visit_auto(p_visit uuid, p_on boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.visits;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid for update;
  if not found then raise exception 'unknown_visit'; end if;
  if v.left_at is not null then raise exception 'visit_ended'; end if;
  if p_on then
    update public.visits set auto = true, last_seen_at = coalesce(last_seen_at, now()) where id = p_visit;
  elsif v.confirmed_at is null then
    update public.visits set auto = false where id = p_visit;  -- not confirmed yet: back to confirming by hand
  else
    update public.visits set left_at = coalesce(last_seen_at, confirmed_at), end_reason = 'stopped' where id = p_visit;
  end if;
  return jsonb_build_object('close_at', public._visit_close_at(v.venue_id, v.started_at), 'started_at', v.started_at);
end $$;
revoke all on function public.set_visit_auto(uuid, boolean) from public, anon;
grant execute on function public.set_visit_auto(uuid, boolean) to authenticated;

-- A check from the app after the stay is confirmed. Still here: noted. Gone: the visit ends now (or at the last
-- check, if the app lost track for a while). Closing time reached: the visit ends at closing time.
create or replace function public.visit_ping(p_visit uuid, p_lat double precision, p_lng double precision, p_acc double precision) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); v public.visits; ca timestamptz; near boolean; lt timestamptz; st text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid for update;
  if not found then raise exception 'unknown_visit'; end if;
  ca := public._visit_close_at(v.venue_id, v.started_at);
  if v.left_at is not null then
    return jsonb_build_object('status', 'ended', 'minutes', round(extract(epoch from v.left_at - v.started_at) / 60), 'close_at', ca);
  end if;
  if not v.auto or v.confirmed_at is null then raise exception 'not_tracking'; end if;
  if p_acc is not null and p_acc > 250 then return jsonb_build_object('status', 'poor_accuracy', 'close_at', ca); end if;
  near := public._near_venue(v.venue_id, p_lat, p_lng, p_acc);
  if near and now() < ca then
    update public.visits set last_seen_at = now() where id = p_visit;
    return jsonb_build_object('status', 'here', 'close_at', ca, 'minutes', round(extract(epoch from now() - v.started_at) / 60));
  end if;
  if near then lt := ca; st := 'closing';
  else lt := case when coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '40 minutes' then now() else coalesce(v.last_seen_at, v.confirmed_at) end;
       lt := least(lt, ca); st := 'left'; end if;
  update public.visits set left_at = greatest(lt, v.confirmed_at), end_reason = st where id = p_visit;
  return jsonb_build_object('status', case when st = 'closing' then 'closed' else 'left' end, 'close_at', ca,
    'minutes', round(extract(epoch from greatest(lt, v.confirmed_at) - v.started_at) / 60));
end $$;
revoke all on function public.visit_ping(uuid, double precision, double precision, double precision) from public, anon;
grant execute on function public.visit_ping(uuid, double precision, double precision, double precision) to authenticated;

-- Automatic visits start their "last seen" clock when confirmed
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.confirm_visit(uuid,double precision,double precision,double precision)'::regprocedure);
  f := replace(f, $a$update public.visits set confirmed_at = now(), expires_at = now() + interval '7 days' where id = p_visit;$a$,
                  $a$update public.visits set confirmed_at = now(), expires_at = now() + interval '7 days', last_seen_at = case when auto then now() else last_seen_at end where id = p_visit;$a$);
  if position('last_seen_at' in f) = 0 then raise exception 'confirm_visit edit did not apply'; end if;
  execute f;
end $mig$;

-- If the phone stops checking (switched off, app closed by the phone), the visit ends at the last check;
-- and nothing runs past closing time
create or replace function public._end_lost_visits() returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.visits v set
    left_at = greatest(v.confirmed_at, least(coalesce(v.last_seen_at, v.confirmed_at), public._visit_close_at(v.venue_id, v.started_at))),
    end_reason = case when now() > public._visit_close_at(v.venue_id, v.started_at) + interval '10 minutes' and coalesce(v.last_seen_at, v.confirmed_at) > public._visit_close_at(v.venue_id, v.started_at) - interval '40 minutes' then 'closing' else 'lost' end
  where v.auto and v.confirmed_at is not null and v.left_at is null
    and (coalesce(v.last_seen_at, v.confirmed_at) < now() - interval '50 minutes'
         or now() > public._visit_close_at(v.venue_id, v.started_at) + interval '10 minutes');
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public._end_lost_visits() from public, anon, authenticated;
select cron.schedule('end-lost-visits', '*/10 * * * *', $c$select public._end_lost_visits()$c$);

-- Reviews of an automatic visit show the full stay once it ends
create or replace function public._visit_ended() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.left_at is not null and old.left_at is null and new.auto then
    update public.reviews r set visit_auto = true,
      visit_minutes = greatest(30, least(720, ceil(extract(epoch from new.left_at - new.started_at) / 60)::int))
    from public.review_authors a where a.visit_id = new.id and r.id = a.review_id;
  end if;
  return null;
end $$;
do $t$ begin
  if not exists (select 1 from pg_trigger where tgname = 'visits_ended' and tgrelid = 'public.visits'::regclass) then
    create trigger visits_ended after update of left_at on public.visits for each row execute function public._visit_ended();
  end if;
end $t$;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)'::regprocedure);
  f := replace(f, $a$  mins := greatest(30, least(720, ceil(extract(epoch from (v.confirmed_at - v.started_at))/60)::int));$a$,
                  $a$  mins := greatest(30, least(720, ceil(extract(epoch from (case when v.auto then coalesce(v.left_at, now()) else v.confirmed_at end - v.started_at))/60)::int));$a$);
  f := replace(f, $a$visit_date, visit_minute, visit_minutes)$a$, $a$visit_date, visit_minute, visit_minutes, visit_auto)$a$);
  f := replace(f, $a$*60 + extract(minute from v.started_at at time zone 'Asia/Nicosia')::int, mins)$a$,
                  $a$*60 + extract(minute from v.started_at at time zone 'Asia/Nicosia')::int, mins, case when v.auto then true else false end)$a$);
  if position('visit_auto)' in f) = 0 or position('v.left_at' in f) = 0 then raise exception 'submit_visit_review edit did not apply'; end if;
  execute f;
end $mig$;

-- Tracking details for your current visits (kept separate from my_visits so that one stays unchanged)
create or replace function public.my_visit_tracking()
 returns table(id uuid, auto boolean, left_at timestamptz, close_at timestamptz)
 language sql stable security definer set search_path = '' as $$
  select v.id, v.auto, v.left_at, public._visit_close_at(v.venue_id, v.started_at)
  from public.visits v
  where v.user_id = (select auth.uid())
    and ((v.confirmed_at is null and v.started_at > now() - interval '6 hours') or v.expires_at > now())
$$;
revoke all on function public.my_visit_tracking() from public, anon;
grant execute on function public.my_visit_tracking() to authenticated;

-- Owner stats: how long people stay, from automatic stays only (owner/admin only, own visits left out)
create or replace function public.stay_stats(p_kind text, p_id text, p_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := public.cy_today(); d0 date; own uuid; res jsonb;
begin
  if p_kind = 'venue' then
    if not public.can_manage_venue(p_id) then raise exception 'not_allowed'; end if;
    select claimed_by into own from public.venues where id = p_id;
  elsif p_kind = 'act' then
    if not public.can_manage_act(p_id) then raise exception 'not_allowed'; end if;
    select claimed_by into own from public.acts where id = p_id;
  else raise exception 'bad_request'; end if;
  d0 := t - greatest(7, least(coalesce(p_days, 30), 365));
  with vv as (
    select v.*, ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date night,
           least(720, extract(epoch from v.left_at - v.started_at) / 60) mins
    from public.visits v
    where v.confirmed_at is not null and v.user_id is distinct from own
      and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date >= d0
      and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date < t
  ), mine as (
    select vv.*, exists (select 1 from public.events e where e.venue_id = vv.venue_id and e.event_date = vv.night and e.cancelled_at is null and cardinality(e.act_ids) > 0) show_night
    from vv
    where case when p_kind = 'venue' then vv.venue_id = p_id
               else exists (select 1 from public.events e where e.venue_id = vv.venue_id and e.event_date = vv.night and e.cancelled_at is null and p_id = any(e.act_ids)) end
  ), au as (select * from mine where auto and left_at is not null)
  select jsonb_build_object(
    'stays', (select count(*) from mine), 'auto', (select count(*) from au),
    'avg', (select round(avg(mins)) from au), 'median', (select round(percentile_cont(0.5) within group (order by mins)::numeric) from au),
    'bands', jsonb_build_object('under1', (select count(*) from au where mins < 60), 'h1_2', (select count(*) from au where mins >= 60 and mins < 120),
                                'h2_3', (select count(*) from au where mins >= 120 and mins < 180), 'h3plus', (select count(*) from au where mins >= 180)),
    'by_day', coalesce((select jsonb_object_agg(dw, jsonb_build_object('avg', a, 'n', n)) from (select extract(dow from night)::int dw, round(avg(mins)) a, count(*) n from au group by 1) q), '{}'),
    'show_avg', (select round(avg(mins)) from au where show_night), 'show_n', (select count(*) from au where show_night),
    'plain_avg', (select round(avg(mins)) from au where not show_night), 'plain_n', (select count(*) from au where not show_night),
    'by_bar', case when p_kind = 'act' then coalesce((select jsonb_agg(jsonb_build_object('id', venue_id, 'avg', a, 'n', n) order by a desc) from (select venue_id, round(avg(mins)) a, count(*) n from au group by 1) q), '[]') end
  ) into res;
  return res;
end $$;
revoke all on function public.stay_stats(text, text, int) from public, anon;
grant execute on function public.stay_stats(text, text, int) to authenticated;
