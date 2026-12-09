-- 031: Better owner tools.
--   * _publish returns the new show ids, so a picture and description can be added while creating a show
--   * save_series_details: one picture and description for every date of a new show
--   * edit_shows: change the title, start time or (single shows) the date; Going people and the other side are told
--   * copy_show: copy a show to more dates as one new series (one follower notification, not one per date)
--   * post_show_update: a short "tonight's update" sent to everyone Going or with the show in their calendar
--   * review_replies + reply_review: the verified owner can post one public reply under each review
--   * my_insights: week-on-week numbers for followers and Going
--   * _weekly_summaries: a Monday-morning notification (and push) to every bar and act owner

------------------------------------------------------------------ show updates
alter table public.events add column if not exists update_msg text, add column if not exists update_at timestamptz;

------------------------------------------------------------------ _publish returns the ids it added
create or replace function public._publish(p_venue text, p_acts text[], p_title text, p_time text, p_source text, p_by uuid, p_series text, p_recurrence text, p_weekday integer, p_date date)
returns jsonb language plpgsql set search_path = '' as $$
declare n_add int; n_rm int := 0; t date := public.cy_today(); src text := p_source; ids uuid[];
begin
  if (src = 'owner' and not public.owns_venue(p_venue)) or (src = 'act' and not public.owns_act(p_acts[1])) then src := 'admin'; end if;
  with ins as (
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, series_id)
    select p_venue, coalesce(p_acts, '{}'), btrim(p_title), d, btrim(p_time), src, p_by, p_series
    from (
      select p_date as d where p_recurrence = 'once'
      union all
      select g::date from generate_series(t, t + 55, interval '1 day') g
      where p_recurrence = 'weekly' and extract(dow from g)::int = p_weekday
    ) x
    returning id
  ) select count(*), coalesce(array_agg(id), '{}') into n_add, ids from ins;
  if p_recurrence = 'weekly' then
    update public.events set cancelled_at = now()
    where venue_id = p_venue and posted_by is null and cancelled_at is null and event_date >= t
      and extract(dow from event_date)::int = p_weekday
      and time_text ~* 'regular weekly slot|every |Mon, Wed and Fri';
    get diagnostics n_rm = row_count;
  end if;
  return jsonb_build_object('added', n_add, 'removed', n_rm, 'ids', to_jsonb(ids));
end $$;

------------------------------------------------------------------ picture and description for several dates at once
create or replace function public.save_series_details(p_ids uuid[], p_descr text, p_pic_url text) returns integer
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 60 then raise exception 'bad_request'; end if;
  if exists (select 1 from unnest(p_ids) x where not public._may_manage_show(x)) then raise exception 'not_allowed'; end if;
  if length(coalesce(p_descr, '')) > 600 then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'show/' || p_ids[1]) then raise exception 'bad_picture'; end if;
  update public.events set descr = nullif(btrim(coalesce(p_descr, '')), ''), pic_url = nullif(p_pic_url, '') where id = any(p_ids);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.save_series_details(uuid[],text,text) from public, anon;
grant execute on function public.save_series_details(uuid[],text,text) to authenticated;

------------------------------------------------------------------ helpers
-- The name to show for the person changing a show: the bar if they run it, otherwise their act on it
create or replace function public._show_side_name(p_event uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select v.name from public.events e join public.venues v on v.id = e.venue_id where e.id = p_event and public.can_manage_venue(e.venue_id)),
    (select a.name from public.events e join public.acts a on a.id = any(e.act_ids) where e.id = p_event and public.can_manage_act(a.id) limit 1),
    'The organiser')
$$;
revoke all on function public._show_side_name(uuid) from public, anon, authenticated;

-- Everyone who said they're Going to these shows or put them in their calendar (once each)
create or replace function public._show_audience(p_ids uuid[]) returns table (user_id uuid, event_id uuid)
language sql stable security definer set search_path = '' as $$
  select distinct on (x.user_id) x.user_id, x.event_id from (
    select g.user_id, g.event_id from public.going g where g.event_id = any(p_ids)
    union all
    select c.user_id, c.event_id from public.my_calendar c where c.event_id = any(p_ids)
  ) x join public.events e on e.id = x.event_id
  order by x.user_id, e.event_date
$$;
revoke all on function public._show_audience(uuid[]) from public, anon, authenticated;

------------------------------------------------------------------ edit shows
create or replace function public.edit_shows(p_ids uuid[], p_title text, p_time text, p_date date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); n int; e0 public.events; who text; what text; is_bar boolean;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 60 then raise exception 'bad_request'; end if;
  if p_date is not null and cardinality(p_ids) <> 1 then raise exception 'bad_request'; end if;
  if exists (select 1 from unnest(p_ids) x where not public._may_manage_show(x))
     or exists (select 1 from public.events where id = any(p_ids) and event_date < public.cy_today())
  then raise exception 'not_allowed'; end if;
  perform public._check_show(p_title, p_time, 'once', null::int, coalesce(p_date, public.cy_today()));
  select * into e0 from public.events where id = any(p_ids) order by event_date limit 1;
  who := public._show_side_name(e0.id);
  is_bar := public.can_manage_venue(e0.venue_id);
  what := concat_ws(', ',
    case when btrim(p_title) <> e0.title then 'now called “' || btrim(p_title) || '”' end,
    case when p_date is not null and p_date <> e0.event_date then 'moved to ' || to_char(p_date, 'FMDay FMDD FMMonth') end,
    case when btrim(p_time) <> coalesce(e0.time_text, '') then 'time now ' || btrim(p_time) end);
  if what is null or what = '' then return 0; end if;

  update public.events set title = btrim(p_title), time_text = btrim(p_time), event_date = coalesce(p_date, event_date)
  where id = any(p_ids);
  get diagnostics n = row_count;

  -- Reminders follow the new start time
  update public.going g set remind_at = case when r.rem > now() then r.rem end, reminded_at = case when r.rem > now() then null else g.reminded_at end
  from (select e.id, coalesce(public._show_start(e.event_date, e.time_text) - interval '1 hour', (e.event_date + time '18:00') at time zone 'Asia/Nicosia') rem
        from public.events e where e.id = any(p_ids)) r
  where g.event_id = r.id;

  -- People Going or with it in their calendar
  insert into public.notifications (user_id, body, kind, venue_id, event_id)
  select au.user_id, left(who || ' changed “' || e0.title || '” (' || to_char(coalesce(p_date, e0.event_date), 'Dy FMDD Mon') ||
           case when cardinality(p_ids) > 1 then ' and ' || (cardinality(p_ids) - 1) || ' later dates' else '' end || '): ' || what || '.', 400),
         'show_update', e0.venue_id, au.event_id
  from public._show_audience(p_ids) au
  where au.user_id <> uid or public._test_venue(e0.venue_id) or exists (select 1 from unnest(e0.act_ids) x where public._test_act(x));

  -- The other side of a shared show
  if is_bar then
    insert into public.notifications (user_id, body, kind, venue_id, act_id, event_id)
    select a.claimed_by, left(who || ' changed “' || e0.title || '”: ' || what || '.', 400), 'show_update', e0.venue_id, a.id, e0.id
    from public.acts a where a.id = any(e0.act_ids) and a.claimed_by is not null and (a.claimed_by <> uid or a.test_only or public._test_venue(e0.venue_id));
  else
    insert into public.notifications (user_id, body, kind, venue_id, event_id)
    select v.claimed_by, left(who || ' changed “' || e0.title || '” at your bar: ' || what || '.', 400), 'show_update', v.id, e0.id
    from public.venues v where v.id = e0.venue_id and v.claimed_by is not null and (v.claimed_by <> uid or v.test_only);
  end if;
  return n;
end $$;
revoke all on function public.edit_shows(uuid[],text,text,date) from public, anon;
grant execute on function public.edit_shows(uuid[],text,text,date) to authenticated;

------------------------------------------------------------------ copy a show to more dates
-- Publishes straight away when nobody else needs to confirm; otherwise sends one booking request per date.
create or replace function public.copy_show(p_event uuid, p_dates date[], p_as text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); e public.events; d date; other uuid; other_act text; vname text; aname text;
        series text := gen_random_uuid()::text; n int := 0; nreq int := 0; src text; ids uuid[] := '{}'; clean date[];
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into e from public.events where id = p_event and cancelled_at is null;
  if not found then raise exception 'unknown_show'; end if;
  if p_as = 'venue' then
    if not public.can_manage_venue(e.venue_id) then raise exception 'not_owner'; end if;
  elsif p_as = 'act' then
    if not exists (select 1 from public.acts a where a.id = any(e.act_ids) and public.can_manage_act(a.id)) then raise exception 'not_owner'; end if;
  else raise exception 'bad_request'; end if;
  select array_agg(distinct x order by x) into clean from unnest(p_dates) x where x is not null;
  if coalesce(cardinality(clean), 0) = 0 or cardinality(clean) > 20 then raise exception 'bad_request'; end if;
  foreach d in array clean loop perform public._check_show(e.title, coalesce(e.time_text, 'Time not published'), 'once', null::int, d); end loop;
  select name into vname from public.venues where id = e.venue_id;

  -- Who else must confirm?
  if p_as = 'venue' then
    select a.claimed_by, a.id, a.name into other, other_act, aname from public.acts a
    where a.id = any(e.act_ids) and a.claimed_by is not null and (a.claimed_by <> uid or a.test_only or public._test_venue(e.venue_id)) limit 1;
  else
    select a.id, a.name into other_act, aname from public.acts a where a.id = any(e.act_ids) and public.can_manage_act(a.id) limit 1;
    select v.claimed_by into other from public.venues v where v.id = e.venue_id and v.claimed_by is not null and (v.claimed_by <> uid or v.test_only);
  end if;

  if other is not null then
    foreach d in array clean loop
      insert into public.booking_requests (requested_by, from_side, act_id, venue_id, recurrence, event_date, time_text, title)
      values (uid, case when p_as = 'venue' then 'bar' else 'act' end, other_act, e.venue_id, 'once', d, coalesce(e.time_text, 'Time not published'), e.title);
      nreq := nreq + 1;
    end loop;
    perform public._notify(other, case when p_as = 'venue' then vname else aname end || ' asked you to confirm “' || e.title || '” on ' ||
      case when nreq = 1 then to_char(clean[1], 'FMDay FMDD FMMonth') else nreq || ' more dates from ' || to_char(clean[1], 'FMDD FMMonth') end || '.',
      'booking_request', e.venue_id, other_act);
    return jsonb_build_object('status', 'sent', 'requests', nreq);
  end if;

  src := case when p_as = 'venue' then (case when public.owns_venue(e.venue_id) then 'owner' else 'admin' end)
              else (case when public.owns_act(other_act) then 'act' else 'admin' end) end;
  with ins as (
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, series_id, descr, pic_url)
    select e.venue_id, e.act_ids, e.title, x, coalesce(e.time_text, 'Time not published'), src, uid, series, e.descr, null
    from unnest(clean) x
    returning id
  ) select count(*), coalesce(array_agg(id), '{}') into n, ids from ins;
  return jsonb_build_object('status', 'published', 'added', n, 'ids', to_jsonb(ids));
end $$;
revoke all on function public.copy_show(uuid,date[],text) from public, anon;
grant execute on function public.copy_show(uuid,date[],text) to authenticated;

------------------------------------------------------------------ tonight's update
create or replace function public.post_show_update(p_event uuid, p_msg text) returns integer
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); e public.events; msg text := btrim(coalesce(p_msg, '')); n int; who text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public._may_manage_show(p_event) then raise exception 'not_allowed'; end if;
  select * into e from public.events where id = p_event;
  if e.event_date < public.cy_today() then raise exception 'show_over'; end if;
  if length(msg) < 3 or length(msg) > 140 then raise exception 'bad_message'; end if;
  if e.update_at is not null and e.update_at > now() - interval '10 minutes' then raise exception 'too_soon'; end if;
  who := public._show_side_name(p_event);
  update public.events set update_msg = msg, update_at = now() where id = p_event;
  insert into public.notifications (user_id, body, kind, venue_id, event_id)
  select au.user_id, left(who || ', about “' || e.title || '” (' || to_char(e.event_date, 'Dy FMDD Mon') || '): ' || msg, 400), 'show_update', e.venue_id, p_event
  from public._show_audience(array[p_event]) au
  where au.user_id <> uid or public._test_venue(e.venue_id) or exists (select 1 from unnest(e.act_ids) x where public._test_act(x));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.post_show_update(uuid,text) from public, anon;
grant execute on function public.post_show_update(uuid,text) to authenticated;

-- Clears an update (for a mistake)
create or replace function public.clear_show_update(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._may_manage_show(p_event) then raise exception 'not_allowed'; end if;
  update public.events set update_msg = null where id = p_event;
end $$;
revoke all on function public.clear_show_update(uuid) from public, anon;
grant execute on function public.clear_show_update(uuid) to authenticated;

------------------------------------------------------------------ owner replies to reviews
create table if not exists public.review_replies (
  review_id uuid primary key references public.reviews(id) on delete cascade,
  body text not null check (length(body) between 1 and 600),
  as_name text not null,
  replied_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists review_replies_replied_by_idx on public.review_replies (replied_by);
alter table public.review_replies enable row level security;
drop policy if exists "review replies public read" on public.review_replies;
create policy "review replies public read" on public.review_replies for select to anon, authenticated using (true);
revoke insert, update, delete on public.review_replies from anon, authenticated;

create or replace function public.reply_review(p_review uuid, p_body text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); r public.reviews; nm text; txt text := btrim(coalesce(p_body, '')); fresh boolean; author uuid; test boolean;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into r from public.reviews where id = p_review;
  if not found then raise exception 'unknown_review'; end if;
  if r.kind = 'venue' and public.owns_venue(r.target_id) then
    select name, test_only into nm, test from public.venues where id = r.target_id;
  elsif r.kind = 'act' and public.owns_act(r.target_id) then
    select name, test_only into nm, test from public.acts where id = r.target_id;
  else raise exception 'not_owner'; end if;
  if txt = '' then delete from public.review_replies where review_id = p_review; return 'deleted'; end if;
  if length(txt) > 600 then raise exception 'too_long'; end if;
  fresh := not exists (select 1 from public.review_replies where review_id = p_review);
  insert into public.review_replies (review_id, body, as_name, replied_by) values (p_review, txt, nm, uid)
  on conflict (review_id) do update set body = excluded.body, as_name = excluded.as_name, replied_by = excluded.replied_by, updated_at = now();
  if fresh then
    select user_id into author from public.review_authors where review_id = p_review;
    if author is not null and (author <> uid or test) then
      insert into public.notifications (user_id, body, kind, venue_id, act_id)
      values (author, left(nm || ' replied to your review: “' || txt || '”', 400), 'review_reply',
              case when r.kind = 'venue' then r.target_id else null end, case when r.kind = 'act' then r.target_id else null end);
    end if;
  end if;
  return case when fresh then 'added' else 'updated' end;
end $$;
revoke all on function public.reply_review(uuid,text) from public, anon;
grant execute on function public.reply_review(uuid,text) to authenticated;

------------------------------------------------------------------ week-on-week numbers in the stats
do $mig$
declare def text := pg_get_functiondef('public.my_insights(text,text)'::regprocedure); old text;
begin
  old := $o$'followers_7', (select count(*) from public.follows where kind = p_kind and target_id = p_target and created_at > now() - interval '7 days'),$o$;
  if position(old in def) = 0 then raise exception 'my_insights: followers_7 line not found'; end if;
  def := replace(def, old, old || $n$
      'followers_prev', (select count(*) from public.follows where kind = p_kind and target_id = p_target and created_at > now() - interval '14 days' and created_at <= now() - interval '7 days'),
      'going_7', (select count(*) from public.going g join public.events e on e.id = g.event_id where g.created_at > now() - interval '7 days'
                    and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)),
      'going_prev', (select count(*) from public.going g join public.events e on e.id = g.event_id where g.created_at > now() - interval '14 days' and g.created_at <= now() - interval '7 days'
                    and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)),$n$);
  execute def;
end $mig$;

------------------------------------------------------------------ Monday summary
create or replace function public._weekly_summaries() returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; cnt int := 0; v7 int; vp int; f7 int; g7 int; trend text; body text;
begin
  for r in
    select 'venue' k, id, name, claimed_by from public.venues where claimed_by is not null
    union all
    select 'act', id, name, claimed_by from public.acts where claimed_by is not null
  loop
    select coalesce(sum(case when day > public.cy_today() - 7 then n end), 0), coalesce(sum(case when day <= public.cy_today() - 7 then n end), 0)
      into v7, vp from public.profile_views where kind = r.k and target_id = r.id and day > public.cy_today() - 14;
    select count(*) into f7 from public.follows where kind = r.k and target_id = r.id and created_at > now() - interval '7 days';
    select count(*) into g7 from public.going g join public.events e on e.id = g.event_id
      where g.created_at > now() - interval '7 days' and (case when r.k = 'venue' then e.venue_id = r.id else r.id = any(e.act_ids) end);
    if v7 + vp + f7 + g7 = 0 then continue; end if;
    trend := case when vp = 0 then '' when v7 = vp then ', the same as the week before'
                  when v7 > vp then ', up ' || round((v7 - vp) * 100.0 / vp) || '%' else ', down ' || round((vp - v7) * 100.0 / vp) || '%' end;
    body := 'Last week at ' || r.name || ': ' || v7 || case when v7 = 1 then ' profile view' else ' profile views' end || trend || ', '
         || f7 || case when f7 = 1 then ' new follower' else ' new followers' end || ' and '
         || g7 || case when g7 = 1 then ' person' else ' people' end || ' going to your shows.';
    delete from public.notifications where user_id = r.claimed_by and kind = 'weekly_summary' and not read
      and (case when r.k = 'venue' then venue_id = r.id else act_id = r.id end);
    insert into public.notifications (user_id, body, kind, venue_id, act_id)
    values (r.claimed_by, left(body, 400), 'weekly_summary', case when r.k = 'venue' then r.id end, case when r.k = 'act' then r.id end);
    cnt := cnt + 1;
  end loop;
  return cnt;
end $$;
revoke all on function public._weekly_summaries() from public, anon, authenticated;

select cron.unschedule('weekly-owner-summary') where exists (select 1 from cron.job where jobname = 'weekly-owner-summary');
-- 06:00 UTC on Mondays: 8am in Cyprus in winter, 9am in summer
select cron.schedule('weekly-owner-summary', '0 6 * * 1', $job$select public._weekly_summaries()$job$);

------------------------------------------------------------------ push titles and links for the new notifications
do $mig$
declare def text;
begin
  def := pg_get_functiondef('public._push_title(text)'::regprocedure);
  if position('show_update' in def) = 0 then
    def := replace(def, $o$when 'deal_ended' then 'Deal ended'$o$, $n$when 'deal_ended' then 'Deal ended'
    when 'show_update' then 'Show update'
    when 'review_reply' then 'Reply to your review'
    when 'weekly_summary' then 'Your week on Cyprus Nights'$n$);
    if position('show_update' in def) = 0 then raise exception '_push_title edit did not apply'; end if;
    execute def;
  end if;
  def := pg_get_functiondef('public._queue_push()'::regprocedure);
  if position('show_update' in def) = 0 then
    def := replace(def, $o$when n.kind in ('new_show','show_reminder') and$o$, $n$when n.kind in ('new_show','show_reminder','show_update') and$n$);
    def := replace(def, $o$when n.kind = 'new_report' then './?admin=reports'$o$, $n$when n.kind = 'new_report' then './?admin=reports'
              when n.kind in ('review_reply','weekly_summary') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('review_reply','weekly_summary') and n.act_id is not null then './?act=' || n.act_id$n$);
    if position('show_update' in def) = 0 or position('weekly_summary' in def) = 0 then raise exception '_queue_push edit did not apply'; end if;
    execute def;
  end if;
end $mig$;
