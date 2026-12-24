-- 263: the same show listed one day apart (24 Dec 2026, approved by the owner).
-- The check for copies only compared shows on the same day, so two sites that disagree about the date made two shows: Liva K at Castle Club
-- on 26 and 27 December, the Opera Gala on 14 and 15 February. It now looks at the next day too, and always asks, never joins by itself:
-- Admin → Merge duplicates → "Same show, two dates".
-- When is it a question? The names match, the start times agree to the hour (or one is missing), no site has it on both days, and it isn't a
-- run of shows. A weekly night can be a question too: when a site is a day off every week.
-- On 24 Dec 2026, of 23 next-day pairs with matching names, that left exactly the two wrong ones.
-- The answer takes the wrong day off and keeps it off, moves the people who had saved it to the right day and tells them. It can be undone.

alter table public.dup_checks drop constraint dup_checks_kind_check;
alter table public.dup_checks add constraint dup_checks_kind_check check (kind in ('show', 'venue', 'act', 'overlap', 'act_clash', 'next_day'));

-- A source in plain words: "a public listing (kids.cy)" -> "kids.cy", "the LetsGo Cyprus events listing" -> "LetsGo Cyprus".
create or replace function public._src_label(s text)
 returns text language sql immutable parallel safe set search_path to ''
as $function$
  select case when btrim(coalesce(s, '')) = '' then 'an unknown source'
              when s = 'venue website' then 'the place’s own website'
              when s in ('owner', 'bar_confirmed') then 'the owner, in the app'
              when s in ('act', 'act_confirmed') then 'the act, in the app'
              when s = 'admin' then 'the Cyprus Nights team'
              else coalesce(btrim(regexp_replace((regexp_match(s, '^a public listing \((.+)\)$'))[1], ';.*$', '')), (regexp_match(s, '^the (.+?)(?: events)? listing$'))[1], s) end
$function$;

-- Every source that has this show at this place on this day: the show itself, what the listing sites say, and copies joined in the last 30 days.
-- p_loose also counts names that are only alike, to find a site that has the show on both days.
create or replace function public._show_sites(p_venue text, p_date date, p_title text, p_place text default null, p_loose boolean default false)
 returns table(src text, url text) language sql stable security definer set search_path to ''
as $function$
  select x.src, max(x.url) from (
    select e.source, e.source_url, e.title from public.events e
     where e.venue_id = p_venue and e.event_date = p_date and e.cancelled_at is null
    union all
    select f.source, f.url, f.title from public.listing_finds f
     where f.venue_id = p_venue and f.event_date = p_date and f.status in ('added', 'duplicate')
    union all
    select c.undo->'drop'->>'source', c.undo->'drop'->>'source_url', c.undo->'drop'->>'title' from public.dup_checks c
     where c.venue_id = p_venue and c.kind <> 'next_day' and c.status in ('merged', 'auto_merged') and (c.undo->'drop'->>'event_date')::date = p_date) x(src, url, title)
   where x.src is not null
     and (x.title = p_title or public._title_rel(x.title, p_title, p_place) = any (case when p_loose then '{same,alike,near}' else '{same}' end::text[]))
   group by x.src
$function$;

-- Words in a title that say which night it is: a weekday, "Eve", "Boxing Day", or the second one of two.
create or replace function public._day_marks(t text)
 returns text[] language sql immutable parallel safe set search_path to ''
as $function$
  select array_remove(array[
    case when l ~ '\m(eve|nye)\M|παραμον|канун|сочельник' then 'eve' end,
    case when l ~ '\m(christmas|x-?mas)([''’´`]?s)? day\M|αν[ηή]μερα' then 'christmas day' end,
    case when l ~ '\mboxing day' then 'boxing day' end,
    case when l ~ '\mnew ?year([''’´`]?s)? day\M' then 'new year''s day' end,
    case when l ~ '\mmon(days?)?\M|δευτ[εέ]ρα|понедельник' then 'mon' end,
    case when l ~ '\mtue(s|sdays?)?\M|τρ[ιί]τη|вторник' then 'tue' end,
    case when l ~ '\mwed(nesdays?)?\M|τετ[αά]ρτη|\mсред[аыу]\M' then 'wed' end,
    case when l ~ '\mthu(r|rs|rsdays?)?\M|π[εέ]μπτη|четверг' then 'thu' end,
    case when l ~ '\mfri(days?)?\M|παρασκευ[ηή]|пятниц' then 'fri' end,
    case when l ~ '\msat(urdays?)?\M|σ[αά]ββατο|суббот' then 'sat' end,
    case when l ~ '\msun(days?)?\M|κυριακ[ηή]|воскресен' then 'sun' end,
    case when l ~ '\m(2nd|second|3rd|third|extra|added|additional|another|δε[υύ]τερη|τρ[ιί]τη) (night|day|show|concert|performance|date|συναυλ[ιί]α|παρ[αά]σταση|βραδι[αά])\M'
           or l ~ '\m(night|day|show|part) ?#?(2|3|two|three)\M|\mpart (ii|iii)\M' then 'second' end], null)
  from (select lower(coalesce(t, '')) l) q
$function$;

-- The names themselves say that these are two nights: "Christmas Eve with …" / "Christmas Day with …", "… first show" / "… second concert".
create or replace function public._other_day(t1 text, t2 text)
 returns boolean language sql immutable parallel safe set search_path to ''
as $function$
  select ('second' = any (a)) <> ('second' = any (b)) or (cardinality(a) > 0 and cardinality(b) > 0 and not a && b)
    from (select public._day_marks(t1) a, public._day_marks(t2) b) q
$function$;

-- Is there more in a title than a kind of night? "Live music", "Karaoke night" and "Latin night" on Friday and on Saturday are two nights;
-- a name, a feast, or a title like "Opera Gala: Celebrate the Love" can only be one.
create or replace function public._title_tells(t text, p_place text default null)
 returns boolean language sql immutable parallel safe set search_path to ''
as $function$
  select cardinality(public._title_words(t, p_place)) > 0 or cardinality(public._title_feasts(t)) > 0
      or (cardinality(public._title_kinds(t)) = 0 and 2 <= (select count(*) from unnest(public._title_rest(t, p_place)) w where w <> all ('{live,musik,nigt,evenig,parti,dj}'::text[])))
$function$;

-- Shows at one place on two days in a row that look like one show with a wrong date. a is the earlier day.
create or replace function public._next_day_pairs(p_from date default null)
 returns table(aid uuid, bid uuid, vid text, d1 date, t1 text, t2 text, s1 text, s2 text, key text, why text)
 language plpgsql stable security definer set search_path to ''
as $function$
declare r record; n1 int; n2 int; own1 boolean; own2 boolean; x1 int; x2 int; others int; w1 int; w2 int; run boolean;
begin
  for r in
    select a.id a_id, b.id b_id, a.venue_id v_id, a.event_date da, b.event_date db, a.title ta, b.title tb, a.source sa, b.source sb, a.posted_by pa, b.posted_by pb,
           concat_ws(E'\n', a.title, a.descr, b.title, b.descr) words, concat_ws(' ', v.name, v.area, v.district) nm
      from public.events a
      join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date + 1
      join public.venues v on v.id = a.venue_id
      cross join lateral (select public._show_start(a.event_date, a.time_text) sa, public._show_start(b.event_date, b.time_text) sb) t
     where b.event_date >= coalesce(p_from, public.cy_night())
       and a.cancelled_at is null and b.cancelled_at is null and a.fixture_id is null and b.fixture_id is null
       -- one site, or one page that Muse read, that gives both days: two nights
       and a.source is distinct from b.source
       and (a.source like 'a public listing%' and b.source like 'a public listing%' and a.source_url = b.source_url) is not true
       -- a wrong date comes with the right time; other start times are two performances. "Sunday 00:00" can also be Saturday's party
       and coalesce(t.sb - t.sa between interval '23 hours' and case when extract(hour from t.sb at time zone 'Asia/Nicosia') < 6 then interval '28 hours' else interval '25 hours' end, true)
     order by a.event_date, a.id, b.id
  loop
    if public._title_rel(r.ta, r.tb, r.nm) <> 'same' or public._other_day(r.ta, r.tb) then continue; end if;
    if not (public._title_tells(r.ta, r.nm) and public._title_tells(r.tb, r.nm)) then continue; end if;
    -- "26 & 27 December" in the text
    x1 := extract(day from r.da); x2 := extract(day from r.db);
    if r.words ~* ('\m0?' || x1 || '(st|nd|rd|th|η|ης)?(\s?[/.]\s?\d{1,2})?\M[^0-9\n]{1,16}\m0?' || x2 || '(st|nd|rd|th|η|ης)?\M') then continue; end if;
    -- a site that has it on both days, whichever copy the app kept
    if exists (select 1 from public._show_sites(r.v_id, r.da, r.ta, r.nm, true) x join public._show_sites(r.v_id, r.db, r.tb, r.nm, true) y on y.src = x.src) then continue; end if;
    -- a run of shows: more than three nights, on other weekdays than these two, or with a site that has it on both weekdays. What's left is a weekly night
    with q as (select e.event_date dd, extract(isodow from e.event_date) wd, e.source ss from public.events e
                where e.venue_id = r.v_id and e.cancelled_at is null and e.event_date between r.da - 45 and r.db + 45 and public._title_rel(e.title, r.ta, r.nm) = 'same')
      select count(distinct dd) - 2, count(distinct dd) filter (where wd = extract(isodow from r.da)) - 1, count(distinct dd) filter (where wd = extract(isodow from r.db)) - 1,
             exists (select 1 from q q1 join q q2 on q2.ss = q1.ss where q1.wd = extract(isodow from r.da) and q2.wd = extract(isodow from r.db)) into others, w1, w2, run from q;
    if others >= 2 and (run or others <> w1 + w2) then continue; end if;
    -- the owner said before that it's on both days
    key := public._dup_key(r.ta, r.tb);
    if exists (select 1 from public.dup_checks c where c.kind = 'next_day' and c.status = 'not_dup' and c.venue_id = r.v_id and c.title_key = key and c.decided_by is not null) then continue; end if;
    n1 := (select count(distinct public._src_label(x.src)) from public._show_sites(r.v_id, r.da, r.ta, r.nm) x);
    n2 := (select count(distinct public._src_label(x.src)) from public._show_sites(r.v_id, r.db, r.tb, r.nm) x);
    own1 := r.sa = 'venue website' or public._show_src_rank(r.sa, r.pa) = 0; own2 := r.sb = 'venue website' or public._show_src_rank(r.sb, r.pb) = 0;
    -- two sites that nearly always turned out to have two real nights: only when something else speaks for one of the days
    if own1 = own2 and greatest(n1, n2) < 2 and public._dup_weight('next_day', public._src_pair(r.sa, r.sb)) = -1 then continue; end if;
    aid := r.a_id; bid := r.b_id; vid := r.v_id; d1 := r.da; t1 := r.ta; t2 := r.tb; s1 := r.sa; s2 := r.sb;
    why := case when own1 <> own2 then case case when own1 then r.sa else r.sb end when 'venue website' then 'The place’s own website' when 'admin' then 'The Cyprus Nights team'
                    when 'act' then 'The act' when 'act_confirmed' then 'The act' else 'The owner' end || ' says ' || to_char(case when own1 then r.da else r.db end, 'Dy FMDD Mon')
                else n1 || case when n1 = 1 then ' source says ' else ' sources say ' end || to_char(r.da, 'Dy FMDD Mon') || ', '
                  || n2 || case when n2 = 1 then ' says ' else ' say ' end || to_char(r.db, 'Dy FMDD Mon') end
           || case when others < 2 then '' when w1 = 0 or w2 = 0 then '. Its other dates are ' || to_char(case when w1 > 0 then r.da else r.db end, 'FMDay') || 's'
                   else '. Its other dates: ' || w1 || to_char(r.da, ' FMDay') || case when w1 = 1 then '' else 's' end || ' and ' || w2 || to_char(r.db, ' FMDay') || case when w2 = 1 then '' else 's' end end;
    return next;
  end loop;
end $function$;

-- A reminder comes an hour before the show (as in edit_shows), so it changes for people whose show got another day.
create or replace function public._remind_again(p_event uuid, p_users uuid[])
 returns void language sql security definer set search_path to ''
as $function$
  update public.going g set remind_at = case when r.rem > now() then r.rem end, reminded_at = case when r.rem > now() then null else g.reminded_at end
    from (select coalesce(public._show_start(e.event_date, e.time_text) - interval '1 hour', (e.event_date + time '18:00') at time zone 'Asia/Nicosia') rem from public.events e where e.id = p_event) r
   where g.event_id = p_event and g.user_id = any (p_users)
$function$;

-- The owner's answer: the show is on p_keep's day. The other day comes off and stays off, whoever had saved it is moved to the right day and told.
create or replace function public._keep_right_day(p_keep uuid, p_drop uuid)
 returns jsonb language plpgsql security definer set search_path to ''
as $function$
declare k public.events; d public.events; snap jsonb; people uuid[]; moved uuid[] := '{}'; saved uuid[] := '{}'; place text; over boolean; said text; n int;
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
  snap := public._dup_fold(k.id, d.id, 'hand');
  -- the wrong day's link and Muse ID stay behind (Muse's next file would find the show by that ID, with the wrong date), and so does a text that names that day
  update public.events e set source_url = k.source_url, muse_id = k.muse_id,
      descr = case when e.descr ~ ('\m0?' || extract(day from d.event_date)::int || '(st|nd|rd|th)?\M') or e.descr ~* to_char(d.event_date, 'FMDay') then k.descr else e.descr end
    where e.id = k.id;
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

-- The check itself: the new questions come last, so a show that's in another question waits for that answer first. At most 12 at a time, the
-- soonest first: a site whose dates all shift by a day shouldn't fill the owner's list.
create or replace function public._dup_scan_shows(p_dry boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
 SET statement_timeout TO '60s'
AS $function$
declare r record; m record; k public.events; d public.events; snap jsonb; key text; knd text; today date := (now() at time zone 'Asia/Nicosia')::date;
        merged int := 0; flagged int := 0; checked int := 0; n_over int := 0; clashes int := 0; gone uuid[] := '{}'; would jsonb := '[]'; asked uuid[] := '{}';
        n_day int := 0; still text[] := '{}'; shows text[] := '{}';
        la uuid[] := '{}'; lb uuid[] := '{}'; ls real[] := '{}';
begin
  if not p_dry then
    update public.dup_checks c set status = 'gone', decided_at = now() where c.kind in ('show', 'overlap', 'act_clash') and c.status = 'pending'
      and (not exists (select 1 from public.events e where e.id::text = c.a_id and e.cancelled_at is null)
        or not exists (select 1 from public.events e where e.id::text = c.b_id and e.cancelled_at is null));
    update public.dup_checks set undo = null where undo is not null and decided_at < now() - interval '30 days';
  end if;
  -- First the pairs whose names match, then the ones that only start together. So "Boxing Day live music" at 14:00 goes to our Boxing Day
  -- show at 15:00 and not to the jam session at 14:00.
  for r in select a.id aid, b.id bid
             from public.events a join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date and a.id < b.id
            where a.event_date >= today and a.cancelled_at is null and b.cancelled_at is null
              and (a.fixture_id is null or b.fixture_id is null)  -- two matches are never one show
              and not exists (select 1 from public.dup_checks c where c.kind in ('show', 'overlap') and c.a_id = a.id::text and c.b_id = b.id::text and c.status <> 'pending')
            order by a.event_date, a.created_at, a.id, b.id loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    select * into k from public.events where id = r.aid; select * into d from public.events where id = r.bid;
    checked := checked + 1;
    select * into m from public._show_match(k.venue_id, k.event_date, k.title, k.time_text, k.source, k.posted_by, k.fixture_id, k.act_ids, d.title, d.time_text, d.source, d.posted_by, d.fixture_id, d.act_ids);
    if m.verdict = 'same' then
      snap := public._dup_settle(r.aid, r.bid, m.verdict, m.score, m.why, p_dry);
      gone := gone || (snap->>'drop')::uuid; merged := merged + 1; would := would || (snap->'would');
    elsif m.verdict in ('slot', 'ask') then la := la || r.aid; lb := lb || r.bid; ls := ls || m.score;
    elsif not p_dry then delete from public.dup_checks where kind in ('show', 'overlap') and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
    end if;
  end loop;
  for r in select u.aid, u.bid from unnest(la, lb, ls) with ordinality u(aid, bid, sc, n) order by u.sc desc, u.n loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    select * into k from public.events where id = r.aid; select * into d from public.events where id = r.bid;  -- as they are now, after the first round
    select * into m from public._show_match(k.venue_id, k.event_date, k.title, k.time_text, k.source, k.posted_by, k.fixture_id, k.act_ids, d.title, d.time_text, d.source, d.posted_by, d.fixture_id, d.act_ids);
    key := public._dup_key(k.title, d.title);
    if m.verdict in ('same', 'slot') then
      snap := public._dup_settle(r.aid, r.bid, m.verdict, m.score, m.why, p_dry);
      gone := gone || (snap->>'drop')::uuid; merged := merged + 1; would := would || (snap->'would');
    elsif m.verdict = 'ask' then
      knd := case when m.rel in ('same', 'alike', 'near') then 'show' else 'overlap' end;
      -- Each pair of names at a place is asked about once, not once for every date, and each show is in one question at a time:
      -- three listings of one evening are one question, not three. If there's still something to ask after the answer, that comes next.
      if exists (select 1 from public.dup_checks c where c.status = 'pending' and c.kind in ('show', 'overlap') and c.venue_id = k.venue_id and c.title_key = key and (c.a_id <> r.aid::text or c.b_id <> r.bid::text))
         or array[r.aid, r.bid] && asked then
        if not p_dry then delete from public.dup_checks where kind in ('show', 'overlap') and a_id = r.aid::text and b_id = r.bid::text and status = 'pending'; end if;
        continue;
      end if;
      asked := asked || r.aid || r.bid;
      if knd = 'show' then flagged := flagged + 1; else n_over := n_over + 1; end if;
      if p_dry then
        would := would || jsonb_build_object('what', 'ask', 'venue', k.venue_id, 'date', k.event_date, 'keep', k.title || ' · ' || k.time_text, 'drop', d.title || ' · ' || d.time_text, 'why', m.why); continue;
      end if;
      insert into public.dup_checks (kind, a_id, b_id, score, reason, src_a, src_b, src_pair, venue_id, title_key)
        values (knd, r.aid::text, r.bid::text, m.score, m.why, k.source, d.source, public._src_pair(k.source, d.source), k.venue_id, key)
        on conflict (kind, a_id, b_id) do update set score = excluded.score, reason = excluded.reason, venue_id = excluded.venue_id, title_key = excluded.title_key where public.dup_checks.status = 'pending';
      delete from public.dup_checks where kind in ('show', 'overlap') and kind <> knd and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
    elsif not p_dry then
      delete from public.dup_checks where kind in ('show', 'overlap') and a_id = r.aid::text and b_id = r.bid::text and status = 'pending';
    end if;
  end loop;
  for r in select a.id aid, b.id bid, a.source sa, b.source sb,
                  (select string_agg(x.name, ', ') from public.acts x where x.id = any(a.act_ids) and x.id = any(b.act_ids)) who
             from public.events a join public.events b on b.event_date = a.event_date and a.id < b.id and b.venue_id <> a.venue_id and a.act_ids && b.act_ids
            where a.event_date >= today and a.cancelled_at is null and b.cancelled_at is null
              and public._show_start(a.event_date, a.time_text) is not null and public._show_start(b.event_date, b.time_text) is not null
              and public._show_start(a.event_date, a.time_text) < coalesce(public._show_end(b.event_date, b.time_text), public._show_start(b.event_date, b.time_text) + interval '2 hours')
              and public._show_start(b.event_date, b.time_text) < coalesce(public._show_end(a.event_date, a.time_text), public._show_start(a.event_date, a.time_text) + interval '2 hours')
              and not exists (select 1 from public.dup_checks c where c.kind = 'act_clash' and c.a_id = a.id::text and c.b_id = b.id::text) loop
    if r.aid = any(gone) or r.bid = any(gone) then continue; end if;
    clashes := clashes + 1;
    if p_dry then continue; end if;
    insert into public.dup_checks (kind, a_id, b_id, reason, src_a, src_b, src_pair)
      values ('act_clash', r.aid::text, r.bid::text, coalesce(r.who, 'An act') || ' is listed at two places at the same time',
              public._dup_src('show', r.aid::text), public._dup_src('show', r.bid::text), public._src_pair(r.sa, r.sb));
  end loop;
  for r in select * from public._next_day_pairs() loop
    exit when n_day >= 12;
    if r.aid = any(gone) or r.bid = any(gone) or array[r.aid, r.bid] && asked then continue; end if;
    if (r.vid || '|' || r.key) = any(shows) then continue; end if;  -- a regular night: one date at a time
    asked := asked || r.aid || r.bid; still := still || (r.aid::text || r.bid::text); shows := shows || (r.vid || '|' || r.key); n_day := n_day + 1;
    if p_dry then
      would := would || jsonb_build_object('what', 'ask day', 'venue', r.vid, 'date', r.d1, 'keep', r.t1, 'drop', r.t2, 'why', r.why); continue;
    end if;
    insert into public.dup_checks (kind, a_id, b_id, score, reason, src_a, src_b, src_pair, venue_id, title_key)
      values ('next_day', r.aid::text, r.bid::text, 0.95, r.why, r.s1, r.s2, public._src_pair(r.s1, r.s2), r.vid, r.key)
      on conflict (kind, a_id, b_id) do update set status = 'pending', decided_at = null, score = excluded.score, reason = excluded.reason, src_a = excluded.src_a, src_b = excluded.src_b,
        src_pair = excluded.src_pair, venue_id = excluded.venue_id, title_key = excluded.title_key where public.dup_checks.status in ('pending', 'gone');
  end loop;
  if not p_dry then  -- no longer a question: a site now has both days, one of them was taken off or cancelled, or it's over
    update public.dup_checks c set status = 'gone', decided_at = now() where c.kind = 'next_day' and c.status = 'pending' and (c.a_id || c.b_id) <> all (still);
  end if;
  return jsonb_build_object('checked', checked, 'merged', merged, 'flagged', flagged, 'overlaps', n_over, 'clashes', clashes, 'next_day', n_day, 'dry', p_dry,
    'waiting', (select count(*) from public.dup_checks where kind in ('show', 'overlap', 'act_clash', 'next_day') and status = 'pending')) || case when p_dry then jsonb_build_object('would', would) else '{}'::jsonb end;
end $function$;

-- One side of a question. For two dates it also says who lists the show for that day, with the link to each page.
create or replace function public._dup_side(p_kind text, p_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case case when p_kind in ('overlap', 'act_clash', 'next_day') then 'show' else p_kind end
    when 'show' then (select jsonb_build_object('id', e.id, 'name', e.title, 'date', e.event_date, 'time', e.time_text, 'where', v.name, 'venue', e.venue_id,
        'source', e.source, 'acts', (select coalesce(jsonb_agg(a.name), '[]') from public.acts a where a.id = any(e.act_ids)),
        'going', (select count(*) from public.going g where g.event_id = e.id))
        || case when p_kind = 'next_day' then jsonb_build_object('sites', (select coalesce(jsonb_agg(jsonb_build_object('name', q.name, 'url', q.url) order by q.name), '[]')
             from (select public._src_label(x.src) name, max(x.url) url from public._show_sites(e.venue_id, e.event_date, e.title, concat_ws(' ', v.name, v.area, v.district)) x group by 1) q)) else '{}'::jsonb end
        from public.events e left join public.venues v on v.id = e.venue_id where e.id::text = p_id)
    when 'venue' then (select jsonb_build_object('id', v.id, 'name', v.name, 'where', concat_ws(', ', v.area, v.district), 'kind', v.kind, 'source', public._dup_src('venue', v.id),
        'owner', v.claimed_by is not null, 'shows', (select count(*) from public.events e where e.venue_id = v.id), 'test', v.test_only) from public.venues v where v.id = p_id)
    else (select jsonb_build_object('id', a.id, 'name', a.name, 'source', public._dup_src('act', a.id), 'owner', a.claimed_by is not null,
        'shows', (select count(*) from public.events e where a.id = any(e.act_ids)), 'test', coalesce(a.test_only, false)) from public.acts a where a.id = p_id) end $function$;

create or replace function public.admin_dup_decide(p_id bigint, p_action text, p_keep text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.dup_checks; other text; lbl text; kv text; dv text; kname text; scan jsonb; snap jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.dup_checks where id = p_id for update;
  if not found or c.status <> 'pending' then raise exception 'already_decided'; end if;
  if p_action = 'not_dup' then
    update public.dup_checks set status = 'not_dup', decided_at = now(), decided_by = auth.uid() where id = p_id;
    perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action),
      case when c.kind = 'next_day' then 'On both days: ' else 'Not a duplicate: ' end || coalesce(public._dup_side(c.kind, c.a_id)->>'name', '?') || ' / ' || coalesce(public._dup_side(c.kind, c.b_id)->>'name', '?'));
    return jsonb_build_object('ok', true);
  elsif p_action = 'merge_venues' then
    if c.kind <> 'act_clash' then raise exception 'bad_action'; end if;
    if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception 'pick_keep'; end if;
    other := case when p_keep = c.a_id then c.b_id else c.a_id end;
    select venue_id into kv from public.events where id::text = p_keep;
    select venue_id into dv from public.events where id::text = other;
    if kv is null or dv is null then raise exception 'no_such_profile'; end if;
    if kv = dv then raise exception 'same_profile'; end if;
    select name into kname from public.venues where id = kv;
    select name into lbl from public.venues where id = dv;
    perform public.admin_merge('venue', kv, dv);
    update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid() where id = p_id;
    perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
      'Act in two places was one venue: ' || coalesce(lbl, '?') || ' merged into ' || coalesce(kname, '?'));
    scan := public._dup_scan_shows(false);
    return jsonb_build_object('ok', true, 'venue', kname, 'dropped', lbl, 'scan', scan);
  elsif p_action <> 'merge' then raise exception 'bad_action'; end if;
  if c.kind = 'act_clash' then raise exception 'cannot_merge'; end if;
  if p_keep is null or p_keep not in (c.a_id, c.b_id) then raise exception 'pick_keep'; end if;
  other := case when p_keep = c.a_id then c.b_id else c.a_id end;
  if c.kind = 'next_day' then
    snap := public._keep_right_day(p_keep::uuid, other::uuid);
    dv := to_char((snap->'drop'->>'event_date')::date, 'Dy FMDD Mon'); lbl := left(snap->'drop'->>'title', 180) || ' · ' || dv;
    select v.name, to_char(e.event_date, 'Dy FMDD Mon') into kname, kv from public.events e left join public.venues v on v.id = e.venue_id where e.id::text = p_keep;
    update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid(), undo = snap where id = p_id;
    perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
      'Date corrected: ' || (snap->'drop'->>'title') || coalesce(' at ' || kname, '') || ' is on ' || kv || ', not ' || dv);
    return jsonb_build_object('ok', true, 'told', snap->'told');
  end if;
  lbl := public._dup_side(c.kind, other)->>'name';
  if c.kind in ('show', 'overlap') then snap := public._dup_fold(p_keep::uuid, other::uuid, 'hand');
  else perform public.admin_merge(c.kind, p_keep, other); end if;
  update public.dup_checks set status = 'merged', kept_id = p_keep, dropped_label = lbl, decided_at = now(), decided_by = auth.uid(), undo = snap,
      venue_id = coalesce(venue_id, snap->'drop'->>'venue_id'), title_key = coalesce(title_key, public._dup_key(snap->'drop'->>'title', snap->'keep'->>'title')) where id = p_id;
  perform public._admin_log('admin_dup_decide', jsonb_build_object('p_id', p_id, 'p_action', p_action, 'p_keep', p_keep),
    'Merged duplicate ' || c.kind || ': ' || coalesce(lbl, '?') || ' into ' || coalesce(public._dup_side(c.kind, p_keep)->>'name', '?'));
  -- the same two shows on other dates follow straight away
  if c.kind in ('show', 'overlap') and exists (select 1 from public.events a join public.events b on b.venue_id = a.venue_id and b.event_date = a.event_date and a.id < b.id
       where a.venue_id = snap->'drop'->>'venue_id' and a.event_date >= public.cy_night() and a.cancelled_at is null and b.cancelled_at is null
         and public._dup_key(a.title, b.title) = (select title_key from public.dup_checks where id = p_id)) then
    scan := public._dup_scan_shows(false);
  end if;
  return jsonb_build_object('ok', true) || case when scan is null then '{}'::jsonb else jsonb_build_object('scan', scan) end;
end $function$;

create or replace function public.admin_dup_undo(p_id bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c public.dup_checks; d public.events; k jsonb; e public.events; vname text; back uuid[];
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.dup_checks where id = p_id for update;
  if not found or c.undo is null or c.status not in ('merged', 'auto_merged') then raise exception 'cannot_undo'; end if;
  d := jsonb_populate_record(null::public.events, c.undo->'drop'); k := c.undo->'keep';
  if d.event_date < public.cy_night() then raise exception 'show_over'; end if;
  if not exists (select 1 from public.venues where id = d.venue_id) or exists (select 1 from public.events where id = d.id) then raise exception 'cannot_undo'; end if;
  select * into e from public.events where id::text = c.kept_id for update;
  if e.id is not null then
    -- the kept show gives back what came from the other one; anything changed since then stays
    update public.events x set
        title = case when x.title = d.title then k->>'title' else x.title end,
        time_text = case when x.time_text = d.time_text then k->>'time_text' else x.time_text end,
        descr = case when x.descr is not distinct from d.descr then k->>'descr' else x.descr end,
        pic_url = case when x.pic_url is not distinct from d.pic_url then k->>'pic_url' else x.pic_url end,
        source_url = case when x.source_url is not distinct from d.source_url then k->>'source_url' else x.source_url end,
        muse_id = case when x.muse_id is not distinct from d.muse_id then k->>'muse_id' else x.muse_id end,
        fixture_id = case when x.fixture_id is not distinct from d.fixture_id then (k->>'fixture_id')::uuid else x.fixture_id end,
        series_id = case when x.series_id is not distinct from d.series_id then k->>'series_id' else x.series_id end,
        act_ids = array(select y from unnest(x.act_ids) y where not (y = any (coalesce(d.act_ids, '{}'))) or k->'act_ids' ? y)
      where x.id = e.id;
  end if;
  delete from public.removed_shows r where r.event_id = d.id or (r.venue_id = d.venue_id and r.event_date = d.event_date and r.title_key = public._show_key(d.title));
  d.updated_at := now();
  perform set_config('cn.admin_logged', '1', true); perform set_config('cn.quiet_shows', '1', true);  -- followers heard about this show when it first came in
  insert into public.events select (d).*;
  if not exists (select 1 from public.events where id = d.id) then raise exception 'cannot_undo'; end if;
  update public.schedule_finds f set event_id = d.id where f.venue_id = d.venue_id and f.event_date = d.event_date and f.event_id = e.id and public._sched_norm(f.title) = public._sched_norm(d.title)
     and (public._sched_norm(d.title) <> public._sched_norm(k->>'title') or d.event_date <> e.event_date);
  update public.listing_finds f set status = 'added' where f.status = 'duplicate' and f.venue_id = d.venue_id and f.event_date = d.event_date and f.url = d.source_url;
  update public.dup_checks set status = 'not_dup', undo = null, kept_id = null, decided_at = now(), decided_by = auth.uid(), venue_id = d.venue_id,
      title_key = public._dup_key(d.title, coalesce(k->>'title', e.title)), a_id = case when c.kind = 'next_day' then a_id else least(d.id::text, coalesce(e.id::text, c.kept_id)) end,
      b_id = case when c.kind = 'next_day' then b_id else greatest(d.id::text, coalesce(e.id::text, c.kept_id)) end where id = p_id;
  select name into vname from public.venues where id = d.venue_id;
  if c.kind = 'next_day' then  -- the people who were moved go back to their own day, and everyone who was told hears that it's on
    with g as (update public.going x set event_id = d.id where x.event_id = e.id and c.undo->'moved' ? x.user_id::text returning x.user_id),
         m as (update public.my_calendar x set event_id = d.id where x.event_id = e.id and c.undo->'saved' ? x.user_id::text returning x.user_id)
      select coalesce(array_agg(user_id), '{}') into back from (select user_id from g union select user_id from m) q;
    perform public._remind_again(d.id, back);
    insert into public.notifications (user_id, body, kind, venue_id, event_id)
      select distinct n.user_id, left('“' || d.title || '”' || coalesce(' at ' || vname, '') || ' is on ' || to_char(d.event_date, 'FMDay FMDD FMMonth') || ' after all. '
          || case when n.user_id = any (back) then 'We’ve put that day back on your list.' else 'Open it to add that day to your list.' end, 400), 'show_update', d.venue_id, d.id
        from public.notifications n where n.event_id = e.id and n.kind = 'show_update' and n.body = c.undo->>'said';
  end if;
  perform public._admin_log('admin_dup_undo', jsonb_build_object('p_id', p_id), d.title || case when c.kind = 'next_day' then ' is on ' || to_char(d.event_date, 'Dy FMDD Mon') || ' too, at ' else ' is its own show again, at ' end || coalesce(vname, '?'));
  return jsonb_build_object('ok', true, 'title', d.title, 'date', d.event_date, 'venue', vname);
end $function$;

-- Two dates go to the app as kind 'show' with next = true, so a phone that still has yesterday's version shows them sensibly too.
create or replace function public.admin_dup_list(p_what text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'waiting', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', case when c.kind = 'next_day' then 'show' else c.kind end, 'next', c.kind = 'next_day', 'score', round(c.score::numeric, 2), 'reason', c.reason, 'pair', c.src_pair,
        'a', public._dup_side(c.kind, c.a_id), 'b', public._dup_side(c.kind, c.b_id)) order by c.score desc, c.id), '[]')
      from (select * from public.dup_checks where status = 'pending' and ((p_what = 'shows' and kind in ('show', 'overlap', 'act_clash', 'next_day')) or (p_what = 'places' and kind in ('venue', 'act')))
            order by score desc limit 80) c),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', case when c.kind = 'next_day' then 'show' else c.kind end, 'next', c.kind = 'next_day', 'status', c.status, 'reason', c.reason, 'pair', c.src_pair, 'dropped', c.dropped_label,
        'was', c.undo->'keep'->>'title', 'kept', public._dup_side(case when c.kind = 'next_day' then 'show' else c.kind end, c.kept_id), 'at', c.decided_at, 'undo', c.undo is not null and (c.undo->'drop'->>'event_date')::date >= public.cy_night(),
        'place', (select v.name from public.venues v where v.id = c.venue_id),
        'names', case when c.status = 'not_dup' then jsonb_build_array(public._dup_side(case when c.kind = 'next_day' then 'show' else c.kind end, c.a_id)->>'name', public._dup_side(case when c.kind = 'next_day' then 'show' else c.kind end, c.b_id)->>'name') end,
        'days', case when c.kind = 'next_day' and c.status = 'not_dup' then (select jsonb_agg(e.event_date order by e.event_date) from public.events e where e.id::text in (c.a_id, c.b_id)) end) order by c.decided_at desc), '[]')
      from (select * from public.dup_checks where status in ('merged', 'auto_merged', 'not_dup') and ((p_what = 'shows' and kind in ('show', 'overlap', 'act_clash', 'next_day')) or (p_what = 'places' and kind in ('venue', 'act')))
            order by decided_at desc limit 40) c),
    'stats', (select coalesce(jsonb_agg(jsonb_build_object('kind', case when kind = 'next_day' then 'show' else kind end, 'next', kind = 'next_day', 'pair', src_pair, 'merged', m, 'auto', au, 'not_dup', nd, 'waiting', w, 'weight', public._dup_weight(kind, src_pair))
        order by m + au + nd + w desc), '[]')
      from (select kind, src_pair, count(*) filter (where status = 'merged') m, count(*) filter (where status = 'auto_merged') au,
                   count(*) filter (where status = 'not_dup') nd, count(*) filter (where status = 'pending') w
              from public.dup_checks where (p_what = 'shows' and kind in ('show', 'overlap', 'act_clash', 'next_day')) or (p_what = 'places' and kind in ('venue', 'act')) group by 1, 2) s));
end $function$;

-- The weekly score counts these questions, and a corrected date, with the copies.
create or replace function public.admin_discovery_score(p_weeks integer DEFAULT 8)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare w0 date := date_trunc('week', public.cy_today())::date; d0 date; res jsonb;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  d0 := w0 - 7 * (least(greatest(coalesce(p_weeks, 8), 1), 26) - 1);
  with f as (
    select date_trunc('week', x.event_date)::date wk, public._src_group(x.source) site, x.status from public.listing_finds x
     where x.event_date >= d0 and x.event_date < w0 + 7 and x.status in ('added', 'duplicate', 'rejected')
       and not (x.status = 'rejected' and public._listing_skip(x.title, x.place))),
  s as (select wk, site, count(*)::int listed, (count(*) filter (where status <> 'rejected'))::int have from f group by wk, site),
  w as (select wk, sum(listed)::int listed, sum(have)::int have,
               jsonb_agg(jsonb_build_object('site', site, 'listed', listed, 'have', have) order by listed desc, site) sites from s group by wk),
  d as (select case when c.kept_id = c.b_id then c.src_a else c.src_b end src, c.status in ('merged', 'auto_merged') joined, c.status = 'auto_merged' itself,
               c.status = 'pending' or c.decided_by is not null asked, date_trunc('week', (c.found_at at time zone 'Asia/Nicosia')::date)::date wk
          from public.dup_checks c where c.kind in ('show', 'overlap', 'next_day') and c.found_at >= d0 and c.status in ('merged', 'auto_merged', 'not_dup', 'pending')),
  dw as (select wk, (count(*) filter (where itself))::int joined, (count(*) filter (where asked))::int asked from d group by wk),
  c as (select public._src_group(src) site, count(*)::int copies from d where joined and src is not null group by 1),
  -- every show a source gave us in that time, the joined ones included
  g as (select public._src_group(e.source) site, count(*)::int shows from public.events e where e.created_at >= d0 and e.fixture_id is null and e.source is not null group by 1)
  select jsonb_build_object('week', w0,
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('week', wk, 'listed', coalesce(w.listed, 0), 'have', coalesce(w.have, 0), 'sites', coalesce(w.sites, '[]'::jsonb),
                         'joined', coalesce(dw.joined, 0), 'asked', coalesce(dw.asked, 0)) order by wk desc) from w full join dw using (wk)), '[]'::jsonb),
    'copies', coalesce((select jsonb_agg(jsonb_build_object('site', c.site, 'copies', c.copies, 'shows', c.copies + coalesce(g.shows, 0)) order by c.copies desc, c.site)
                          from c left join g using (site)), '[]'::jsonb),
    'no_source', (select count(*) from d where joined and src is null)) into res;
  return res;
end $function$;

revoke all on function public._src_label(text), public._show_sites(text, date, text, text, boolean), public._day_marks(text), public._other_day(text, text), public._title_tells(text, text), public._next_day_pairs(date), public._remind_again(uuid, uuid[]), public._keep_right_day(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public._src_label(text), public._show_sites(text, date, text, text, boolean), public._day_marks(text), public._other_day(text, text), public._title_tells(text, text), public._next_day_pairs(date), public._remind_again(uuid, uuid[]), public._keep_right_day(uuid, uuid)
  to service_role;
