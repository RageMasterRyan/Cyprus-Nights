-- 264: whoever saved a show hears of it when it moves, and their reminder moves along.
--
-- Until now only a change made in the app (edit_shows) or an answer to "Same show, two dates" told anyone. When Muse, a bar's own website or a
-- league moved a show, the list changed quietly: the people who had it under "Going" or "My calendar" weren't told, and the reminder kept its
-- old time.
--
-- It now happens in one place, a trigger on events, so a new way for shows to come in needs nothing extra:
--   * another day, start or place: everyone with the show on their list gets a "Show update", and their reminder is set again;
--   * two copies joined into one: people who had only the copy that went are told if the one that stays has another day, start or place;
--   * a match whose kick-off moves takes the bars' showings along (they used to keep the old day and time);
--   * a one-off show that the bar's own website moves to another day moves here too. It used to be listed a second time, and the people who had
--     saved the old date ended up with "Cancelled".
--
-- Nobody is told when only a name or text changes, when a start just isn't published any more (the last one known is still the best guess),
-- when the show is over, or when two listings of one place are merged. For a data fix nobody should hear about, run
-- select set_config('cn.quiet_shows', '1', true) first, in the same transaction; the reminders still follow.

-- Is it one place? Yes, too, when two listings of it are being merged, or have been.
create or replace function public._one_place(a text, b text)
 returns boolean
 language sql
 stable security definer
 set search_path to ''
as $function$
  select a = b or exists (select 1 from public.moved_profiles m where m.kind = 'venue' and ((m.old_id = a and m.new_id = b) or (m.old_id = b and m.new_id = a)))
$function$;

-- What someone who saved the show reads. "Now on Sunday, not Saturday" is true for a show that moved and for a listing that had it wrong.
-- Null: nothing changed that they'd need to know.
create or replace function public._move_text(p_was public.events, p_now public.events)
 returns text
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  t0 text := to_char(public._show_start(p_was.event_date, p_was.time_text) at time zone 'Asia/Nicosia', 'HH24:MI');
  t1 text := to_char(public._show_start(p_now.event_date, p_now.time_text) at time zone 'Asia/Nicosia', 'HH24:MI');
  d0 text := to_char(p_was.event_date, 'FMDay FMDD FMMonth'); d1 text := to_char(p_now.event_date, 'FMDay FMDD FMMonth');
  v0 text := (select v.name from public.venues v where v.id = p_was.venue_id); v1 text := (select v.name from public.venues v where v.id = p_now.venue_id);
  nm text := '“' || regexp_replace(p_now.title, '^Showing: ', '') || '”';
  is_ text := case when p_now.event_date < public.cy_night() then ' was ' else ' is now ' end;
  retimed boolean := t1 is not null and t1 is distinct from t0;
  a0 text := case when retimed and t0 is not null then ' at ' || t0 else '' end;  -- the times are only worth a word when the start has changed too
  a1 text := case when retimed then ' at ' || t1 else '' end;
begin
  if v0 is not null and v1 is not null and not public._one_place(p_was.venue_id, p_now.venue_id) then
    if p_was.event_date = p_now.event_date then return nm || ' on ' || d1 || is_ || 'at ' || v1 || a1 || ', not ' || v0 || a0 || '.'; end if;
    return nm || is_ || 'at ' || v1 || ' on ' || d1 || a1 || ', not at ' || v0 || ' on ' || d0 || a0 || '.';
  end if;
  if v1 is not null and position(public._sound(v1) in public._sound(p_now.title)) = 0 then nm := nm || ' at ' || v1; end if;
  if p_was.event_date <> p_now.event_date then return nm || is_ || 'on ' || d1 || a1 || ', not ' || d0 || a0 || '.'; end if;
  if retimed then return nm || ' on ' || d1 || case when t0 is null then ' starts at ' || t1 else ' now starts at ' || t1 || ', not ' || t0 end || '.'; end if;
  return null;
end $function$;

-- Tells these people. The same news isn't sent twice in a row (a source that loses a start time and finds it again).
create or replace function public._tell_move(p_users uuid[], p_was public.events, p_now public.events)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare said text := public._move_text(p_was, p_now); st timestamptz := public._show_start(p_now.event_date, p_now.time_text); n int := 0;
begin
  if said is null or p_now.cancelled_at is not null or coalesce(current_setting('cn.quiet_shows', true), '') = '1' then return 0; end if;
  -- over by both dates and times: too late to matter
  if greatest(coalesce(st, (p_now.event_date + 1 + time '06:00') at time zone 'Asia/Nicosia'),
              coalesce(public._show_start(p_was.event_date, p_was.time_text), (p_was.event_date + 1 + time '06:00') at time zone 'Asia/Nicosia')) <= now() then return 0; end if;
  insert into public.notifications (user_id, body, kind, venue_id, event_id, created_at)
    select u, left(said || case when g.remind_at is null then '' when st is null then ' We’ll remind you at 6pm that day.' else ' We’ll remind you an hour before.' end, 400),
           'show_update', p_now.venue_id, p_now.id, clock_timestamp()
      from unnest(p_users) u left join public.going g on g.user_id = u and g.event_id = p_now.id
     where u is distinct from auth.uid()
       and not coalesce((select starts_with(x.body, said) from public.notifications x where x.user_id = u and x.event_id = p_now.id and x.kind = 'show_update' order by x.created_at desc limit 1), false);
  get diagnostics n = row_count;
  return n;
end $function$;

create or replace function public._show_moved()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare people uuid[];
begin
  if new.cancelled_at is not null then return null; end if;
  people := array(select a.user_id from public._show_audience(array[new.id]) a);
  if cardinality(people) = 0 then return null; end if;
  if new.event_date <> old.event_date or public._show_start(new.event_date, new.time_text) is not null then perform public._remind_again(new.id, people); end if;
  perform public._tell_move(people, old, new);
  return null;
end $function$;

drop trigger if exists events_moved on public.events;
create trigger events_moved after update on public.events for each row
  when (old.event_date is distinct from new.event_date or old.time_text is distinct from new.time_text or old.venue_id is distinct from new.venue_id)
  execute function public._show_moved();

-- A match that moves takes the bars' showings along. One that a bar has at another day or time than the kick-off stays as it is, and so does
-- one from the bar's own website: that site is read every day and decides for itself.
create or replace function public._match_moved()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  update public.events e
     set event_date = ((new.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date,
         time_text = case when new.time_tbc then 'Time to be confirmed' else to_char(new.kickoff at time zone 'Asia/Nicosia', 'HH24:MI') end
   where e.fixture_id = new.id and e.cancelled_at is null and e.source is distinct from 'venue website'
     and e.event_date = ((old.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date
     and e.time_text = case when old.time_tbc then 'Time to be confirmed' else to_char(old.kickoff at time zone 'Asia/Nicosia', 'HH24:MI') end;
  return null;
end $function$;

drop trigger if exists fixtures_moved on public.fixtures;
create trigger fixtures_moved after update on public.fixtures for each row
  when (old.kickoff is distinct from new.kickoff or old.time_tbc is distinct from new.time_tbc)
  execute function public._match_moved();

revoke all on function public._one_place(text, text), public._move_text(public.events, public.events), public._tell_move(uuid[], public.events, public.events), public._show_moved(), public._match_moved() from public, anon, authenticated;
grant execute on function public._one_place(text, text), public._move_text(public.events, public.events), public._tell_move(uuid[], public.events, public.events), public._show_moved(), public._match_moved() to service_role;

-- Two copies become one: as before, and now with the people who had only the copy that goes
CREATE OR REPLACE FUNCTION public._merge_events(p_keep uuid, p_drop uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k public.events; d public.events; people uuid[];
begin
  select * into k from public.events where id = p_keep; if not found then raise exception 'no_such_show'; end if;
  select * into d from public.events where id = p_drop; if not found then raise exception 'no_such_show'; end if;
  people := array(select a.user_id from public._show_audience(array[p_drop]) a except select b.user_id from public._show_audience(array[p_keep]) b);
  if k.muse_id is not null and d.muse_id is not null and k.muse_id <> d.muse_id then
    insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, note, removed_by)
    values (d.id, d.muse_id, d.venue_id, d.event_date, d.title, 'The same show was listed twice', auth.uid());
  end if;
  update public.events set muse_id = null, fixture_id = null where id = p_drop;
  update public.events set
    act_ids = (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(k.act_ids, '{}') || coalesce(d.act_ids, '{}')) x),
    descr = coalesce(k.descr, d.descr), pic_url = coalesce(k.pic_url, d.pic_url), source_url = coalesce(k.source_url, d.source_url),
    time_text = case when public._show_start(k.event_date, k.time_text) is null and public._show_start(d.event_date, d.time_text) is not null then d.time_text else k.time_text end,
    muse_id = coalesce(k.muse_id, d.muse_id), fixture_id = coalesce(k.fixture_id, d.fixture_id), series_id = coalesce(k.series_id, d.series_id)
   where id = p_keep;
  update public.going g set event_id = p_keep where event_id = p_drop and not exists (select 1 from public.going x where x.user_id = g.user_id and x.event_id = p_keep);
  delete from public.going where event_id = p_drop;
  update public.my_calendar g set event_id = p_keep where event_id = p_drop and not exists (select 1 from public.my_calendar x where x.user_id = g.user_id and x.event_id = p_keep);
  delete from public.my_calendar where event_id = p_drop;
  update public.event_highlights set event_id = p_keep where event_id = p_drop and not exists (select 1 from public.event_highlights where event_id = p_keep);
  delete from public.event_highlights where event_id = p_drop;
  update public.show_comments set event_id = p_keep where event_id = p_drop;
  update public.notifications set event_id = p_keep where event_id = p_drop;
  update public.schedule_finds set event_id = p_keep where event_id = p_drop;
  delete from public.schedule_gone where event_id = p_drop;
  delete from public.biz_points b where b.event_id = p_drop and exists (select 1 from public.biz_points o where o.event_id = p_keep
    and o.kind = b.kind and o.target = b.target and o.reason = b.reason and split_part(o.ref, ':', 1) = split_part(b.ref, ':', 1));
  update public.biz_points set event_id = p_keep where event_id = p_drop;
  update public.biz_points_held set event_id = p_keep where event_id = p_drop;
  update public.act_queue set event_ids = array_replace(event_ids, p_drop, p_keep) where p_drop = any(event_ids);
  update public.plan_stop_bonuses set counted = array_replace(counted, p_drop::text, p_keep::text) where p_drop::text = any(counted);
  delete from public.events where id = p_drop;
  if cardinality(people) > 0 then  -- they had only the copy that went: their reminder follows the one that stays, and they hear of another day, start or place
    select * into k from public.events where id = p_keep; k.title := d.title;  -- by the name they saved it under
    perform public._remind_again(p_keep, people); perform public._tell_move(people, d, k);
  end if;
end $function$;

-- These two tell people themselves, so the trigger keeps quiet while they change the show
CREATE OR REPLACE FUNCTION public._keep_right_day(p_keep uuid, p_drop uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare k public.events; d public.events; snap jsonb; people uuid[]; moved uuid[] := '{}'; saved uuid[] := '{}'; place text; over boolean; said text; n int;
  quiet text := coalesce(current_setting('cn.quiet_shows', true), '');
begin
  select * into k from public.events where id = p_keep; select * into d from public.events where id = p_drop;
  if k.id is null or d.id is null then raise exception 'no_such_show'; end if;
  over := k.event_date < public.cy_night();
  select v.name into place from public.venues v where v.id = k.venue_id;
  people := array(select a.user_id from public._show_audience(array[d.id]) a);
  if over then  -- the right day has passed already: nobody is put down for it afterwards
    delete from public.going where event_id = d.id; delete from public.my_calendar where event_id = d.id;
  else
    moved := array(select g.user_id from public.going g where g.event_id = d.id and not exists (select 1 from public.going x where x.user_id = g.user_id and x.event_id = k.id));
    saved := array(select c.user_id from public.my_calendar c where c.event_id = d.id and not exists (select 1 from public.my_calendar x where x.user_id = c.user_id and x.event_id = k.id));
  end if;
  perform set_config('cn.quiet_shows', '1', true);  -- they're told below, in this function's own words
  snap := public._dup_fold(k.id, d.id, 'hand');
  -- the wrong day's link and Muse ID stay behind (Muse's next file would find the show by that ID, with the wrong date), and so does a text that names that day
  update public.events e set source_url = k.source_url, muse_id = k.muse_id,
      descr = case when e.descr ~ ('\m0?' || extract(day from d.event_date)::int || '(st|nd|rd|th)?\M') or e.descr ~* to_char(d.event_date, 'FMDay') then k.descr else e.descr end
    where e.id = k.id;
  perform set_config('cn.quiet_shows', quiet, true);
  delete from public.removed_shows r where r.event_id = d.id;
  insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, title_key, note, removed_by)
    values (d.id, d.muse_id, d.venue_id, d.event_date, d.title, public._show_key(d.title), 'Wrong day: it’s on ' || to_char(k.event_date, 'Dy FMDD Mon YYYY'), auth.uid());
  perform public._remind_again(k.id, moved);
  said := left('Date corrected: “' || k.title || '”' || case when position(public._sound(place) in public._sound(k.title)) > 0 then '' else coalesce(' at ' || place, '') end
    || case when over then ' was on ' else ' is on ' end || to_char(k.event_date, 'FMDay FMDD FMMonth') || ', not ' || to_char(d.event_date, 'FMDay FMDD FMMonth')
    || case when over then '. We’ve taken it off your list.' else '. We’ve moved it on your list.' end, 400);
  insert into public.notifications (user_id, body, kind, venue_id, event_id)
    select u, said, 'show_update', k.venue_id, k.id from unnest(people) u where u is distinct from auth.uid();
  get diagnostics n = row_count;
  return snap || jsonb_build_object('said', said, 'told', n, 'moved', to_jsonb(moved), 'saved', to_jsonb(saved));  -- cleared after 30 days, with the rest of the undo
end $function$;

CREATE OR REPLACE FUNCTION public.edit_shows(p_ids uuid[], p_title text, p_time text, p_date date DEFAULT NULL::date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare uid uuid := (select auth.uid()); n int; e0 public.events; who text; what text; is_bar boolean; quiet text := coalesce(current_setting('cn.quiet_shows', true), '');
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 or cardinality(p_ids) > 60 then raise exception 'bad_request'; end if;
  if p_date is not null and cardinality(p_ids) <> 1 then raise exception 'bad_request'; end if;
  if exists (select 1 from unnest(p_ids) x where not public._may_manage_show(x))
     or exists (select 1 from public.events where id = any(p_ids) and event_date < public.cy_night())
  then raise exception 'not_allowed'; end if;
  perform public._check_show(p_title, p_time, 'once', null::int, coalesce(p_date, public.cy_night()));
  select * into e0 from public.events where id = any(p_ids) order by event_date limit 1;
  who := public._show_side_name(e0.id);
  is_bar := public.can_manage_venue(e0.venue_id);
  what := concat_ws(', ',
    case when btrim(p_title) <> e0.title then 'now called “' || btrim(p_title) || '”' end,
    case when p_date is not null and p_date <> e0.event_date then 'moved to ' || to_char(p_date, 'FMDay FMDD FMMonth') end,
    case when btrim(p_time) <> coalesce(e0.time_text, '') then 'time now ' || btrim(p_time) end);
  if what is null or what = '' then return 0; end if;

  perform set_config('cn.quiet_shows', '1', true);
  update public.events set title = btrim(p_title), time_text = btrim(p_time), event_date = coalesce(p_date, event_date)
  where id = any(p_ids);
  get diagnostics n = row_count;
  perform set_config('cn.quiet_shows', quiet, true);

  update public.going g set remind_at = case when r.rem > now() then r.rem end, reminded_at = case when r.rem > now() then null else g.reminded_at end
  from (select e.id, coalesce(public._show_start(e.event_date, e.time_text) - interval '1 hour', (e.event_date + time '18:00') at time zone 'Asia/Nicosia') rem
        from public.events e where e.id = any(p_ids)) r
  where g.event_id = r.id;

  insert into public.notifications (user_id, body, kind, venue_id, event_id)
  select au.user_id, left(who || ' changed “' || e0.title || '” (' || to_char(coalesce(p_date, e0.event_date), 'Dy FMDD Mon') ||
           case when cardinality(p_ids) > 1 then ' and ' || (cardinality(p_ids) - 1) || ' later dates' else '' end || '): ' || what || '.', 400),
         'show_update', e0.venue_id, au.event_id
  from public._show_audience(p_ids) au
  where au.user_id <> uid or public._test_venue(e0.venue_id) or exists (select 1 from unnest(e0.act_ids) x where public._test_act(x));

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
end $function$;

-- The daily read of a bar's website: as before, plus a one-off show that has moved to another day
CREATE OR REPLACE FUNCTION public._sched_save(p_venue text, p_items jsonb, p_partial boolean DEFAULT false, p_source text DEFAULT 'venue website'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare it jsonb; d date; t text; nt text; tm text; st timestamptz; lnk text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
  nm text; r record; m record; acts text[]; asks text[][]; eid uuid; maxd date; ev record; owner uuid; vname text; x text[]; told uuid[] := '{}'; again boolean; odd date[] := '{}';
  src text := coalesce(p_source, 'venue website'); rk int := public._show_src_rank(coalesce(p_source, 'venue website'), null);
  quiet text := coalesce(current_setting('cn.quiet_shows', true), '');
begin
  select name, claimed_by into vname, owner from public.venues where id = p_venue;
  if not found then return 0; end if;
  select max((value->>'date')::date) into maxd from jsonb_array_elements(coalesce(p_items,'[]'::jsonb))
    where (value->>'date') ~ '^\d{4}-\d\d-\d\d$';
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    t := left(btrim(coalesce(it->>'title','')), 140);
    if d is null or d < today or d > today + 120 or t = '' then continue; end if;
    nt := public._sched_norm(t);
    if nt = '' then continue; end if;
    tm := nullif(left(btrim(coalesce(it->>'time','')), 40), ''); st := public._show_start(d, tm);
    lnk := case when it->>'url' ~ '^https?://\S+$' and length(it->>'url') <= 600 then it->>'url' end;

    -- The bar's own website has moved a show we took from it to another time: ours moves along.
    if rk = 1 and not p_partial and st is not null then
      select e.id, e.time_text, public._show_start(d, e.time_text) was into ev from public.events e
       where e.venue_id = p_venue and e.event_date = d and e.cancelled_at is null and e.posted_by is null and public._src_group(e.source) = public._src_group(src)
         and public._sched_norm(e.title) = nt and public._show_start(d, e.time_text) is distinct from st
         and not exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = it->>'date' and public._sched_norm(left(btrim(coalesce(i.value->>'title','')), 140)) = nt
               and public._show_start(d, i.value->>'time') is not distinct from public._show_start(d, e.time_text))
         and not exists (select 1 from public.events o where o.venue_id = p_venue and o.event_date = d and o.cancelled_at is null and o.id <> e.id
               and public._sched_norm(o.title) = nt and public._show_start(d, o.time_text) = st)
       limit 1;
      if found then
        update public.events e set time_text = tm,
               update_msg = case when ev.was is null then e.update_msg else left('The bar’s website now says ' || tm || ' (it was ' || e.time_text || ').', 140) end,
               update_at = case when ev.was is null then e.update_at else now() end where e.id = ev.id;
        update public.schedule_finds f set time_text = tm where f.event_id = ev.id;
        perform public._show_on_site(ev.id, t, tm, lnk);
        continue;
      end if;
    end if;

    -- The bar's own website has moved a one-off show to another day: ours moves along, with everyone who saved it. Only a name of its own that
    -- stands there once and here once: "Live music" on another date is another night, and so is one a whole number of weeks away (it may
    -- simply come back every week). The old day is remembered, so a listing that still has it can't bring it back.
    if rk = 1 and not p_partial then
      delete from public.removed_shows z where z.venue_id = p_venue and z.event_date = d and z.title_key = public._show_key(t) and z.note like 'Moved to %';
      if found then  -- moved away before, and now it's back on this day: listings that were kept out meanwhile don't count against it
        delete from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and f.event_id is null and public._sched_norm(f.title) = nt;
      end if;
      select e.id, e.event_date was into ev from public.events e
       where e.venue_id = p_venue and e.cancelled_at is null and e.posted_by is null and e.fixture_id is null and public._src_group(e.source) = public._src_group(src) and public._sched_norm(e.title) = nt
         and e.event_date > today and e.event_date <= maxd and e.event_date <> d and (e.event_date - d) % 7 <> 0 and abs(e.event_date - d) <= 60
         and cardinality(public._title_words(t, vname)) > 0 and not public._team_closed(p_venue, d)
         and (select count(distinct i.value->>'date') from jsonb_array_elements(p_items) i
               where i.value->>'date' >= today::text and public._sched_norm(left(btrim(coalesce(i.value->>'title','')), 140)) = nt) = 1
         and not exists (select 1 from public.events o where o.venue_id = p_venue and o.id <> e.id and o.event_date >= today and public._sched_norm(o.title) = nt
               and (o.event_date <> d or public._src_group(o.source) = public._src_group(src)))
         -- taken off for that day before, by the team or its owner
         and not exists (select 1 from public.removed_shows z where z.venue_id = p_venue and z.event_date = d and z.title_key = public._show_key(t))
         and not exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and public._sched_norm(f.title) = nt
               and not exists (select 1 from public.events o where o.id = f.event_id and o.cancelled_at is null));
      if found then
        update public.events e set event_date = d, time_text = coalesce(tm, e.time_text), update_at = now(),
               update_msg = 'Moved from ' || to_char(ev.was, 'FMDay FMDD FMMonth') || ' to ' || to_char(d, 'FMDay FMDD FMMonth') || ', according to the place’s own website.' where e.id = ev.id;
        update public.schedule_finds f set event_date = d, time_text = coalesce(tm, f.time_text) where f.event_id = ev.id and public._sched_norm(f.title) = nt
           and not exists (select 1 from public.schedule_finds x where x.venue_id = p_venue and x.event_date = d and lower(x.title) = lower(f.title));
        insert into public.removed_shows (venue_id, event_date, title, title_key, note)
          values (p_venue, ev.was, t, public._show_key(t), 'Moved to ' || to_char(d, 'Dy FMDD Mon YYYY') || ' on the bar’s own website');
        perform public._show_on_site(ev.id, t, tm, lnk);
        continue;
      end if;
    end if;

    -- A show we have. A better source (the bar's own website) is added all the same: the check for doubles then folds ours into it.
    m := null;
    select e.id, e.cancelled_at, e.source, public._show_src_rank(e.source, e.posted_by) erk, q.verdict, q.gap into m
      from public.events e cross join lateral public._show_match(p_venue, d, e.title, e.time_text, e.source, e.posted_by, e.fixture_id, e.act_ids, t, tm, src, null, null, '{}') q
     where e.venue_id = p_venue and e.event_date = d and q.verdict = 'same'
     order by (e.cancelled_at is null) desc, q.gap nulls last limit 1;
    if m.id is not null and (m.cancelled_at is not null or rk > 1 or m.erk <= rk) then
      if m.cancelled_at is null then
        perform public._show_fill(m.id, tm, lnk, it->'acts');
        if rk = 1 and not p_partial and public._src_group(m.source) = public._src_group(src) then perform public._show_on_site(m.id, t, tm, lnk); end if;
      end if;
      continue;
    end if;
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and (m.id is null or f.event_id is distinct from m.id) and public._dup_same_show(d, f.title, f.time_text, t, it->>'time')) then continue; end if;

    acts := '{}'; asks := '{}';
    for nm in select btrim(value) from jsonb_array_elements_text(coalesce(it->'acts','[]'::jsonb)) loop
      if nm = '' then continue; end if;
      r := public._act_resolve(nm);
      if r.verdict = 'link' and not r.act_id = any(acts) then acts := acts || r.act_id;
      elsif r.verdict in ('ask','new') then asks := asks || array[[left(nm,80), coalesce(r.suggest,'')]]; end if;
    end loop;
    -- A night that repeats one listed here goes in without a message: followers and owners hear of a new name once. (A bar that
    -- publishes its whole year would otherwise send one every day.)
    again := exists (select 1 from public.events o where o.venue_id = p_venue and o.cancelled_at is null and o.event_date > today - 60 and public._sched_norm(o.title) = nt);
    perform set_config('cn.quiet_shows', case when again then '1' else quiet end, true);
    eid := null;
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, source_url)
      values (p_venue, acts, t, d, coalesce(tm, 'time not published'), src, null, lnk)
      returning id into eid;
    perform set_config('cn.quiet_shows', quiet, true);
    if eid is null and public._team_closed(p_venue, d) then  -- closed that day: looked at again next time, in case it opens after all
      if rk = 1 and not p_partial then odd := odd || d; end if;
      continue;
    end if;
    insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
      values (p_venue, d, t, tm, nullif(it->>'url',''), 'added', now(), eid)
      on conflict do nothing;
    if eid is null then continue; end if;  -- the team took this show off before (removed_shows)
    made := made + 1;
    if not again then told := told || eid; end if;
    if cardinality(asks) > 0 then
      foreach x slice 1 in array asks loop
        insert into public.act_queue (name, name_norm, suggest_act, venue_id, event_ids)
          values (x[1], public._sched_norm(x[1]), nullif(x[2],''), p_venue, array[eid])
          on conflict (name_norm) where status = 'pending' do update set event_ids = public.act_queue.event_ids || eid;
      end loop;
    end if;
  end loop;

  if not p_partial and maxd is not null and maxd >= today then
    delete from public.schedule_gone g using public.events e where g.event_id = e.id and g.status = 'pending' and g.venue_id = p_venue
      and exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = e.event_date::text and public._sched_same(e.title, i.value->>'title'));
    for ev in select e.* from public.events e where e.venue_id = p_venue and e.source = 'venue website' and e.cancelled_at is null
        and exists (select 1 from public.schedule_finds sf where sf.event_id = e.id)
        and e.event_date between today and maxd
        and (e.event_date > today or public._show_start(e.event_date, e.time_text) > now())  -- some sites drop a show once it has started
        and not exists (select 1 from public.schedule_gone g where g.event_id = e.id)
        and not exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = e.event_date::text and public._sched_same(e.title, i.value->>'title')) loop
      insert into public.schedule_gone (event_id, venue_id) values (ev.id, p_venue);
      if owner is not null then
        insert into public.notifications (user_id, kind, body, venue_id, event_id) values (owner, 'sched_removed',
          '“' || ev.title || '” on ' || trim(to_char(ev.event_date, 'Dy FMDD Mon')) || ' is no longer on ' || vname
          || '’s website. If it’s been cancelled, cancel it in the app too, so nobody turns up for it.', p_venue, ev.id);
      end if;
    end loop;
  end if;
  perform public._sched_tell(told, true);
  perform public._open_after_all(p_venue, odd);
  return made;
end $function$;

-- Merging two places: the note that they're one place comes first now, so that a show listed at both isn't announced as "now at" the other
do $$
declare d text := pg_get_functiondef('public.admin_merge(text,text,text)'::regprocedure);
  a text := 'if p_kind = ''venue'' then perform public._merge_prep(p_keep, p_drop); end if;'; b text := '  perform public._moved(p_kind, p_keep, p_drop, dname);' || chr(10);
begin
  if position('perform public._moved(p_kind, p_keep, p_drop, dname); if p_kind' in d) > 0 then return; end if;
  if position(a in d) = 0 or position(b in d) = 0 then raise exception 'admin_merge changed shape'; end if;
  execute replace(replace(d, b, ''), a, 'perform public._moved(p_kind, p_keep, p_drop, dname); ' || a);
end $$;
