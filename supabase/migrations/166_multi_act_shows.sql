-- Shows with more than one act.
-- events.act_ids was already an array; this adds the way to post one.
-- Rule kept from before: an act that has claimed its profile (and isn't run by the person posting)
-- must confirm before it appears on a show. Unclaimed acts are added straight away.
--   * owner_post_show / act_post_show take p_more: the other acts on the bill (max 5 more).
--   * Once the show is published, _add_acts puts the free acts on it and sends each claimed act
--     a "join this show" request (booking_requests.join_series = the show's series id).
--   * If the show itself waits for a confirmation, the other acts are kept in extra_acts and are
--     added (or asked) when it is confirmed, in respond_booking.

alter table public.booking_requests
  add column if not exists extra_acts text[] not null default '{}',
  add column if not exists join_series text;

create or replace function public._add_acts(p_series text, p_venue text, p_acts text[], p_by uuid, p_title text, p_time text, p_rec text, p_wd int, p_date date)
returns int language plpgsql security definer set search_path to '' as $$
declare a text; ao uuid; vname text; n int := 0; ok boolean;
begin
  select name into vname from public.venues where id = p_venue;
  foreach a in array coalesce((select array_agg(distinct x) from unnest(p_acts) x where x is not null and x <> ''), '{}') loop
    select claimed_by, true into ao, ok from public.acts where id = a;
    if not coalesce(ok, false) then continue; end if;
    if ao is null or (ao = p_by and not (public._test_venue(p_venue) or public._test_act(a))) then
      update public.events set act_ids = array_append(coalesce(act_ids, '{}'), a)
        where series_id = p_series and venue_id = p_venue and not (a = any(coalesce(act_ids, '{}')));
    elsif not exists (select 1 from public.booking_requests where join_series = p_series and act_id = a and status = 'pending') then
      insert into public.booking_requests (requested_by, from_side, act_id, venue_id, recurrence, weekday, event_date, time_text, title, join_series)
      values (p_by, 'bar', a, p_venue, p_rec, case when p_rec = 'weekly' then p_wd end, case when p_rec = 'once' then p_date end, btrim(p_time), btrim(p_title), p_series);
      perform public._notify(ao, vname || ' asked you to join “' || btrim(p_title) || '” (' || public._when_text(p_rec, p_wd, p_date) || ') alongside other acts.', 'booking_request', p_venue, a);
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public._add_acts(text, text, text[], uuid, text, text, text, int, date) from public, anon, authenticated;

drop function if exists public.owner_post_show(text, text, text, text, text, integer, date);
create function public.owner_post_show(p_venue text, p_act text, p_title text, p_time text, p_recurrence text, p_weekday integer, p_date date, p_more text[] default '{}')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); a_owner uuid; vname text; rid uuid; res jsonb; ser text; more text[];
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  perform public._check_show(p_title, p_time, p_recurrence, p_weekday, p_date);
  more := coalesce((select array_agg(distinct x) from unnest(coalesce(p_more, '{}')) x where x is not null and x <> '' and x is distinct from p_act), '{}');
  if cardinality(more) > 5 then raise exception 'too_many_acts'; end if;
  if exists (select 1 from unnest(more) x where not exists (select 1 from public.acts a where a.id = x)) then raise exception 'unknown_act'; end if;
  if p_act is null and cardinality(more) > 0 then p_act := more[1]; more := more[2:]; end if;
  select name into vname from public.venues where id = p_venue;
  if p_act is not null then
    select claimed_by into a_owner from public.acts where id = p_act;
    if not found then raise exception 'unknown_act'; end if;
  end if;
  if a_owner is not null and (a_owner <> uid or public._test_venue(p_venue) or public._test_act(p_act)) then
    insert into public.booking_requests (requested_by, from_side, act_id, venue_id, recurrence, weekday, event_date, time_text, title, extra_acts)
    values (uid, 'bar', p_act, p_venue, p_recurrence, case when p_recurrence='weekly' then p_weekday end,
            case when p_recurrence='once' then p_date end, btrim(p_time), btrim(p_title), more)
    returning id into rid;
    perform public._notify(a_owner, vname || ' asked you to confirm “' || btrim(p_title) || '” (' || public._when_text(p_recurrence, p_weekday, p_date) || ').', 'booking_request', p_venue, p_act);
    return jsonb_build_object('status', 'sent', 'id', rid);
  end if;
  ser := gen_random_uuid()::text;
  res := public._publish(p_venue, case when p_act is null then '{}'::text[] else array[p_act] end, p_title, p_time,
    'owner', uid, ser, p_recurrence, p_weekday, p_date);
  return res || jsonb_build_object('status', 'published', 'asked', public._add_acts(ser, p_venue, more, uid, p_title, p_time, p_recurrence, p_weekday, p_date));
end $$;
revoke all on function public.owner_post_show(text, text, text, text, text, integer, date, text[]) from public, anon;
grant execute on function public.owner_post_show(text, text, text, text, text, integer, date, text[]) to authenticated;

drop function if exists public.act_post_show(text, text, text, text, text, text, integer, date);
create function public.act_post_show(p_act text, p_venue text, p_venue_name text, p_title text, p_time text, p_recurrence text, p_weekday integer, p_date date, p_more text[] default '{}')
returns jsonb language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); v_owner uuid; aname text; rid uuid; res jsonb; found_v boolean; more text[]; direct boolean;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_act(p_act) then raise exception 'not_owner'; end if;
  perform public._check_show(p_title, p_time, p_recurrence, p_weekday, p_date);
  more := coalesce((select array_agg(distinct x) from unnest(coalesce(p_more, '{}')) x where x is not null and x <> '' and x <> p_act), '{}');
  if cardinality(more) > 5 then raise exception 'too_many_acts'; end if;
  if exists (select 1 from unnest(more) x where not exists (select 1 from public.acts a where a.id = x)) then raise exception 'unknown_act'; end if;
  select name into aname from public.acts where id = p_act;
  if p_venue is null then
    if coalesce(btrim(p_venue_name), '') = '' or length(p_venue_name) > 100 then raise exception 'bad_venue'; end if;
    insert into public.booking_requests (requested_by, from_side, act_id, venue_name_text, recurrence, weekday, event_date, time_text, title, status, extra_acts)
    values (uid, 'act', p_act, btrim(p_venue_name), p_recurrence, case when p_recurrence='weekly' then p_weekday end,
            case when p_recurrence='once' then p_date end, btrim(p_time), btrim(p_title), 'unlisted', more)
    returning id into rid;
    return jsonb_build_object('status', 'unlisted', 'id', rid);
  end if;
  select claimed_by, true into v_owner, found_v from public.venues where id = p_venue;
  if not coalesce(found_v, false) then raise exception 'unknown_venue'; end if;
  direct := v_owner is null or (v_owner = uid and not (public._test_venue(p_venue) or public._test_act(p_act)));
  insert into public.booking_requests (requested_by, from_side, act_id, venue_id, recurrence, weekday, event_date, time_text, title, status, auto, extra_acts)
  values (uid, 'act', p_act, p_venue, p_recurrence, case when p_recurrence='weekly' then p_weekday end,
          case when p_recurrence='once' then p_date end, btrim(p_time), btrim(p_title),
          case when direct then 'confirmed' else 'pending' end, direct, more)
  returning id into rid;
  if direct then
    res := public._publish(p_venue, array[p_act], p_title, p_time, 'act', uid, rid::text, p_recurrence, p_weekday, p_date);
    return res || jsonb_build_object('status', 'published', 'id', rid, 'asked', public._add_acts(rid::text, p_venue, more, uid, p_title, p_time, p_recurrence, p_weekday, p_date));
  end if;
  perform public._notify(v_owner, aname || ' sent you a show to confirm: “' || btrim(p_title) || '” (' || public._when_text(p_recurrence, p_weekday, p_date) || ').', 'booking_request', p_venue, p_act);
  return jsonb_build_object('status', 'sent', 'id', rid);
end $$;
revoke all on function public.act_post_show(text, text, text, text, text, text, integer, date, text[]) from public, anon;
grant execute on function public.act_post_show(text, text, text, text, text, text, integer, date, text[]) to authenticated;

create or replace function public.respond_booking(p_id uuid, p_accept boolean)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare uid uuid := (select auth.uid()); r public.booking_requests; who text; res jsonb := '{}'::jsonb; n int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into r from public.booking_requests where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if not ((r.from_side = 'act' and r.venue_id is not null and public.can_manage_venue(r.venue_id))
       or (r.from_side = 'bar' and public.can_manage_act(r.act_id))) then raise exception 'not_allowed'; end if;
  if r.status <> 'pending' then raise exception 'already_answered'; end if;
  if r.from_side = 'act' then select name into who from public.venues where id = r.venue_id;
  else select name into who from public.acts where id = r.act_id; end if;
  if p_accept then
    if r.recurrence = 'once' and r.event_date < public.cy_today() then raise exception 'too_late'; end if;
    if r.join_series is not null then
      -- joining a show that is already public: add the act to its upcoming dates
      update public.events set act_ids = array_append(coalesce(act_ids, '{}'), r.act_id)
        where series_id = r.join_series and venue_id = r.venue_id and cancelled_at is null and event_date >= public.cy_today()
          and not (r.act_id = any(coalesce(act_ids, '{}')));
      get diagnostics n = row_count;
      if n = 0 and not exists (select 1 from public.events where series_id = r.join_series and cancelled_at is null and event_date >= public.cy_today()) then
        raise exception 'too_late'; end if;
      res := jsonb_build_object('added', 0, 'joined', n);
    else
      res := public._publish(r.venue_id, array[r.act_id], r.title, r.time_text,
        case when r.from_side = 'act' then 'act_confirmed' else 'bar_confirmed' end,
        uid, r.id::text, r.recurrence, r.weekday, r.event_date);
      if cardinality(r.extra_acts) > 0 then
        perform public._add_acts(r.id::text, r.venue_id, r.extra_acts, r.requested_by, r.title, r.time_text, r.recurrence, r.weekday, r.event_date);
      end if;
    end if;
    update public.booking_requests set status = 'confirmed' where id = r.id;
    perform public._notify(r.requested_by, who || case when r.join_series is not null then ' joined “' || r.title || '” (' || public._when_text(r.recurrence, r.weekday, r.event_date) || ').'
      else ' confirmed “' || r.title || '” (' || public._when_text(r.recurrence, r.weekday, r.event_date) || '). It is now on the public schedule.' end, 'booking_reply', r.venue_id, r.act_id);
  else
    update public.booking_requests set status = 'declined' where id = r.id;
    perform public._notify(r.requested_by, who || ' declined “' || r.title || '” (' || public._when_text(r.recurrence, r.weekday, r.event_date) || ').', 'booking_reply', r.venue_id, r.act_id);
  end if;
  return res || jsonb_build_object('status', case when p_accept then 'confirmed' else 'declined' end);
end $$;
