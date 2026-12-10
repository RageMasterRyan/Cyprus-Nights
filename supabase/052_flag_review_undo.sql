-- 052: Suspicious check-ins are accepted and flagged, not refused. An admin reviews each flag:
-- "Genuine" clears it; "Not genuine" undoes that one check-in completely: the visitor's points from it,
-- the stamp, any review written from it (and that review's points), anything it unlocked that no longer
-- holds (Regular, collection, challenge, achievements, mission), the points bars and acts earned from it,
-- and any challenge points the bar paid out because of it (refunded to the bar).

alter table public.visit_flags add column if not exists visit_id uuid;
alter table public.visit_flags add column if not exists started_at timestamptz;

create or replace function public.start_visit(p_venue text, p_lat double precision, p_lng double precision, p_acc double precision)
returns table(id uuid, started_at timestamptz, refused text)
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); vid uuid; st timestamptz; me public.venues; prev record; km double precision; hrs double precision;
        night date := ((now() at time zone 'Asia/Nicosia') - interval '6 hours')::date; n int; why text; detail text;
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
    if (select count(*) from public.visits v where v.user_id = uid and v.started_at > now() - interval '1 day') >= 20 then raise exception 'too_many'; end if;
    -- Impossible travel: the last check-in elsewhere was too far away to get here this quickly.
    select v.venue_id, v.started_at, ve.lat, ve.lng, ve.name into prev from public.visits v join public.venues ve on ve.id = v.venue_id
     where v.user_id = uid and v.venue_id <> p_venue and v.started_at > now() - interval '3 hours' and ve.lat is not null
     order by v.started_at desc limit 1;
    if found and me.lat is not null then
      km := 2*6371*asin(sqrt(power(sin(radians(me.lat - prev.lat)/2),2) + cos(radians(prev.lat))*cos(radians(me.lat))*power(sin(radians(me.lng - prev.lng)/2),2)));
      hrs := greatest(extract(epoch from now() - prev.started_at) / 3600.0, 1/60.0);
      if km > 5 and km / hrs > 150 then
        why := 'impossible_travel';
        detail := 'Checked in at ' || prev.name || ' ' || round(hrs * 60) || ' minutes earlier, ' || round(km::numeric, 1) || ' km away';
      end if;
    end if;
    if why is null then
      select count(distinct v.venue_id) into n from public.visits v
       where v.user_id = uid and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = night;
      if n >= 8 then why := 'night_limit'; detail := 'Bar number ' || (n + 1) || ' in one night'; end if;
    end if;
    insert into public.visits (user_id, venue_id) values (uid, p_venue) returning visits.id, visits.started_at into vid, st;
    -- Accepted, but flagged for an admin to review.
    if why is not null then
      insert into public.visit_flags (user_id, venue_id, reason, detail, visit_id, started_at) values (uid, p_venue, why, detail, vid, st);
    end if;
  end if;
  return query select vid, st, null::text;
end $$;
revoke all on function public.start_visit(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.start_visit(text, double precision, double precision, double precision) to authenticated;

-- Undo one check-in. Internal: only admin_review_flag calls it.
create or replace function public._undo_visit(p_flag uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare f public.visit_flags; u uuid; v text; n date; d date; wk date; mo date; rv record; c record; a record;
        lost int := 0; bars_refund int := 0; reviews int := 0; vname text; owner uuid; x int;
begin
  select * into f from public.visit_flags where id = p_flag;
  if not found then raise exception 'unknown_flag'; end if;
  u := f.user_id; v := f.venue_id;
  if f.started_at is null or v is null then raise exception 'cannot_undo'; end if;
  n := ((f.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date;
  d := (f.started_at at time zone 'Asia/Nicosia')::date;
  wk := date_trunc('week', n)::date; mo := public._cy_month(n);
  select name, claimed_by into vname, owner from public.venues where id = v;

  -- Reviews written from this visit, and their points (for the visitor and the bar or act).
  for rv in select r.id, r.kind, r.target_id, r.visit_date from public.reviews r join public.review_authors ra on ra.review_id = r.id
            where ra.user_id = u and r.venue_id = v and (ra.visit_id = f.visit_id or r.visit_date in (d, n)) loop
    with del as (delete from public.points_ledger where user_id = u and reason = 'review' and ref = rv.id::text returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
    if not exists (select 1 from public.reviews r2 join public.review_authors a2 on a2.review_id = r2.id
                   where a2.user_id = u and r2.kind = rv.kind and r2.target_id = rv.target_id and r2.id <> rv.id) then
      with del as (delete from public.points_ledger where user_id = u and reason = 'first_review' and ref = rv.kind || ':' || rv.target_id returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
    end if;
    with del as (delete from public.points_ledger where user_id = u and reason = 'first_review' and ref = 'show:' || rv.target_id || ':' || v || ':' || rv.visit_date returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
    delete from public.biz_points where reason = 'review' and ref = rv.id::text;
    delete from public.reviews where id = rv.id;
    reviews := reviews + 1;
  end loop;
  if reviews > 0 and exists (select 1 from public.missions where user_id = u and week = wk and venue_id = v and reviewed_at is not null) then
    update public.missions set reviewed_at = null where user_id = u and week = wk and venue_id = v;
    with del as (delete from public.points_ledger where user_id = u and reason = 'mission' and ref = 'review:' || wk returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end if;

  -- An unconfirmed visit can't be confirmed any more (after the reviews, which are linked to it).
  delete from public.visits where id = f.visit_id;
  -- The stamp and the visit points.
  delete from public.stamps where user_id = u and venue_id = v and night = n;
  with del as (delete from public.points_ledger where user_id = u and reason = 'visit' and ref = v || ':' || n returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  if not exists (select 1 from public.stamps where user_id = u and venue_id = v) then
    with del as (delete from public.points_ledger where user_id = u and reason = 'new_bar' and ref = v returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end if;
  if exists (select 1 from public.missions where user_id = u and week = wk and venue_id = v and visited_at is not null)
     and not exists (select 1 from public.stamps where user_id = u and venue_id = v and date_trunc('week', night)::date = wk) then
    update public.missions set visited_at = null where user_id = u and week = wk and venue_id = v;
    with del as (delete from public.points_ledger where user_id = u and reason = 'mission' and ref = 'visit:' || wk returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end if;
  -- Regular this month?
  if (select count(distinct night) from public.stamps where user_id = u and venue_id = v and night >= mo and night < (mo + interval '1 month')::date) < 3 then
    with del as (delete from public.points_ledger where user_id = u and reason = 'regular' and ref = v || ':' || mo returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end if;
  -- Monthly collection?
  if exists (select 1 from public.collectibles where user_id = u and month = mo)
     and (select count(distinct venue_id) from public.stamps s join public.collections co on co.month = mo
          where s.user_id = u and s.venue_id = any(co.venues) and s.night >= mo and s.night < (mo + interval '1 month')::date) < 5 then
    delete from public.collectibles where user_id = u and month = mo;
    with del as (delete from public.points_ledger where user_id = u and reason = 'collection' and ref = mo::text returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end if;
  -- Bar challenges finished thanks to this night: the bar gets its points back.
  for c in select ch.* from public.biz_challenges ch join public.challenge_done cd on cd.challenge_id = ch.id and cd.user_id = u where ch.venue_id = v loop
    if (select count(distinct night) from public.stamps where user_id = u and venue_id = v and created_at >= c.starts_at) < c.nights then
      delete from public.challenge_done where challenge_id = c.id and user_id = u;
      with del as (delete from public.points_ledger where user_id = u and reason = 'challenge' and ref = c.id::text returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
      with del as (delete from public.biz_points where kind = 'venue' and target = v and reason = 'spend' and ref = 'challenge:' || c.id || ':' || u returning amount) select coalesce(-sum(amount),0) into x from del; bars_refund := bars_refund + x;
    end if;
  end loop;
  -- Points the bar and the acts earned from this check-in.
  delete from public.biz_points where kind = 'venue' and target = v and reason in ('checkin','visit') and ref = u || ':' || n;
  delete from public.biz_points b using public.events e where b.kind = 'act' and b.reason = 'attend' and b.ref = u || ':' || e.id and e.venue_id = v and e.event_date = n;
  -- Achievements that no longer hold.
  for a in select ac.code from public.achievements ac join public._achv_progress(u) p on p.code = ac.code where ac.user_id = u and p.cur < p.target loop
    delete from public.achievements where user_id = u and code = a.code;
    with del as (delete from public.points_ledger where user_id = u and reason = 'achievement' and ref = a.code returning amount) select coalesce(sum(amount),0) into x from del; lost := lost + x;
  end loop;

  insert into public.notifications (user_id, kind, body) values (u, 'account_notice',
    'Your check-in at ' || coalesce(vname, 'a bar') || ' on ' || to_char(n, 'FMDD FMMonth') || ' was reviewed and found not to be genuine, so it has been removed'
    || case when reviews > 0 then ', along with the review you wrote from it' else '' end
    || case when lost > 0 then '. ' || lost || ' points from it were taken off your account' else '' end
    || '. If you think this is a mistake, please use Report a problem at the bottom of the page.');
  if bars_refund > 0 and owner is not null then
    insert into public.notifications (user_id, kind, body, venue_id) values (owner, 'account_notice',
      bars_refund || ' points your bar paid for a challenge have been returned, because a check-in that counted towards it was found not to be genuine.', v);
  end if;
  return jsonb_build_object('points', lost, 'reviews', reviews, 'refunded', bars_refund);
end $$;
revoke all on function public._undo_visit(uuid) from public, anon, authenticated;

create or replace function public.admin_review_flag(p_flag uuid, p_genuine boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare res jsonb := '{}';
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if not exists (select 1 from public.visit_flags where id = p_flag and resolved_at is null) then raise exception 'unknown_flag'; end if;
  if not p_genuine then res := public._undo_visit(p_flag); end if;
  update public.visit_flags set resolved_at = now(), resolution = case when p_genuine then 'genuine' else 'undone' end where id = p_flag;
  return res;
end $$;
revoke all on function public.admin_review_flag(uuid, boolean) from public, anon;
grant execute on function public.admin_review_flag(uuid, boolean) to authenticated;
