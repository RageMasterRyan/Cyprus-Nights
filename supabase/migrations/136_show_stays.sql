-- 136: shows only count for an automatic stay that overlaps the show.
--  * An act earns "attend" points, and a member can review the act, only when the member's stay was tracked
--    automatically and overlapped the show by at least 15 minutes (shows are taken to last 2 hours from their
--    listed start). Shows with no readable start time count for an automatic stay that night.
--  * "kept" bonus: when someone who tapped Going really attends that way, the bar and each act get 3 extra points.
--  * The award runs when the stay is confirmed and again as the app keeps seeing the member there, so arriving
--    before the show still counts once the show starts.
--  * my_visits now also returns which acts the stay covers (show_acts) and whether it was automatic.

alter table public.biz_points drop constraint if exists biz_points_reason_check;
alter table public.biz_points add constraint biz_points_reason_check check (reason = any (array['checkin','visit','review','going','attend','kept','follow','favourite','achievement','spend','adjust','grant']));
do $c$ begin
  if exists (select 1 from pg_constraint where conrelid = 'public.biz_points_held'::regclass and conname = 'biz_points_held_reason_check') then
    alter table public.biz_points_held drop constraint biz_points_held_reason_check;
    alter table public.biz_points_held add constraint biz_points_held_reason_check check (reason = any (array['checkin','visit','review','going','attend','kept','follow','favourite','achievement','spend','adjust','grant']));
  end if;
end $c$;

create or replace function public._stay_covers_show(v public.visits, e public.events) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare st timestamptz; stay_end timestamptz;
begin
  if not coalesce(v.auto, false) or v.confirmed_at is null or e.cancelled_at is not null or e.venue_id is distinct from v.venue_id then return false; end if;
  if e.event_date <> ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date then return false; end if;
  st := public._show_start(e.event_date, e.time_text);
  if st is null then return true; end if;
  stay_end := coalesce(v.left_at, v.last_seen_at, v.confirmed_at);
  return least(stay_end, st + interval '2 hours') - greatest(v.started_at, st) >= interval '15 minutes';
end $$;
revoke all on function public._stay_covers_show(public.visits, public.events) from public, anon, authenticated;

create or replace function public._award_show_attend(p_visit uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.visits; e public.events; a text; n date; kept boolean;
begin
  select * into v from public.visits where id = p_visit; if not found then return; end if;
  n := ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date;
  for e in select * from public.events where venue_id = v.venue_id and event_date = n and cancelled_at is null loop
    if not public._stay_covers_show(v, e) then continue; end if;
    kept := exists (select 1 from public.going g where g.user_id = v.user_id and g.event_id = e.id);
    foreach a in array coalesce(e.act_ids, '{}') loop
      perform public._biz_give('act', a, 2, 'attend', v.user_id || ':' || e.id, n, e.id, v.user_id);
      if kept then perform public._biz_give('act', a, 3, 'kept', v.user_id || ':' || e.id, n, e.id, v.user_id); end if;
    end loop;
    if kept then perform public._biz_give('venue', v.venue_id, 3, 'kept', v.user_id || ':' || e.id, n, e.id, v.user_id); end if;
  end loop;
end $$;
revoke all on function public._award_show_attend(uuid) from public, anon, authenticated;

create or replace function public._biz_on_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare n date := ((new.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date;
begin
  if tg_op = 'INSERT' then
    perform public._biz_give('venue', new.venue_id, 1, 'checkin', new.user_id || ':' || n, n, null, new.user_id);
  elsif old.confirmed_at is null and new.confirmed_at is not null then
    perform public._biz_give('venue', new.venue_id, 1, 'checkin', new.user_id || ':' || n, n, null, new.user_id);
    perform public._biz_give('venue', new.venue_id, 2, 'visit', new.user_id || ':' || n, n, null, new.user_id);
    perform public._award_show_attend(new.id);
  end if;
  return null;
end $$;

create or replace function public._biz_on_stay_seen() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._award_show_attend(new.id);
  return null;
end $$;
drop trigger if exists biz_on_stay_seen on public.visits;
create trigger biz_on_stay_seen after update of last_seen_at, left_at on public.visits
  for each row when (new.auto and new.confirmed_at is not null) execute function public._biz_on_stay_seen();

-- 'kept' points follow the member like 'attend' (frozen accounts, bans, undone visits)
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._hold_biz_points()'::regprocedure);
  f := replace(f, $a$('checkin','visit','attend','follow','favourite','going')$a$, $a$('checkin','visit','attend','kept','follow','favourite','going')$a$);
  if position('''kept''' in f) = 0 then raise exception '_hold_biz_points edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._vault_out(uuid)'::regprocedure);
  f := replace(f, $a$(''checkin'',''visit'',''attend'',''follow''$a$, $a$(''checkin'',''visit'',''attend'',''kept'',''follow''$a$);
  if position('''''kept''''' in f) = 0 then raise exception '_vault_out edit did not apply'; end if;
  execute f;
  f := pg_get_functiondef('public._undo_visit(uuid)'::regprocedure);
  f := replace(f, $a$b.kind = 'act' and b.reason = 'attend' and b.ref = u || ':' || e.id$a$, $a$b.reason in ('attend','kept') and b.ref = u || ':' || e.id$a$);
  if position('''kept''' in f) = 0 then raise exception '_undo_visit edit did not apply'; end if;
  execute f;
  -- reviewing an act needs an automatic stay that overlapped one of its shows that night
  f := pg_get_functiondef('public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)'::regprocedure);
  f := replace(f, $a$       and e.cancelled_at is null and e.event_date in (d, d - 1)) then raise exception 'act_not_on'; end if;$a$,
    $a$       and e.cancelled_at is null and e.event_date in (d, d - 1)) then raise exception 'act_not_on'; end if;
  if p_kind = 'act' and not exists (select 1 from public.events e where e.venue_id = v.venue_id and p_target = any(e.act_ids) and public._stay_covers_show(v, e)) then
    raise exception 'show_not_covered'; end if;$a$);
  if position('show_not_covered' in f) = 0 then raise exception 'submit_visit_review edit did not apply'; end if;
  execute f;
end $mig$;

drop function if exists public.my_visits();
create function public.my_visits()
returns table(id uuid, venue_id text, started_at timestamptz, confirmed_at timestamptz, expires_at timestamptz, venue_reviewed boolean, acts_reviewed text[], auto boolean, show_acts text[], show_acts_on text[])
language sql stable security definer set search_path = '' as $$
  select v.id, v.venue_id, v.started_at, v.confirmed_at, v.expires_at,
         exists (select 1 from public.review_authors a join public.reviews r on r.id = a.review_id where a.visit_id = v.id and r.kind = 'venue'),
         coalesce((select array_agg(r.target_id) from public.review_authors a join public.reviews r on r.id = a.review_id where a.visit_id = v.id and r.kind = 'act'), '{}'),
         coalesce(v.auto, false),
         coalesce((select array_agg(distinct x) from public.events e, unnest(e.act_ids) x where e.venue_id = v.venue_id and public._stay_covers_show(v, e)), '{}'),
         coalesce((select array_agg(distinct x) from public.events e, unnest(e.act_ids) x where e.venue_id = v.venue_id and e.cancelled_at is null
                     and e.event_date = ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date), '{}')
  from public.visits v
  where v.user_id = (select auth.uid())
    and ((v.confirmed_at is null and v.started_at > now() - interval '6 hours') or v.expires_at > now())
  order by v.started_at desc
$$;
revoke all on function public.my_visits() from public, anon;
grant execute on function public.my_visits() to authenticated;
