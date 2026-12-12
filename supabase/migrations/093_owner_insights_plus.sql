-- 093: More owner stats (owner-only, totals only, small groups hidden).
-- Bars: which shows bring people in, where customers go before/after, new vs returning, whether deals worked,
-- what reviews say, compared with the district, night plans. Acts: pull, best bars, fans who follow them,
-- Both: bookings (with answer time from now on), views turning into actions, and a monthly report card.

alter table public.booking_requests add column if not exists decided_at timestamptz;
create or replace function public._booking_decided() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.status = 'pending' and new.status <> 'pending' and new.decided_at is null then new.decided_at := now(); end if;
  return new;
end $$;
do $t$ begin
  if not exists (select 1 from pg_trigger where tgname = 'booking_decided' and tgrelid = 'public.booking_requests'::regclass) then
    create trigger booking_decided before update on public.booking_requests for each row execute function public._booking_decided();
  end if;
end $t$;

-- hour of the day (0-23) from a deal time like '18:00'; null means all day
create or replace function public._hr(p text) returns int language sql immutable set search_path = '' as $$
  select case when p ~ '^\d{1,2}:\d{2}' then split_part(p, ':', 1)::int end $$;

create or replace function public.owner_insights_plus(p_kind text, p_id text, p_days int) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t date := public.cy_today(); d0 date; own uuid; dist text; res jsonb := '{}'::jsonb; y0 date;
begin
  if p_kind = 'venue' then
    if not public.can_manage_venue(p_id) then raise exception 'not_allowed'; end if;
    select claimed_by, district into own, dist from public.venues where id = p_id;
  elsif p_kind = 'act' then
    if not public.can_manage_act(p_id) then raise exception 'not_allowed'; end if;
    select claimed_by into own from public.acts where id = p_id;
  else raise exception 'bad_request'; end if;
  d0 := t - greatest(7, least(coalesce(p_days, 30), 365)); y0 := t - 365;

  -- 13. Views turning into actions (both)
  res := res || jsonb_build_object('funnel', jsonb_build_object(
    'views', (select coalesce(sum(n), 0) from public.profile_views where kind = p_kind and target_id = p_id and day >= d0 and day < t),
    'follows', (select count(*) from public.follows where kind = p_kind and target_id = p_id and created_at >= d0),
    'going', (select count(*) from public.going g join public.events e on e.id = g.event_id
               where g.created_at >= d0 and g.user_id is distinct from own and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
    'stays', case when p_kind = 'venue' then (select count(*) from public.stamps where venue_id = p_id and night >= d0 and night < t and user_id is distinct from own)
                  else (select count(*) from public.stamps s join public.events e on e.venue_id = s.venue_id and e.event_date = s.night
                        where p_id = any(e.act_ids) and e.cancelled_at is null and s.night >= d0 and s.night < t and s.user_id is distinct from own) end));

  -- 12. Bookings (both)
  res := res || jsonb_build_object('bookings', (select jsonb_build_object(
      'sent', count(*) filter (where (p_kind = 'venue' and from_side = 'bar') or (p_kind = 'act' and from_side = 'act')),
      'received', count(*) filter (where (p_kind = 'venue' and from_side = 'act') or (p_kind = 'act' and from_side = 'bar')),
      'confirmed', count(*) filter (where status = 'confirmed'), 'declined', count(*) filter (where status = 'declined'),
      'pending', count(*) filter (where status = 'pending'), 'cancelled', count(*) filter (where status = 'cancelled'),
      'my_hours', round((avg(extract(epoch from decided_at - created_at) / 3600) filter (where decided_at is not null and ((p_kind = 'venue' and from_side = 'act') or (p_kind = 'act' and from_side = 'bar'))))::numeric, 1),
      'their_hours', round((avg(extract(epoch from decided_at - created_at) / 3600) filter (where decided_at is not null and ((p_kind = 'venue' and from_side = 'bar') or (p_kind = 'act' and from_side = 'act'))))::numeric, 1))
    from public.booking_requests where created_at >= d0 and (case when p_kind = 'venue' then venue_id = p_id else act_id = p_id end)));

  if p_kind = 'venue' then
    -- 1. Which shows bring people in
    res := res || jsonb_build_object('shows_effect', (
      with n as (select d::date night from generate_series(d0, t - 1, interval '1 day') d),
      st as (select night, count(distinct user_id) c from public.stamps where venue_id = p_id and night >= d0 and night < t and user_id is distinct from own group by night),
      ev as (select event_date night, bool_or(cardinality(act_ids) > 0) has_act from public.events where venue_id = p_id and cancelled_at is null and event_date >= d0 and event_date < t group by event_date)
      select jsonb_build_object(
        'act_nights', count(*) filter (where ev.has_act), 'act_avg', round(avg(coalesce(st.c, 0)) filter (where ev.has_act), 1),
        'event_nights', count(*) filter (where ev.night is not null and not ev.has_act), 'event_avg', round(avg(coalesce(st.c, 0)) filter (where ev.night is not null and not ev.has_act), 1),
        'plain_nights', count(*) filter (where ev.night is null), 'plain_avg', round(avg(coalesce(st.c, 0)) filter (where ev.night is null), 1))
      from n left join st on st.night = n.night left join ev on ev.night = n.night));
    res := res || jsonb_build_object('top_acts', coalesce((
      select jsonb_agg(x order by (x->>'stays')::numeric desc, (x->>'going')::numeric desc) from (
        select jsonb_build_object('id', a.id, 'name', a.name, 'shows', count(*),
          'stays', round(avg((select count(distinct s.user_id) from public.stamps s where s.venue_id = p_id and s.night = e.event_date and s.user_id is distinct from own)), 1),
          'going', round(avg((select count(*) from public.going g where g.event_id = e.id and g.user_id is distinct from own)), 1)) x
        from public.events e join public.acts a on a.id = any(e.act_ids)
        where e.venue_id = p_id and e.cancelled_at is null and e.event_date >= y0 and e.event_date < t group by a.id, a.name limit 12) q), '[]'));
    res := res || jsonb_build_object('top_kinds', coalesce((
      select jsonb_agg(jsonb_build_object('tag', tag, 'nights', nights, 'stays', stays) order by stays desc) from (
        select tg tag, count(distinct e.event_date) nights,
          round(avg((select count(distinct s.user_id) from public.stamps s where s.venue_id = p_id and s.night = e.event_date and s.user_id is distinct from own)), 1) stays
        from public.events e join public.acts a on a.id = any(e.act_ids) cross join lateral unnest(coalesce(a.tags, '{}')) tg
        where e.venue_id = p_id and e.cancelled_at is null and e.event_date >= y0 and e.event_date < t group by tg order by 3 desc limit 8) k), '[]'));

    -- 3. Where customers go before and after (only bars with 3 or more people)
    res := res || jsonb_build_object('flow', (
      with m as (select user_id, night, created_at from public.stamps where venue_id = p_id and night >= y0 and night < t and user_id is distinct from own),
      o as (select s.venue_id, case when s.created_at < m.created_at then 'before' else 'after' end side, s.user_id
            from m join public.stamps s on s.user_id = m.user_id and s.night = m.night and s.venue_id <> p_id)
      select jsonb_build_object(
        'people', (select count(distinct user_id) from m), 'with_other', (select count(distinct user_id) from o),
        'before', coalesce((select jsonb_agg(jsonb_build_object('id', venue_id, 'n', c) order by c desc) from (select venue_id, count(distinct user_id) c from o where side = 'before' group by venue_id having count(distinct user_id) >= 3 order by 2 desc limit 6) b), '[]'),
        'after', coalesce((select jsonb_agg(jsonb_build_object('id', venue_id, 'n', c) order by c desc) from (select venue_id, count(distinct user_id) c from o where side = 'after' group by venue_id having count(distinct user_id) >= 3 order by 2 desc limit 6) a), '[]'))));

    -- 4. New and returning
    res := res || jsonb_build_object('loyalty', (
      with f as (select user_id, min(night) f from public.stamps where venue_id = p_id and user_id is distinct from own group by user_id),
      w as (select distinct user_id from public.stamps where venue_id = p_id and night >= d0 and night < t and user_id is distinct from own),
      c as (select f.user_id, f.f from f where f.f >= t - 120 and f.f <= t - 31)
      select jsonb_build_object('people', (select count(*) from w),
        'new', (select count(*) from w join f using (user_id) where f.f >= d0), 'returning', (select count(*) from w join f using (user_id) where f.f < d0),
        'cohort', (select count(*) from c),
        'came_back', (select count(*) from c where exists (select 1 from public.stamps s where s.user_id = c.user_id and s.venue_id = p_id and s.night > c.f and s.night <= c.f + 30)))));

    -- 5. Did the deal work: verified stays per day during the deal's hours vs the same weekdays and hours in the 4 weeks before
    res := res || jsonb_build_object('deal_effect', coalesce((
      select jsonb_agg(jsonb_build_object('id', id, 'title', title, 'days', days, 'during', during, 'before', before_avg, 'used', used) order by from_date desc) from (
        select d.id, d.title, d.from_date, (least(d.to_date, t - 1) - greatest(d.from_date, d0) + 1) days,
          round((select count(*) from public.stamps s where s.venue_id = p_id and s.user_id is distinct from own and s.night between greatest(d.from_date, d0) and least(d.to_date, t - 1)
             and (public._hr(d.start_time) is null or (case when public._hr(d.end_time) > public._hr(d.start_time) then s.hour >= public._hr(d.start_time) and s.hour < public._hr(d.end_time)
                  else s.hour >= public._hr(d.start_time) or s.hour < public._hr(d.end_time) end)))::numeric / greatest(1, least(d.to_date, t - 1) - greatest(d.from_date, d0) + 1), 1) during,
          round((select count(*) from public.stamps s where s.venue_id = p_id and s.user_id is distinct from own and s.night between d.from_date - 28 and d.from_date - 1
             and extract(dow from s.night) in (select extract(dow from g) from generate_series(greatest(d.from_date, d0), least(d.to_date, t - 1), interval '1 day') g)
             and (public._hr(d.start_time) is null or (case when public._hr(d.end_time) > public._hr(d.start_time) then s.hour >= public._hr(d.start_time) and s.hour < public._hr(d.end_time)
                  else s.hour >= public._hr(d.start_time) or s.hour < public._hr(d.end_time) end)))::numeric
            / greatest(1, (select count(*) from generate_series(d.from_date - 28, d.from_date - 1, interval '1 day') g
                 where extract(dow from g) in (select extract(dow from g2) from generate_series(greatest(d.from_date, d0), least(d.to_date, t - 1), interval '1 day') g2))), 1) before_avg,
          (select count(*) from public.perk_codes pc where pc.deal_id = d.id and pc.redeemed_at is not null) used
        from public.deals d where d.venue_id = p_id and d.from_date <= t - 1 and d.to_date >= d0 order by d.from_date desc limit 10) z), '[]'));

    -- 6. What reviews say (last 12 months)
    res := res || jsonb_build_object('review_talk', jsonb_build_object(
      'count', (select count(*) from public.reviews where kind = 'venue' and target_id = p_id and created_at >= y0),
      'aspects', coalesce((select jsonb_object_agg(k, v) from (select a.key k, round(avg(a.value::numeric), 1) v from public.reviews r, jsonb_each_text(coalesce(r.aspects, '{}')) a
         where r.kind = 'venue' and r.target_id = p_id and r.created_at >= y0 and a.value ~ '^\d+(\.\d+)?$' group by a.key) q), '{}'),
      'by_day', coalesce((select jsonb_object_agg(dw, jsonb_build_object('avg', av, 'n', n)) from (select extract(dow from coalesce(visit_date, created_at::date))::int dw, round(avg(rating), 1) av, count(*) n
         from public.reviews where kind = 'venue' and target_id = p_id and created_at >= y0 and rating is not null group by 1) q), '{}'),
      'words', coalesce((select jsonb_agg(jsonb_build_object('w', w, 'n', n) order by n desc, w) from (
         select w, count(*) n from public.reviews r, regexp_split_to_table(lower(coalesce(r.body, '')), '[^a-zà-ÿ]+') w
         where r.kind = 'venue' and r.target_id = p_id and r.created_at >= y0 and length(w) >= 4
           and w not in ('this','that','with','have','were','they','there','their','them','then','than','what','when','where','which','will','would','could','should','very','just','really','also','been','from','into','only','some','such','your','about','after','again','because','before','being','here','more','most','much','other','over','same','time','well','went','came','come','back','place','night','good','great','nice','bar','pub','like','didn','dont','wasn','isnt','does','done','even','ever','every','first','get','got','going','made','make','many','next','still','sure','take','these','those','thing','things','think','though','through','until','want','while','who','whom','whose','why','you','yours','ours','theirs','our','his','her','she','him','its')
         group by w having count(*) >= 2 order by 2 desc, 1 limit 12) q), '[]')));

    -- 7. Compared with the district (bars named nowhere, averages only)
    res := res || jsonb_build_object('district', (
      with b as (select v.id from public.venues v where v.district = dist and not coalesce(v.test_only, false)),
      per as (select b.id,
        (select count(*) from public.stamps s where s.venue_id = b.id and s.night >= d0 and s.night < t) stays,
        (select avg(r.rating) from public.reviews r where r.kind = 'venue' and r.target_id = b.id and r.created_at >= y0) rating,
        (select avg((select count(*) from public.going g where g.event_id = e.id)) from public.events e where e.venue_id = b.id and e.cancelled_at is null and e.event_date >= d0 and e.event_date < t) going
        from b)
      select jsonb_build_object('name', dist, 'bars', (select count(*) from b),
        'stays_avg', (select round(avg(stays), 1) from per), 'rating_avg', (select round(avg(rating), 2) from per where rating is not null),
        'going_avg', (select round(avg(going), 1) from per where going is not null),
        'my_stays', (select count(*) from public.stamps s where s.venue_id = p_id and s.night >= d0 and s.night < t and s.user_id is distinct from own),
        'my_rating', (select round(avg(r.rating), 2) from public.reviews r where r.kind = 'venue' and r.target_id = p_id and r.created_at >= y0),
        'my_going', (select round(avg((select count(*) from public.going g where g.event_id = e.id and g.user_id is distinct from own)), 1) from public.events e where e.venue_id = p_id and e.cancelled_at is null and e.event_date >= d0 and e.event_date < t))));

    -- 8. Night plans that include the bar, and where it sits in the night
    res := res || jsonb_build_object('plans', (
      with p as (select np.id, (select min(i) from jsonb_array_elements(np.stops) with ordinality x(st, i) where st->>'bar' = p_id) pos, jsonb_array_length(np.stops) len
                 from public.night_plans np where np.created_at >= d0 and np.user_id is distinct from own and np.stops @> jsonb_build_array(jsonb_build_object('bar', p_id)))
      select jsonb_build_object('plans', count(*), 'first', count(*) filter (where pos = 1 and len > 1), 'middle', count(*) filter (where pos > 1 and pos < len),
        'last', count(*) filter (where pos = len and len > 1), 'only', count(*) filter (where len = 1)) from p));
  else
    -- 9. Pull: people going and verified stays at the act's shows vs the same bars on other nights
    res := res || jsonb_build_object('pull', (
      with my as (select e.id, e.venue_id, e.event_date from public.events e where p_id = any(e.act_ids) and e.cancelled_at is null and e.event_date >= d0 and e.event_date < t),
      per as (select my.*, (select count(*) from public.going g where g.event_id = my.id and g.user_id is distinct from own) going,
        (select count(distinct s.user_id) from public.stamps s where s.venue_id = my.venue_id and s.night = my.event_date and s.user_id is distinct from own) stays,
        (select round(count(*)::numeric / greatest(1, (t - d0) - (select count(*) from my m2 where m2.venue_id = my.venue_id)), 2)
           from public.stamps s where s.venue_id = my.venue_id and s.night >= d0 and s.night < t and not exists (select 1 from my m3 where m3.venue_id = s.venue_id and m3.event_date = s.night)) base
        from my)
      select jsonb_build_object('shows', count(*), 'going', round(avg(going), 1), 'stays', round(avg(stays), 1), 'base', round(avg(base), 1)) from per));
    -- 10. Best bars for the act (last 12 months)
    res := res || jsonb_build_object('best_bars', coalesce((
      select jsonb_agg(x order by (x->>'stays')::numeric desc, (x->>'going')::numeric desc) from (
        select jsonb_build_object('id', e.venue_id, 'shows', count(*),
          'going', round(avg((select count(*) from public.going g where g.event_id = e.id and g.user_id is distinct from own)), 1),
          'stays', round(avg((select count(distinct s.user_id) from public.stamps s where s.venue_id = e.venue_id and s.night = e.event_date and s.user_id is distinct from own)), 1),
          'rating', (select round(avg(r.rating), 1) from public.reviews r where r.kind = 'act' and r.target_id = p_id and r.venue_id = e.venue_id)) x
        from public.events e where p_id = any(e.act_ids) and e.cancelled_at is null and e.event_date >= y0 and e.event_date < t group by e.venue_id limit 12) q), '[]'));
    -- 11. Fans who follow the act around (last 12 months)
    res := res || jsonb_build_object('fans', (
      with att as (select distinct s.user_id, e.venue_id, e.event_date from public.events e join public.stamps s on s.venue_id = e.venue_id and s.night = e.event_date
                   where p_id = any(e.act_ids) and e.cancelled_at is null and e.event_date >= y0 and e.event_date < t and s.user_id is distinct from own),
      u as (select user_id, count(*) shows, count(distinct venue_id) bars from att group by user_id)
      select jsonb_build_object('people', count(*), 'repeat', count(*) filter (where shows >= 2), 'multi_bar', count(*) filter (where bars >= 2), 'super', count(*) filter (where shows >= 5)) from u));
  end if;
  return res;
end $$;
revoke all on function public.owner_insights_plus(text, text, int) from public, anon;
grant execute on function public.owner_insights_plus(text, text, int) to authenticated;

-- 14. Monthly report card for one month (owner-only)
create or replace function public.report_card(p_kind text, p_id text, p_month date) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare m0 date := date_trunc('month', p_month)::date; m1 date; p0 date; own uuid; dist text; rk int; tot int;
begin
  m1 := (m0 + interval '1 month')::date; p0 := (m0 - interval '1 month')::date;
  if p_kind = 'venue' then if not public.can_manage_venue(p_id) then raise exception 'not_allowed'; end if; select claimed_by, district into own, dist from public.venues where id = p_id;
  elsif p_kind = 'act' then if not public.can_manage_act(p_id) then raise exception 'not_allowed'; end if; select claimed_by into own from public.acts where id = p_id;
  else raise exception 'bad_request'; end if;
  select r, n into rk, tot from (select id, rank() over (order by n desc) r, count(*) over () n from public._lb_scores_raw(p_kind, 'points', m0, m1) x
     where p_kind = 'act' or exists (select 1 from public.venues v where v.id = x.id and v.district = dist)) z where id = p_id;
  return jsonb_build_object('month', m0,
    'stays', case when p_kind = 'venue' then (select count(*) from public.stamps where venue_id = p_id and night >= m0 and night < m1 and user_id is distinct from own)
             else (select count(*) from public.stamps s join public.events e on e.venue_id = s.venue_id and e.event_date = s.night where p_id = any(e.act_ids) and e.cancelled_at is null and s.night >= m0 and s.night < m1 and s.user_id is distinct from own) end,
    'stays_prev', case when p_kind = 'venue' then (select count(*) from public.stamps where venue_id = p_id and night >= p0 and night < m0 and user_id is distinct from own)
             else (select count(*) from public.stamps s join public.events e on e.venue_id = s.venue_id and e.event_date = s.night where p_id = any(e.act_ids) and e.cancelled_at is null and s.night >= p0 and s.night < m0 and s.user_id is distinct from own) end,
    'best_night', (select jsonb_build_object('night', night, 'n', c, 'show', (select title from public.events e where e.venue_id = q.venue_id and e.event_date = q.night and e.cancelled_at is null limit 1))
       from (select s.venue_id, s.night, count(distinct s.user_id) c from public.stamps s
             where s.night >= m0 and s.night < m1 and s.user_id is distinct from own
               and (case when p_kind = 'venue' then s.venue_id = p_id else exists (select 1 from public.events e where e.venue_id = s.venue_id and e.event_date = s.night and p_id = any(e.act_ids) and e.cancelled_at is null) end)
             group by 1, 2 order by 3 desc, 2 limit 1) q),
    'biggest_show', (select jsonb_build_object('title', e.title, 'date', e.event_date, 'going', (select count(*) from public.going g where g.event_id = e.id and g.user_id is distinct from own))
       from public.events e where e.cancelled_at is null and e.event_date >= m0 and e.event_date < m1 and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)
       order by (select count(*) from public.going g where g.event_id = e.id and g.user_id is distinct from own) desc, e.event_date limit 1),
    'shows', (select count(*) from public.events e where e.cancelled_at is null and e.event_date >= m0 and e.event_date < m1 and (case when p_kind = 'venue' then e.venue_id = p_id else p_id = any(e.act_ids) end)),
    'followers_new', (select count(*) from public.follows where kind = p_kind and target_id = p_id and created_at >= m0 and created_at < m1),
    'followers', (select count(*) from public.follows where kind = p_kind and target_id = p_id),
    'rating', (select round(avg(rating), 2) from public.reviews where kind = p_kind and target_id = p_id and created_at >= m0 and created_at < m1),
    'rating_prev', (select round(avg(rating), 2) from public.reviews where kind = p_kind and target_id = p_id and created_at >= p0 and created_at < m0),
    'reviews', (select count(*) from public.reviews where kind = p_kind and target_id = p_id and created_at >= m0 and created_at < m1),
    'rank', rk, 'ranked', tot, 'area', case when p_kind = 'venue' then dist else 'Cyprus' end);
end $$;
revoke all on function public.report_card(text, text, date) from public, anon;
grant execute on function public.report_card(text, text, date) to authenticated;

-- On the 1st, tell every bar and act owner their report card for last month is ready
create table if not exists public.report_card_runs (month date primary key, ran_at timestamptz not null default now());
alter table public.report_card_runs enable row level security;
create or replace function public._report_cards_notify() returns int
language plpgsql security definer set search_path = '' as $$
declare m date := (date_trunc('month', public.cy_today()) - interval '1 month')::date; n int := 0; lbl text := to_char(m, 'FMMonth');
begin
  insert into public.report_card_runs (month) values (m) on conflict do nothing;
  if not found then return 0; end if;
  insert into public.notifications (user_id, kind, body, venue_id)
    select v.claimed_by, 'report_card', '📋 ' || v.name || '’s ' || lbl || ' report card is ready: your best night, biggest show, new followers and more.', v.id
    from public.venues v where v.claimed_by is not null;
  get diagnostics n = row_count;
  insert into public.notifications (user_id, kind, body, act_id)
    select a.claimed_by, 'report_card', '📋 ' || a.name || '’s ' || lbl || ' report card is ready: your best night, biggest show, new followers and more.', a.id
    from public.acts a where a.claimed_by is not null;
  return n;
end $$;
revoke all on function public._report_cards_notify() from public, anon, authenticated;
select cron.schedule('monthly-report-cards', '27 7 1 * *', $c$select public._report_cards_notify()$c$);
