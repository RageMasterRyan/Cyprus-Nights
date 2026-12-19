-- 189: check-in range and checking out (owner, 19 Dec 2026: "I'm able to check in from too far away, the range for
-- check in needs to be made smaller (confirming they are still there doesn't need to be as strict) and there needs
-- to be a button to check out if you want to leave early").
-- WHY: a real check-in was accepted 92 m from a café's pin with the phone accurate to 13 m. In Kato Paphos and
-- other strips, bars sit 20-60 m apart, so the old 150 m (+ up to 100 m of phone error) let people check in next door.
--  * Checking in: within 40 m of the pin, plus the phone's own error up to 40 m (so 80 m at most), and a reading
--    rougher than 100 m is refused ("poor_accuracy"). Owners can still move their pin if it's in the wrong spot.
--  * Staying (Confirm after 30 minutes, and the automatic checks while you stay): looser, 200 m plus error up to
--    150 m, because indoors GPS drifts and people step outside to smoke or take a call; that shouldn't end a stay.
--  * check_out(visit): ends a check-in on purpose. Before it's confirmed it simply stops (no verified stay, no
--    points); after it's confirmed (automatic checking) the stay ends now, so the review shows the real length.

create or replace function public._near_venue_m(p_venue text, p_lat double precision, p_lng double precision, p_acc double precision, p_base int, p_acc_cap int)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select coalesce((select 2*6371000*asin(sqrt(power(sin(radians(v.lat - p_lat)/2),2) + cos(radians(p_lat))*cos(radians(v.lat))*power(sin(radians(v.lng - p_lng)/2),2)))
                   <= p_base + least(greatest(coalesce(p_acc,0),0), p_acc_cap)
                   from public.venues v where v.id = p_venue and v.lat is not null and v.lng is not null), false)
$function$;
-- used by confirm_visit and visit_ping: the "still here" check
create or replace function public._near_venue(p_venue text, p_lat double precision, p_lng double precision, p_acc double precision)
 returns boolean language sql stable security definer set search_path to ''
as $function$ select public._near_venue_m(p_venue, p_lat, p_lng, p_acc, 200, 150) $function$;

do $m$ declare d text; begin
  d := pg_get_functiondef('public.start_visit(text,double precision,double precision,double precision,boolean,text)'::regprocedure);
  d := replace(d, 'if p_acc is not null and p_acc > 250 then raise exception ''poor_accuracy''; end if;', 'if p_acc is not null and p_acc > 100 then raise exception ''poor_accuracy''; end if;');
  d := replace(d, 'if not public._near_venue(p_venue, p_lat, p_lng, p_acc) then', 'if not public._near_venue_m(p_venue, p_lat, p_lng, p_acc, 40, 40) then');
  d := replace(d, 'and v.confirmed_at is null and v.started_at > now() - interval ''6 hours'';', 'and v.confirmed_at is null and v.left_at is null and v.started_at > now() - interval ''6 hours'';');
  execute d;
  d := pg_get_functiondef('public.confirm_visit(uuid,double precision,double precision,double precision,boolean,text)'::regprocedure);
  d := replace(d, 'if v.confirmed_at is not null then return v.expires_at; end if;', 'if v.confirmed_at is not null then return v.expires_at; end if;
  if v.left_at is not null then raise exception ''checked_out''; end if;');
  execute d;
  d := pg_get_functiondef('public.my_visits()'::regprocedure);
  d := replace(d, 'and ((v.confirmed_at is null and v.started_at > now() - interval ''6 hours'')', 'and ((v.confirmed_at is null and v.left_at is null and v.started_at > now() - interval ''6 hours'')');
  execute d;
end $m$;

create or replace function public.check_out(p_visit uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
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
  -- a verified stay being tracked: it ends now if we heard from the phone recently, otherwise when we last did
  lt := case when coalesce(v.last_seen_at, v.confirmed_at) > now() - interval '40 minutes' then now() else coalesce(v.last_seen_at, v.confirmed_at) end;
  lt := least(lt, public._visit_close_at(v.venue_id, v.started_at));
  update public.visits set left_at = greatest(lt, v.confirmed_at), end_reason = 'checked_out' where id = p_visit;
  return jsonb_build_object('status', 'left', 'minutes', round(extract(epoch from greatest(lt, v.confirmed_at) - v.started_at) / 60));
end $function$;
revoke all on function public.check_out(uuid) from public, anon;
grant execute on function public.check_out(uuid) to authenticated;
