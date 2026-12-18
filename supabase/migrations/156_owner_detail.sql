-- 156: Owner dashboard drill-downs (dev note 26, 17 Dec 2026).
-- Applied as migrations 'owner_detail', 'owner_detail_v2' and 'owner_detail_v3', then patched by 157 (v4).
-- This file is the current text (v4): copy it, not an older version, when you change the function.
--   v2: the plans list has no 60-day limit and keeps taxi plans with no stops, so it always matches the Night plans tile.
--   v3: "here now" is one rule in both places it appears (the Tonight number and the tag on each check-in): tonight's
--       counted check-ins whose visit hasn't ended and either started in the last 2 hours or is still being seen by the
--       phone app (last 45 minutes). Before, the number used visits and the tag used app tracking only, so an owner could
--       see "2 people here now" and then no "Here now" tags in the list. plans also returns 'total' (the list stops at 300).
--   v4 (157_stats_periods_cyprus_midnight.sql): periods start at midnight Cyprus time for follows, favourites, going and
--       calendar adds too (x.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')), in owner_stats as well.
-- One function feeds every "tap a number to see more" page in the owner dashboard.
-- Rules (see docs/OWNER_DASHBOARD.md):
--   * Only the verified owner or an admin (can_manage_*). Anyone else gets 'not_owner'.
--   * Never returns who anyone is: no user ids, no names, no ages. Rows say WHEN and WHAT, never WHO.
--   * Counts are worked out exactly like owner_stats (same tables, same date rules), so the number on a tile
--     always matches the number at the top of its detail page.
--   * Lists are capped (400 rows); 'more' says when there were more.
-- p_what: live | checkins | stays (acts) | followers | going | deals | taps | plans
create or replace function public.owner_detail(p_kind text, p_id text, p_what text, p_days int)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := public.cy_today();
  v_night date := ((now() at time zone 'Asia/Nicosia') - interval '6 hours')::date; -- before 6am still counts as last night
  v_s0 date; v_p0 date; res jsonb; v_reason text;
begin
  if not (case p_kind when 'venue' then public.can_manage_venue(p_id) when 'act' then public.can_manage_act(p_id)
               when 'taxi' then public.can_manage_taxi(p_id) else false end) then raise exception 'not_owner'; end if;
  if coalesce(p_days, 0) not in (7, 30, 90) then raise exception 'bad_request'; end if;
  v_s0 := v_today - p_days + 1;   -- first day of the period
  v_p0 := v_s0 - p_days;          -- first day of the period before, for "up/down on before"
  v_reason := case when p_kind = 'venue' then 'visit' else 'attend' end;

  -- Tonight, for the dashboard home: people here now, check-ins and stays so far, people going to tonight's shows
  if p_what = 'live' then
    if p_kind = 'venue' then
      return jsonb_build_object('night', v_night,
        -- here now: built on tonight's counted check-ins (so the owner's own visits and held accounts are left out, as in
        -- every other number) and the same rule as the "Here now" tag in the check-ins list below
        'here', (select count(*) from public.biz_points b where b.kind = 'venue' and b.target = p_id and b.reason = 'checkin' and b.night = v_night
                   and exists (select 1 from public.visits v where v.venue_id = p_id and v.user_id::text = split_part(b.ref, ':', 1)
                                 and v.left_at is null and (v.started_at > now() - interval '2 hours'
                                                            or (v.auto and v.last_seen_at > now() - interval '45 minutes')))),
        'checkins', (select count(*) from public.biz_points b where b.kind = 'venue' and b.target = p_id and b.reason = 'checkin' and b.night = v_night),
        'stays', (select count(*) from public.biz_points b where b.kind = 'venue' and b.target = p_id and b.reason = 'visit' and b.night = v_night),
        'going', (select count(*) from public.going g join public.events e on e.id = g.event_id
                  where e.venue_id = p_id and e.event_date = v_night and e.cancelled_at is null));
    elsif p_kind = 'act' then
      return jsonb_build_object('night', v_night,
        'stays', (select count(*) from public.biz_points b where b.kind = 'act' and b.target = p_id and b.reason = 'attend' and b.night = v_night),
        'going', (select count(*) from public.going g join public.events e on e.id = g.event_id
                  where p_id = any(e.act_ids) and e.event_date = v_night and e.cancelled_at is null));
    end if;
    return '{}'::jsonb;
  end if;

  -- Every check-in at a bar: when, whether the stay was verified, how long (automatic stays only),
  -- first visit or not, and which show was on. Feeds both the Check-ins and the Verified stays pages.
  if p_what = 'checkins' then
    if p_kind <> 'venue' then raise exception 'bad_request'; end if;
    with ci as (
      select b.night, split_part(b.ref, ':', 1) u, b.created_at at_
      from public.biz_points b where b.kind = 'venue' and b.target = p_id and b.reason = 'checkin' and b.night >= v_p0),
    st as (
      select b.night, split_part(b.ref, ':', 1) u, b.created_at at_
      from public.biz_points b where b.kind = 'venue' and b.target = p_id and b.reason = 'visit' and b.night >= v_p0),
    firsts as (
      select split_part(b.ref, ':', 1) u, min(b.night) n1
      from public.biz_points b where b.kind = 'venue' and b.target = p_id and b.reason = 'checkin' group by 1),
    cur as (select * from ci where ci.night >= v_s0),
    vis as (  -- the visit behind each check-in: the verified one if there is one, else the first that night
      select distinct on (v.user_id, z.vn) v.user_id::text u, z.vn, v.started_at, v.confirmed_at, v.auto, v.left_at, v.last_seen_at
      from public.visits v cross join lateral (select ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date vn) z
      where v.venue_id = p_id and v.started_at >= ((v_s0 - 1)::timestamp at time zone 'Asia/Nicosia')
      order by v.user_id, z.vn, (v.confirmed_at is null), v.started_at),
    r as (
      select c.night, c.at_, s.at_ st_at, (s.u is not null) stayed, coalesce(vi.auto, false) auto,
        case when vi.auto and vi.confirmed_at is not null and coalesce(vi.left_at, vi.last_seen_at) is not null
             then round(extract(epoch from (coalesce(vi.left_at, vi.last_seen_at) - vi.started_at)) / 60)::int end mins,
        -- same rule as 'here' in live above (only tonight's check-ins can be here now)
        (c.night = v_night and exists (select 1 from public.visits v2 where v2.venue_id = p_id and v2.user_id::text = c.u
           and v2.left_at is null and (v2.started_at > now() - interval '2 hours'
                                       or (v2.auto and v2.last_seen_at > now() - interval '45 minutes')))) here_now,
        (f.n1 = c.night) first_visit,
        (select e.title from public.events e
          where e.venue_id = p_id and e.event_date = c.night and e.cancelled_at is null
            and c.at_ >= public._show_start(e.event_date, e.time_text) - interval '15 minutes'
            and c.at_ < public._show_start(e.event_date, e.time_text) + interval '2 hours'
          order by public._show_start(e.event_date, e.time_text) limit 1) during
      from cur c
      left join st s on s.u = c.u and s.night = c.night
      left join vis vi on vi.u = c.u and vi.vn = c.night
      left join firsts f on f.u = c.u)
    select jsonb_build_object(
      'total', (select count(*) from cur),
      'prev', (select count(*) from ci where ci.night < v_s0),
      'stays', (select count(*) from st where st.night >= v_s0),
      'stays_prev', (select count(*) from st where st.night < v_s0),
      'auto', (select count(*) from r where r.auto and r.stayed),
      'avg_mins', (select round(avg(r.mins)) from r where r.mins is not null),
      'first', (select count(*) from r where r.first_visit),
      'during', (select count(*) from r where r.during is not null),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date,
                   'n', (select count(*) from cur where cur.night = g::date),
                   's', (select count(*) from st where st.night = g::date)) order by g), '[]'::jsonb)
                from generate_series(v_s0, v_today, interval '1 day') g),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('n', q.night, 't', q.at_, 'st', q.st_at, 'ok', q.stayed, 'auto', q.auto,
                   'm', q.mins, 'here', q.here_now, 'first', q.first_visit, 'show', q.during) order by q.at_ desc), '[]'::jsonb)
               from (select * from r order by r.at_ desc limit 400) q),
      'more', (select count(*) from r) > 400) into res;
    return res;
  end if;

  -- Acts: every show in the period with its verified stays, people going, kept their word, and stay length
  if p_what = 'stays' then
    if p_kind <> 'act' then raise exception 'bad_request'; end if;
    with sh as (
      select e.id, e.title, e.event_date, e.time_text, e.venue_id from public.events e
      where p_id = any(e.act_ids) and e.cancelled_at is null and e.event_date >= v_s0 and e.event_date <= v_today),
    pts as (
      select b.event_id, b.reason, count(*) n from public.biz_points b
      where b.kind = 'act' and b.target = p_id and b.reason in ('attend', 'kept') and b.night >= v_s0 group by 1, 2)
    select jsonb_build_object(
      'total', (select count(*) from public.biz_points b where b.kind = 'act' and b.target = p_id and b.reason = 'attend' and b.night >= v_s0),
      'prev', (select count(*) from public.biz_points b where b.kind = 'act' and b.target = p_id and b.reason = 'attend' and b.night >= v_p0 and b.night < v_s0),
      'kept', (select count(*) from public.biz_points b where b.kind = 'act' and b.target = p_id and b.reason = 'kept' and b.night >= v_s0),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date,
                   'n', (select count(*) from public.biz_points b where b.kind = 'act' and b.target = p_id and b.reason = 'attend' and b.night = g::date)) order by g), '[]'::jsonb)
                from generate_series(v_s0, v_today, interval '1 day') g),
      'shows', (select coalesce(jsonb_agg(jsonb_build_object('id', s2.id, 'title', s2.title, 'date', s2.event_date, 'time', s2.time_text,
                   'bar', coalesce(ve.name, s2.venue_id), 'bar_id', s2.venue_id,
                   'stays', coalesce((select pts.n from pts where pts.event_id = s2.id and pts.reason = 'attend'), 0),
                   'kept', coalesce((select pts.n from pts where pts.event_id = s2.id and pts.reason = 'kept'), 0),
                   'going', (select count(*) from public.going g where g.event_id = s2.id),
                   'avg_mins', (select round(avg(extract(epoch from (coalesce(v.left_at, v.last_seen_at) - v.started_at)) / 60))
                                from public.visits v join public.events e on e.id = s2.id
                                where v.venue_id = s2.venue_id and v.auto and v.confirmed_at is not null
                                  and coalesce(v.left_at, v.last_seen_at) is not null
                                  and v.user_id is distinct from (select a.claimed_by from public.acts a where a.id = p_id)
                                  and ((v.started_at at time zone 'Asia/Nicosia') - interval '6 hours')::date = s2.event_date
                                  and public._stay_covers_show(v, e))) order by s2.event_date desc), '[]'::jsonb)
                from (select * from sh order by sh.event_date desc limit 300) s2 left join public.venues ve on ve.id = s2.venue_id)) into res;
    return res;
  end if;

  -- Followers and favourites: when people followed, how many of them came in, and how many are going to your next shows
  if p_what = 'followers' then
    if p_kind not in ('venue', 'act') then raise exception 'bad_request'; end if;
    select jsonb_build_object(
      'total', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id),
      'new', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id and f.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')),
      'prev', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id and f.created_at >= (v_p0::timestamp at time zone 'Asia/Nicosia') and f.created_at < (v_s0::timestamp at time zone 'Asia/Nicosia')),
      'rows', (select coalesce(jsonb_agg(q.created_at order by q.created_at desc), '[]'::jsonb)
               from (select f.created_at from public.follows f where f.kind = p_kind and f.target_id = p_id and f.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')
                     order by f.created_at desc limit 400) q),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date,
                   'n', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id
                           and (f.created_at at time zone 'Asia/Nicosia')::date = g::date)) order by g), '[]'::jsonb)
                from generate_series(v_s0, v_today, interval '1 day') g),
      'came', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id and exists (
                 select 1 from public.biz_points b where b.kind = p_kind and b.target = p_id and b.reason = v_reason
                   and b.night >= v_s0 and split_part(b.ref, ':', 1) = f.user_id::text)),
      'going_next', (select count(distinct g.user_id) from public.going g join public.events e on e.id = g.event_id
                     join public.follows f on f.user_id = g.user_id and f.kind = p_kind and f.target_id = p_id
                     where e.event_date >= v_today and e.cancelled_at is null
                       and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
      'fav_total', (select count(*) from public.favourites f where f.kind = p_kind and f.target_id = p_id),
      'fav_new', (select count(*) from public.favourites f where f.kind = p_kind and f.target_id = p_id and f.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')),
      'fav_rows', (select coalesce(jsonb_agg(q.created_at order by q.created_at desc), '[]'::jsonb)
                   from (select f.created_at from public.favourites f where f.kind = p_kind and f.target_id = p_id and f.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')
                         order by f.created_at desc limit 400) q)) into res;
    return res;
  end if;

  -- Going and calendars, show by show, and whether the people who said they were going turned up
  if p_what = 'going' then
    if p_kind not in ('venue', 'act') then raise exception 'bad_request'; end if;
    with sh as (
      select e.id, e.title, e.event_date, e.time_text, e.venue_id from public.events e
      where e.cancelled_at is null and e.event_date >= v_s0 and e.event_date <= v_today + 30
        and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
    gs as (select g.event_id, count(*) n, count(*) filter (where g.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')) n_new
           from public.going g join sh on sh.id = g.event_id group by 1),
    cs as (select c.event_id, count(*) n from public.my_calendar c join sh on sh.id = c.event_id group by 1),
    tu as (
      select g.event_id, count(*) n from public.going g join sh on sh.id = g.event_id
      where sh.event_date < v_today and exists (
        select 1 from public.biz_points b where b.kind = p_kind and b.target = p_id and b.reason = v_reason
          and b.ref = case when p_kind = 'venue' then g.user_id::text || ':' || sh.event_date::text else g.user_id::text || ':' || sh.id::text end)
      group by 1)
    select jsonb_build_object(
      'total', (select count(*) from public.going g join public.events e on e.id = g.event_id where g.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')
                  and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
      'prev', (select count(*) from public.going g join public.events e on e.id = g.event_id where g.created_at >= (v_p0::timestamp at time zone 'Asia/Nicosia') and g.created_at < (v_s0::timestamp at time zone 'Asia/Nicosia')
                  and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
      'cal', (select count(*) from public.my_calendar c join public.events e on e.id = c.event_id where c.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')
                  and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
      'shows', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'title', q.title, 'date', q.event_date, 'time', q.time_text,
                   'bar', case when p_kind = 'act' then (select ve.name from public.venues ve where ve.id = q.venue_id) end,
                   'going', q.going, 'new', q.n_new, 'cal', q.cal, 'came', q.came) order by q.event_date desc), '[]'::jsonb)
                from (select sh.*, coalesce(gs.n, 0) going, coalesce(gs.n_new, 0) n_new, coalesce(cs.n, 0) cal,
                             case when sh.event_date < v_today then coalesce(tu.n, 0) end came
                      from sh left join gs on gs.event_id = sh.id left join cs on cs.event_id = sh.id left join tu on tu.event_id = sh.id
                      where coalesce(gs.n, 0) + coalesce(cs.n, 0) > 0 or sh.event_date <= v_today + 7
                      order by sh.event_date desc limit 300) q)) into res;
    return res;
  end if;

  -- Deals: every deal with codes given and used, and each redemption (when and which deal, never who)
  if p_what = 'deals' then
    if p_kind <> 'venue' then raise exception 'bad_request'; end if;
    with pc as (
      select c.deal_id, c.created_at, c.redeemed_at, d.title from public.perk_codes c join public.deals d on d.id = c.deal_id where d.venue_id = p_id)
    select jsonb_build_object(
      'used', (select count(*) from pc where (pc.redeemed_at at time zone 'Asia/Nicosia')::date >= v_s0),
      'prev', (select count(*) from pc where (pc.redeemed_at at time zone 'Asia/Nicosia')::date >= v_p0 and (pc.redeemed_at at time zone 'Asia/Nicosia')::date < v_s0),
      'given', (select count(*) from pc where (pc.created_at at time zone 'Asia/Nicosia')::date >= v_s0),
      'deals', (select coalesce(jsonb_agg(jsonb_build_object('title', d.title, 'from', d.from_date, 'to', d.to_date, 'regulars', d.regulars_only,
                   'start', d.start_time, 'end', d.end_time,
                   'given', (select count(*) from pc where pc.deal_id = d.id),
                   'used', (select count(*) from pc where pc.deal_id = d.id and pc.redeemed_at is not null),
                   'used_p', (select count(*) from pc where pc.deal_id = d.id and (pc.redeemed_at at time zone 'Asia/Nicosia')::date >= v_s0))
                 order by d.to_date desc, d.title), '[]'::jsonb)
                from public.deals d where d.venue_id = p_id and (d.to_date >= v_s0 or exists (select 1 from pc where pc.deal_id = d.id and pc.created_at >= (v_s0::timestamp at time zone 'Asia/Nicosia')))),
      'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', g::date,
                   'n', (select count(*) from pc where (pc.redeemed_at at time zone 'Asia/Nicosia')::date = g::date)) order by g), '[]'::jsonb)
                from generate_series(v_s0, v_today, interval '1 day') g),
      'rows', (select coalesce(jsonb_agg(jsonb_build_object('t', q.redeemed_at, 'deal', q.title) order by q.redeemed_at desc), '[]'::jsonb)
               from (select pc.redeemed_at, pc.title from pc where (pc.redeemed_at at time zone 'Asia/Nicosia')::date >= v_s0
                     order by pc.redeemed_at desc limit 400) q)) into res;
    return res;
  end if;

  -- Taps on the page's own buttons, day by day
  if p_what = 'taps' then
    return jsonb_build_object('rows', (select coalesce(jsonb_agg(jsonb_build_object('day', ps.day, 'a', substr(ps.metric, 5), 'n', ps.n)
                                  order by ps.day desc, ps.metric), '[]'::jsonb)
                               from public.profile_stats ps where ps.kind = p_kind and ps.target_id = p_id and ps.day >= v_s0 and ps.metric like 'tap:%'));
  end if;

  -- Night plans coming up that include you: date, the planned time at your place, where you sit in the night, how many people
  if p_what = 'plans' then
    with st as (
      select p.id, p.plan_date, p.taxi_id, x.ord::int ord, jsonb_array_length(coalesce(p.stops, '[]'::jsonb)) nstops, x.val->>'time' t, x.val->>'bar' bar, x.val->>'ev' ev
      -- left join: a plan with a taxi but no stops yet still counts for the taxi (my_insights counts it too)
      from public.night_plans p left join lateral jsonb_array_elements(coalesce(p.stops, '[]'::jsonb)) with ordinality x(val, ord) on true
      -- no upper date limit: the tile (my_insights.plans) counts every future plan, so this list must too
      where p.plan_date >= v_today),
    here as (
      select distinct on (st.id) st.* from st
      where (p_kind = 'venue' and st.bar = p_id)
         or (p_kind = 'act' and exists (select 1 from public.events e where e.id::text = st.ev and p_id = any(e.act_ids)))
         or (p_kind = 'taxi' and st.taxi_id = p_id)
      order by st.id, st.ord)
    select jsonb_build_object('total', (select count(*) from here), 'rows', (select coalesce(jsonb_agg(jsonb_build_object('date', h.plan_date,
          'time', case when p_kind = 'taxi' then null else h.t end, 'pos', h.ord, 'of', h.nstops,
          'people', 1 + (select count(*) from public.plan_members m where m.plan_id = h.id),
          'show', case when p_kind = 'act' then (select e.title from public.events e where e.id::text = h.ev) end,
          'bar', case when p_kind = 'act' then (select ve.name from public.venues ve where ve.id = h.bar) end) order by h.plan_date, h.t), '[]'::jsonb)
        from (select * from here order by here.plan_date limit 300) h)) into res;
    return res;
  end if;

  raise exception 'bad_request';
end $$;

revoke all on function public.owner_detail(text, text, text, int) from public, anon;
grant execute on function public.owner_detail(text, text, text, int) to authenticated;
