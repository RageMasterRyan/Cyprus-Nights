-- 204: a stay the server ended as "lost" (no check for 50 minutes) carries on if the phone checks in again from the bar.
-- WHY: on 20 Dec 2026 the owner's 4-hour stay at the Meeting bar was cut at 3 h 7 min. The phone sent no location for
-- 50 minutes while sitting still (fixed in the app: distanceFilter 0), so _end_lost_visits ended it. If the phone had
-- checked again from the bar, the visit was already closed and tracking stopped. Now a check from the bar within
-- 2 hours of the last one, before closing time, reopens the stay: the person was there at both ends of the gap.
-- Only stays ended as 'lost' reopen; stays ended because the person left or the bar closed stay ended.
create or replace function public.visit_ping(p_visit uuid, p_lat double precision, p_lng double precision, p_acc double precision, p_mock boolean default null, p_device text default null)
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare uid uuid := (select auth.uid()); v public.visits; ca timestamptz; near boolean; lt timestamptz; st text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid for update;
  if not found then raise exception 'unknown_visit'; end if;
  ca := public._visit_close_at(v.venue_id, v.started_at);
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
    return jsonb_build_object('status', 'here', 'close_at', ca, 'minutes', round(extract(epoch from now() - v.started_at) / 60));
  end if;
  if near then lt := ca; st := 'closing'; perform public._hours_alert(v.venue_id, v.id, ca);
  else lt := case when coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '40 minutes' then now() else coalesce(v.last_seen_at, v.confirmed_at) end;
       lt := least(lt, ca); st := 'left'; end if;
  update public.visits set left_at = greatest(lt, v.confirmed_at), end_reason = st where id = p_visit;
  return jsonb_build_object('status', case when st = 'closing' then 'closed' else 'left' end, 'close_at', ca,
    'minutes', round(extract(epoch from greatest(lt, v.confirmed_at) - v.started_at) / 60));
end $function$;
