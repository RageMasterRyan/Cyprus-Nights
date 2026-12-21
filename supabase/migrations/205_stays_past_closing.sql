-- 205: automatic stays no longer end at the bar's closing time (owner, 21 Dec 2026: "many bars let people stay long
-- past closing so we should too"). A stay now ends only when the person leaves, checks out, stops it, the phone is
-- lost for 50 minutes, or 12 hours after check-in (_visit_stop_at, a safety limit so a forgotten phone can't run forever).
-- _visit_close_at (listed closing time) is kept only for the "hours may be wrong" note: someone still there an hour
-- after the listed closing time is recorded in hours_alerts, and admins are told at most once per bar per 12 hours.
create or replace function public._visit_stop_at(p_venue text, p_start timestamptz)
returns timestamptz language sql immutable set search_path to '' as $$ select p_start + interval '12 hours' $$;

create or replace function public.visit_ping(p_visit uuid, p_lat double precision, p_lng double precision, p_acc double precision, p_mock boolean default null, p_device text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); v public.visits; ca timestamptz; cl timestamptz; near boolean; lt timestamptz; st text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid for update;
  if not found then raise exception 'unknown_visit'; end if;
  ca := public._visit_stop_at(v.venue_id, v.started_at);
  if v.left_at is not null and v.end_reason = 'lost' and v.auto and v.confirmed_at is not null and now() < ca
     and coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '2 hours'
     and (p_acc is null or p_acc <= 250) and public._near_venue(v.venue_id, p_lat, p_lng, p_acc) then
    update public.visits set left_at = null, end_reason = null where id = p_visit returning * into v;
    perform public._visit_signal(p_visit, 'resume', p_lat, p_lng, p_acc, p_mock, p_device);
  end if;
  if v.left_at is not null then
    return jsonb_build_object('status', 'ended', 'minutes', round(extract(epoch from v.left_at - v.started_at) / 60), 'close_at', ca);
  end if;
  if not v.auto or v.confirmed_at is null then raise exception 'not_tracking'; end if;
  if p_acc is not null and p_acc > 250 then return jsonb_build_object('status', 'poor_accuracy', 'close_at', ca); end if;
  perform public._visit_signal(p_visit, 'ping', p_lat, p_lng, p_acc, p_mock, p_device);
  near := public._near_venue(v.venue_id, p_lat, p_lng, p_acc);
  if near and now() < ca then
    update public.visits set last_seen_at = now() where id = p_visit;
    cl := public._visit_close_at(v.venue_id, v.started_at);
    if now() > cl + interval '1 hour' then perform public._hours_alert(v.venue_id, v.id, cl); end if;
    return jsonb_build_object('status', 'here', 'close_at', ca, 'minutes', round(extract(epoch from now() - v.started_at) / 60));
  end if;
  if near then lt := ca; st := 'closing';
  else lt := case when coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '40 minutes' then now() else coalesce(v.last_seen_at, v.confirmed_at) end;
       lt := least(lt, ca); st := 'left'; end if;
  update public.visits set left_at = greatest(lt, v.confirmed_at), end_reason = st where id = p_visit;
  return jsonb_build_object('status', case when st = 'closing' then 'closed' else 'left' end, 'close_at', ca,
    'minutes', round(extract(epoch from greatest(lt, v.confirmed_at) - v.started_at) / 60));
end $function$;

create or replace function public._end_lost_visits()
returns integer language plpgsql security definer set search_path to '' as $function$
declare n int;
begin
  update public.visits v set
    left_at = greatest(v.confirmed_at, least(coalesce(v.last_seen_at, v.confirmed_at), public._visit_stop_at(v.venue_id, v.started_at))),
    end_reason = case when now() > public._visit_stop_at(v.venue_id, v.started_at) and coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '50 minutes' then 'closing' else 'lost' end
  where v.auto and v.confirmed_at is not null and v.left_at is null
    and (coalesce(v.last_seen_at, v.confirmed_at) < now() - interval '50 minutes'
         or now() > public._visit_stop_at(v.venue_id, v.started_at));
  get diagnostics n = row_count;
  return n;
end $function$;

create or replace function public.check_out(p_visit uuid)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); v public.visits; lt timestamptz;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid for update;
  if not found then raise exception 'unknown_visit'; end if;
  if v.left_at is not null then return jsonb_build_object('status', 'ended'); end if;
  if v.confirmed_at is null then
    update public.visits set left_at = now(), end_reason = 'checked_out' where id = p_visit;
    return jsonb_build_object('status', 'cancelled');
  end if;
  lt := case when coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '40 minutes' then now() else coalesce(v.last_seen_at, v.confirmed_at) end;
  lt := least(lt, public._visit_stop_at(v.venue_id, v.started_at));
  update public.visits set left_at = greatest(lt, v.confirmed_at), end_reason = 'checked_out' where id = p_visit;
  return jsonb_build_object('status', 'left', 'minutes', round(extract(epoch from greatest(lt, v.confirmed_at) - v.started_at) / 60));
end $function$;

create or replace function public.my_visit_tracking()
returns table(id uuid, auto boolean, left_at timestamptz, close_at timestamptz)
language sql stable security definer set search_path to '' as $function$
  select v.id, v.auto, v.left_at, public._visit_stop_at(v.venue_id, v.started_at)
  from public.visits v
  where v.user_id = (select auth.uid())
    and ((v.confirmed_at is null and v.started_at > now() - interval '6 hours') or v.expires_at > now())
$function$;

create or replace function public.set_visit_auto(p_visit uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); v public.visits;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid for update;
  if not found then raise exception 'unknown_visit'; end if;
  if v.left_at is not null then raise exception 'visit_ended'; end if;
  if p_on then
    update public.visits set auto = true, last_seen_at = coalesce(last_seen_at, now()) where id = p_visit;
  elsif v.confirmed_at is null then
    update public.visits set auto = false where id = p_visit;
  else
    update public.visits set left_at = coalesce(last_seen_at, confirmed_at), end_reason = 'stopped' where id = p_visit;
  end if;
  return jsonb_build_object('close_at', public._visit_stop_at(v.venue_id, v.started_at), 'started_at', v.started_at);
end $function$;

-- The admin note now says "an hour after"
create or replace function public._hours_alert(p_venue text, p_visit uuid, p_close timestamptz)
returns void language plpgsql security definer set search_path to '' as $function$
declare nm text; fresh boolean;
begin
  if exists (select 1 from public.hours_alerts where visit_id = p_visit) then return; end if;
  fresh := not exists (select 1 from public.hours_alerts where venue_id = p_venue and created_at > now() - interval '12 hours');
  insert into public.hours_alerts (venue_id, visit_id, close_at) values (p_venue, p_visit, p_close);
  if fresh then
    select name into nm from public.venues where id = p_venue;
    insert into public.notifications (user_id, kind, body, venue_id)
    select a.user_id, 'new_report', '🕐 Someone with automatic checking was still at ' || coalesce(nm, 'a bar') || ' an hour after its listed closing time ('
      || to_char(p_close at time zone 'Asia/Nicosia', 'HH24:MI') || '). It may stay open late, or its hours may be wrong. See Admin → Reports.', p_venue
    from public.admins a;
  end if;
end $function$;
