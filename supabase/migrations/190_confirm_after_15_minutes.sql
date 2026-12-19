-- 190: a stay can be confirmed (verified) 15 minutes after checking in, not 30.
-- Owner's decision (19 Dec 2026): 15 minutes of a bad experience is enough to earn a review.
-- Only confirm_visit and set_visit_reminder held the 30 minutes; everything else keys off confirmed_at.

CREATE OR REPLACE FUNCTION public.confirm_visit(p_visit uuid, p_lat double precision, p_lng double precision, p_acc double precision, p_mock boolean DEFAULT NULL::boolean, p_device text DEFAULT NULL::text)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := (select auth.uid()); v public.visits;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid;
  if not found then raise exception 'unknown_visit'; end if;
  if v.confirmed_at is not null then return v.expires_at; end if;
  if v.left_at is not null then raise exception 'checked_out'; end if;
  if exists (select 1 from public.checkin_blocks b where b.user_id = uid) then raise exception 'checkins_blocked'; end if;
  if now() < v.started_at + interval '15 minutes' then raise exception 'too_soon'; end if;
  if now() > v.started_at + interval '6 hours' then raise exception 'too_late'; end if;
  if not public._near_venue(v.venue_id, p_lat, p_lng, p_acc) then raise exception 'not_here'; end if;
  update public.visits set confirmed_at = now(), expires_at = now() + interval '7 days', last_seen_at = case when auto then now() else last_seen_at end where id = p_visit;
  perform public._visit_signal(p_visit, 'confirm', p_lat, p_lng, p_acc, p_mock, p_device);
  return now() + interval '7 days';
end $function$;

CREATE OR REPLACE FUNCTION public.set_visit_reminder(p_visit uuid)
 RETURNS timestamp with time zone
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := (select auth.uid()); v public.visits;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into v from public.visits where id = p_visit and user_id = uid;
  if not found then raise exception 'unknown_visit'; end if;
  if v.confirmed_at is not null then raise exception 'already_verified'; end if;
  if not exists (select 1 from public.push_subs where user_id = uid) and not exists (select 1 from public.app_push where user_id = uid) then raise exception 'no_device'; end if;
  insert into public.visit_reminders (visit_id, user_id, due_at) values (p_visit, uid, v.started_at + interval '15 minutes')
    on conflict (visit_id) do nothing;
  return v.started_at + interval '15 minutes';
end $function$;
