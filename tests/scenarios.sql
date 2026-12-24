-- What happens when shows come in: made-up places, acts and listings go through the real functions of a private copy, and each line that
-- goes wrong prints FAIL. Run it with tools/localdb/fresh.sh. It writes, so it refuses to run anywhere but in that copy ("cn").
\set ON_ERROR_STOP 1
\set QUIET 1
do $$ begin if current_database() <> 'cn' then raise exception 'only on a private copy: tools/localdb/fresh.sh'; end if; end $$;
create or replace function pg_temp.ok(c boolean, what text) returns void language plpgsql as $$ begin if c is not true then raise warning 'FAIL %', what; else raise notice 'ok   %', what; end if; end $$;
create or replace function pg_temp.asadmin() returns void language sql as $$ select set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000001","role":"authenticated"}', false) $$;
-- the test places and people
set session_replication_role = replica;
insert into public.venues (id, name, district, kind) values ('t-one', 'Test One Bar', 'Limassol', 'bar'), ('t-two', 'Test Two Bar', 'Limassol', 'bar'), ('t-hall', 'Test Municipal Theatre', 'Limassol', 'event_venue'), ('t-three', 'Test Three Bar', 'Limassol', 'bar'), ('t-dup', 'Test Three Pub', 'Limassol', 'bar'), ('t-marina', 'Test Marina', 'Limassol', 'event_venue');
insert into public.acts (id, name) values ('t-act', 'Zed Blackwood'), ('t-act2', 'Mona Rivers');
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000002') on conflict do nothing;
insert into public.profiles (id, username) values ('00000000-0000-4000-8000-000000000002', 'TestFan') on conflict do nothing;
set session_replication_role = origin;
do $$
declare d date := (now() at time zone 'Asia/Nicosia')::date + 10; n int; r jsonb; e public.events; e2 public.events; c public.dup_checks; k uuid; xid uuid; i int;
begin
  perform pg_temp.asadmin();
  -- 1. two listings, one night, one bar: other names, same start
  n := public._sched_save('t-one', jsonb_build_array(jsonb_build_object('date', d, 'title', 'Live music', 'time', '21:00', 'url', 'https://a.example/1')), true, 'onradar.events');
  perform pg_temp.ok(n = 1, 'listing 1 added');
  n := public._sched_save('t-one', jsonb_build_array(jsonb_build_object('date', d, 'title', 'Zed Blackwood and friends', 'time', '21:00', 'url', 'https://b.example/1', 'acts', jsonb_build_array('Zed Blackwood'))), true, 'info.cy');
  perform pg_temp.ok(n = 1, 'listing 2 added first (other name, same start)');
  r := public._dup_scan_shows(false);
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-one' and event_date=d) = 1, 'then folded into one: ' || (r-'would')::text);
  select * into e from public.events where venue_id='t-one' and event_date=d;
  perform pg_temp.ok(e.title = 'Zed Blackwood and friends' and 't-act' = any(e.act_ids), 'the show got the name and the act: ' || e.title || ' ' || coalesce(e.act_ids::text,'-'));
  select * into c from public.dup_checks where venue_id='t-one' and status='auto_merged';
  perform pg_temp.ok(c.undo is not null and c.title_key is not null and c.reason='same place and same start time', 'logged with a way back: ' || coalesce(c.dropped_label,'?') || ' / ' || coalesce(c.reason,'?'));
  -- a second morning: neither listing comes back
  n := public._sched_save('t-one', jsonb_build_array(jsonb_build_object('date', d, 'title', 'Live music', 'time', '21:00', 'url', 'https://a.example/1')), true, 'onradar.events')
     + public._sched_save('t-one', jsonb_build_array(jsonb_build_object('date', d, 'title', 'Zed Blackwood and friends', 'time', '21:00')), true, 'info.cy');
  perform pg_temp.ok(n = 0, 'the next morning nothing new comes in');
  -- undo
  r := public.admin_dup_list('shows');
  perform pg_temp.ok((select (j->>'undo')::boolean from jsonb_array_elements(r->'recent') j where (j->>'id')::bigint = c.id), 'the list offers Undo');
  r := public.admin_dup_undo(c.id);
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-one' and event_date=d) = 2, 'undo: two shows again: ' || r::text);
  perform pg_temp.ok((select string_agg(title || ':' || cardinality(act_ids), ', ' order by title) from public.events where venue_id='t-one' and event_date=d) = 'Live music:0, Zed Blackwood and friends:1', 'undo: each has its own name and act: ' || (select string_agg(title || ':' || cardinality(act_ids), ', ' order by title) from public.events where venue_id='t-one' and event_date=d));
  r := public._dup_scan_shows(false);
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-one' and event_date=d) = 2, 'and the next check leaves them alone');
  perform pg_temp.ok((select status from public.dup_checks where id=c.id) = 'not_dup', 'remembered as two shows');
  begin r := public.admin_dup_undo(c.id); perform pg_temp.ok(false, 'undo twice must fail'); exception when others then perform pg_temp.ok(sqlerrm='cannot_undo', 'undo twice is refused: '||sqlerrm); end;

  -- 2. the same show, spelled another way, with the time and link ours lacks
  insert into public.events (venue_id, title, event_date, time_text, source, muse_id) values ('t-two', 'Etismos live', d, 'Time to be confirmed', 'a public listing (Facebook post)', 'CNE-T1') returning id into k;
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d, 'title', 'ΕΘΙΣΜΟΣ', 'time', '22:30', 'url', 'https://c.example/9', 'acts', jsonb_build_array('Mona Rivers'))), true, 'onradar.events');
  select * into e from public.events where id = k;
  perform pg_temp.ok(n = 0 and e.time_text = '22:30' and e.source_url = 'https://c.example/9' and 't-act2' = any(e.act_ids), 'missing time, link and act filled in: ' || e.time_text || ' ' || coalesce(e.source_url,'-') || ' ' || e.act_ids::text);
  -- 3. cancelled, and a listing still has it
  update public.events set cancelled_at = now() where id = k;
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d, 'title', 'Ethismos in Limassol', 'time', '22:30')), true, 'Cyprus.bz');
  perform pg_temp.ok(n = 0, 'a cancelled show does not come back');
  perform pg_temp.ok((select cancelled_at is not null from public.events where id=k), 'and stays cancelled');

  -- 4. the bar's own website moves its show
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d+1, 'title', 'Quiz with Bob', 'time', '20:00'), jsonb_build_object('date', d+2, 'title', 'Open mic', 'time', '19:00')), false, 'venue website');
  perform pg_temp.ok(n = 2, 'website: two shows in');
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d+1, 'title', 'Quiz with Bob', 'time', '21:30'), jsonb_build_object('date', d+2, 'title', 'Open mic', 'time', '19:00')), false, 'venue website');
  select * into e from public.events where venue_id='t-two' and event_date=d+1;
  perform pg_temp.ok(n = 0 and e.time_text='21:30' and (select count(*) from public.events where venue_id='t-two' and event_date=d+1)=1, 'website: new time, same show: ' || coalesce(e.update_msg,'-'));
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d+1, 'title', 'Quiz with Bob', 'time', '21:30'), jsonb_build_object('date', d+1, 'title', 'Quiz with Bob', 'time', '18:00'), jsonb_build_object('date', d+2, 'title', 'Open mic', 'time', '19:00')), false, 'venue website');
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-two' and event_date=d+1)=2, 'website: two sittings of one quiz stay two: +' || n);
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d+1, 'title', 'Quiz with Bob', 'time', '21:30'), jsonb_build_object('date', d+1, 'title', 'Quiz with Bob', 'time', '18:00'), jsonb_build_object('date', d+2, 'title', 'Open mic', 'time', '19:00')), false, 'venue website');
  perform pg_temp.ok(n = 0 and (select count(*) from public.events where venue_id='t-two' and event_date=d+1)=2, 'website: and nothing changes the next day');

  -- 5. a listing's copy meets the bar's own website: the website wins
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d+5, 'title', 'Mona Rivers in concert', 'time', '20:00', 'url', 'https://a.example/m')), true, 'onradar.events');
  n := public._sched_save('t-two', jsonb_build_array(jsonb_build_object('date', d+5, 'title', 'Mona Rivers live', 'time', '20:30', 'url', 'https://bar.example/')), false, 'venue website');
  perform pg_temp.ok(n = 1, 'website version added beside the listing');
  r := public._dup_scan_shows(false);
  select * into e from public.events where venue_id='t-two' and event_date=d+5;
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-two' and event_date=d+5)=1 and e.source='venue website' and e.time_text='20:30' and e.title='Mona Rivers live', 'one show, the website''s: ' || e.title || ' ' || e.time_text || ' ' || e.source);

  -- 6. a theatre has several things on: ask, don't merge
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-hall', 'Frost Nixon', d, '20:00', 'onradar.events'), ('t-hall', 'Peter Pan', d, '20:00', 'Cyprus.bz'), ('t-hall', 'Frost Nixon', d+7, '20:00', 'onradar.events'), ('t-hall', 'Peter Pan', d+7, '20:00', 'Cyprus.bz');
  r := public._dup_scan_shows(false);
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-hall') = 4, 'theatre: nothing merged');
  perform pg_temp.ok((select count(*) from public.dup_checks where venue_id='t-hall' and status='pending') = 1, 'theatre: one question for the two dates');
  -- the answer counts for the other date
  select * into c from public.dup_checks where venue_id='t-hall' and status='pending';
  r := public.admin_dup_decide(c.id, 'merge', c.a_id);
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-hall') = 2, 'theatre: "same show" also settles the other date: ' || r::text);
  -- and can be undone
  r := public.admin_dup_undo(c.id);
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-hall') = 3, 'theatre: undone for that date');

  -- 7. merged by hand from the show page, then undone; people going and calendars follow
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-one', 'Alpha', d+3, '20:00', 'onradar.events') returning id into k;
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-one', 'Omega', d+3, '23:00', 'onradar.events') returning id into xid;
  insert into public.going (user_id, event_id) values ('00000000-0000-4000-8000-000000000002', xid);
  r := public.admin_show_merge(k, xid);
  perform pg_temp.ok((select count(*) from public.going where event_id = k) = 1, 'by hand: who was going moves along');
  select * into c from public.dup_checks where kept_id = k::text and status='merged';
  r := public.admin_dup_undo(c.id);
  perform pg_temp.ok((select count(*) from public.events where id in (k,xid)) = 2, 'by hand: undone');
  -- 8. an owner's or act's show: never touched by a listing
  insert into public.events (venue_id, title, event_date, time_text, source, posted_by) values ('t-three', 'Our birthday party', d+4, '21:00', 'owner', '00000000-0000-4000-8000-000000000002') returning id into k;
  n := public._sched_save('t-three', jsonb_build_array(jsonb_build_object('date', d+4, 'title', 'Zed Blackwood', 'time', '21:00', 'acts', jsonb_build_array('Zed Blackwood'), 'url', 'https://z.example/')), true, 'onradar.events');
  r := public._dup_scan_shows(false);
  select * into e from public.events where venue_id='t-three' and event_date=d+4;
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-three' and event_date=d+4)=1 and e.id = k and e.title='Our birthday party' and e.source_url is null, 'owner''s show wins and keeps its name: ' || e.title || ' acts ' || e.act_ids::text || ' link ' || coalesce(e.source_url,'-'));
  -- 9. taken off by the team: a listing doesn't bring it back, and it isn't counted as new
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-one', 'Lawyers dinner', d+6, '20:00', 'onradar.events') returning id into k;
  perform public.admin_show_remove(k, 'other', 'not a night out');
  n := public._sched_save('t-one', jsonb_build_array(jsonb_build_object('date', d+6, 'title', 'Lawyers dinner', 'time', '20:00')), true, 'onradar.events');
  perform pg_temp.ok(n = 0 and not exists (select 1 from public.events where venue_id='t-one' and event_date=d+6 and cancelled_at is null), 'taken off by the team: stays off, counted as ' || n);

  -- 10. Muse's file: doubles go straight away
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-three', 'Zed Blackwood live', d+8, '21:00', 'onradar.events'), ('t-three', 'Live music', d+9, '20:00', 'onradar.events'), ('t-marina', 'Test Marina Santa Run', d+8, '16:00', 'onradar.events'), ('t-three', 'Mona Rivers', d+7, 'Time to be confirmed', 'Cyprus.bz');
  r := public._muse_run(jsonb_build_object('run_id', 'test-daily-1', 'kind', 'daily', 'payload', jsonb_build_object('events', jsonb_build_array(
     jsonb_build_object('muse_id', 'CNE-X1', 'venue_id', 't-three', 'date', d+8, 'title', 'Live music with Zed Blackwod', 'time', '21:30', 'source', 'Facebook post', 'source_url', 'https://fb.example/1'),
     jsonb_build_object('muse_id', 'CNE-X2', 'venue_id', 't-three', 'date', d+9, 'title', 'Mona Rivers and band', 'time', '20:00', 'source', 'Facebook post', 'source_url', 'https://fb.example/2'),
     jsonb_build_object('muse_id', 'CNE-X3', 'venue_id', 't-marina', 'date', d+8, 'title', 'Test Marina Christmas Market', 'time', 'Time to be confirmed', 'source', 'Facebook post', 'source_url', 'https://fb.example/3'),
     jsonb_build_object('muse_id', 'CNE-X4', 'venue_id', 't-three', 'date', d+7, 'title', 'Mona Rivers acoustic', 'time', '19:00', 'source', 'Facebook post', 'source_url', 'https://fb.example/4')))));
  perform pg_temp.ok((r->'imported'->>'events_matched')::int = 2 and (r->'imported'->>'events_added')::int = 2, 'Muse: two rows were shows we had, two new: ' || (r->'imported')::text);
  perform pg_temp.ok((r->'duplicates'->>'merged')::int >= 1, 'Muse: the check for doubles ran: ' || (r->'duplicates')::text);
  perform pg_temp.ok((select string_agg(title||' '||muse_id, ', ' order by title) from public.events where venue_id='t-three' and event_date in (d+8, d+9)) = 'Mona Rivers and band CNE-X2, Zed Blackwood live CNE-X1', 'Muse: one show each night: ' || (select string_agg(title||' '||coalesce(muse_id,'-'), ', ' order by title) from public.events where venue_id='t-three' and event_date in (d+8, d+9)));
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-marina' and event_date=d+8) = 2, 'Muse: market and run at the marina stay two');
  select * into e from public.events where venue_id='t-three' and event_date=d+7;
  perform pg_temp.ok(e.time_text='19:00' and e.source_url='https://fb.example/4' and e.title='Mona Rivers', 'Muse: the start time we lacked: ' || e.time_text);
  perform pg_temp.ok((select label from public.admin_log where action='muse_import' order by at desc limit 1) like '%already had merged%', 'Muse: said in the log: ' || (select label from public.admin_log where action='muse_import' order by at desc limit 1));
  -- 11. two places merged: their shows and the answers about them follow
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-dup', 'Zed Blackwood', d+8, '21:00', 'info.cy'), ('t-dup', 'Something else', d+11, '21:00', 'info.cy');
  insert into public.dup_checks (kind,a_id,b_id,status,venue_id,title_key,decided_by,decided_at) values ('show','x','y','not_dup','t-dup','a|b','00000000-0000-4000-8000-000000000001',now());
  perform public.admin_merge('venue','t-three','t-dup');
  perform pg_temp.ok((select count(*) from public.events where venue_id='t-three' and event_date=d+8)=1 and (select count(*) from public.events where venue_id='t-three' and event_date=d+11)=1, 'two places merged: the shared show is one');
  perform pg_temp.ok((select venue_id from public.dup_checks where title_key='a|b')='t-three', 'and the answers moved along');
exception when undefined_column or undefined_table then raise warning 'FAIL (setup) %', sqlerrm;
end $$;

-- places the app doesn't know: what Muse says about them (migration 252), and the shows that come back
do $$
declare d date := (now() at time zone 'Asia/Nicosia')::date; r jsonb; say text; n int;
begin
  perform pg_temp.asadmin();
  insert into public.listing_finds (source, ref, title, event_date, time_text, place, district, status)
    select 'test', 'z' || g, 'Zelda Quartet ' || g, d + g, '21:00', 'Zelda''s Cellar', 'limassol', 'rejected' from generate_series(20, 21) g
    union all select 'test', 'q' || g, 'Night ' || g, d + g, '', 'Quayside Yard', 'limassol', 'rejected' from generate_series(1, 21) g
    union all select 'test', 'p' || g, 'Speed dating ' || g, d + g, '', 'Parking 85', 'limassol', 'rejected' from generate_series(1, 2) g;
  perform pg_temp.ok((select count(*) from public.muse_missing_places() where place in ('zelda''s cellar', 'quayside yard', 'parking 85')) = 3, 'places: all three are on Muse''s list');
  -- a title that names another town than the place
  n := (public._listing_save('the onradar.events listing', jsonb_build_array(jsonb_build_object('ref', 'x:town:1', 'title', 'Zed Blackwood Live in Nicosia', 'date', d + 20, 'time', '21:00', 'place', 'Test Two Bar', 'district', 'Limassol')))->>'new')::int;
  perform pg_temp.ok(n = 0 and (select status from public.listing_finds where ref = 'x:town:1') = 'rejected', 'places: "in Nicosia" at a place in Limassol waits');
  n := (public._listing_save('the onradar.events listing', jsonb_build_array(jsonb_build_object('ref', 'x:town:2', 'title', 'Made in Nicosia, live in Limassol', 'date', d + 21, 'time', '21:00', 'place', 'Test Two Bar', 'district', 'Limassol')))->>'new')::int;
  perform pg_temp.ok(n = 1, 'places: two towns in a title, one of them ours');
  r := public._listing_retry(false);
  perform pg_temp.ok((select status from public.listing_finds where ref = 'x:town:1') = 'rejected' and not (r->'places')::text like '%Test Two Bar%', 'places: and the second look leaves it: ' || r::text);
  insert into public.listing_place_answers (place_norm, venue_id, label) values (public._place_norm('Test Two Bar'), 't-two', 'Test Two Bar');
  r := public._listing_retry(false);
  perform pg_temp.ok((select status from public.listing_finds where ref = 'x:town:1') = 'added', 'places: an answer about the place settles it');
  r := public._listing_answers('[{"keys": ["zelda''s cellar"], "venue_id": "t-two"}, {"keys": ["parking 85"], "reason": "A car park"}, {"keys": ["quayside yard"], "reason": "A boat yard"}]');
  perform pg_temp.ok(r->>'linked' = '1' and r->>'said_no' = '2', 'places: one name linked, two times no: ' || r::text);
  r := public._listing_retry(false);
  perform pg_temp.ok((select count(*) from public.events where venue_id = 't-two' and title like 'Zelda Quartet%') = 2, 'places: its two shows come back: ' || r::text);
  perform pg_temp.ok((select reason from public.listing_place_answers where place_norm = 'parking 85') like 'Muse: A car park%', 'places: a no is kept with its reason');
  perform pg_temp.ok(not exists (select 1 from public.muse_missing_places() where place in ('zelda''s cellar', 'quayside yard', 'parking 85')), 'places: Muse isn''t asked again');
  -- from twenty shows on, only the owner can say no
  perform pg_temp.ok(not exists (select 1 from public.listing_place_answers where place_norm = 'quayside yard')
    and exists (select 1 from jsonb_array_elements(public.admin_listing_places()->'review') x where x->>'key' = 'quayside yard' and x->>'muse' = 'A boat yard'), 'places: with twenty shows it waits for the owner, with Muse''s note');
  perform public.admin_listing_place_decide('quayside yard', 'reject', p_reason => 'Not a venue');
  r := public._listing_answers('[{"keys": ["quayside yard"], "venue_id": "t-two"}]');
  perform pg_temp.ok(r->>'linked' = '0' and (select reason from public.listing_place_answers where place_norm = 'quayside yard') = 'Not a venue', 'places: the owner''s answer stands');
  r := public.admin_discovery_score(8);
  perform pg_temp.ok(jsonb_array_length(r->'weeks') > 0, 'weekly score: has this week');
  perform set_config('request.jwt.claims', '{}', false);
  begin r := public.admin_discovery_score(8); say := 'answered'; exception when others then say := sqlerrm; end;
  perform pg_temp.ok(say = 'not_admin', 'weekly score: only for admins: ' || say);
end $$;

-- a bar's website with its programme for the whole year, and days that are marked as closed (migration 259)
do $$
declare d date := (now() at time zone 'Asia/Nicosia')::date; n int; k uuid; fan uuid := '00000000-0000-4000-8000-000000000002'; boss uuid := '00000000-0000-4000-8000-000000000001'; c uuid;
  quiz jsonb := (select jsonb_agg(jsonb_build_object('date', (now() at time zone 'Asia/Nicosia')::date + g, 'title', 'Quiz with Bob', 'time', '8pm', 'url', 'https://prog.example/quiz')) from unnest(array[3, 10, 17]) g);
  zed jsonb := jsonb_build_array(jsonb_build_object('date', (now() at time zone 'Asia/Nicosia')::date + 4, 'title', 'Zed Blackwood', 'time', '9pm', 'url', 'https://prog.example/zed', 'acts', jsonb_build_array('Zed Blackwood')));
begin
  set local session_replication_role = replica;
  insert into public.venues (id, name, district, kind) values ('t-prog', 'Test Programme Bar', 'Limassol', 'bar');
  insert into public.follows (user_id, kind, target_id) values (fan, 'venue', 't-prog');
  set local session_replication_role = origin;
  perform set_config('request.jwt.claims', '{}', false);
  n := public._sched_save('t-prog', quiz || zed);
  perform pg_temp.ok(n = 4 and (select count(*) from public.notifications where user_id = fan and venue_id = 't-prog') = 2, 'programme: four nights in, one message for each name: ' || (select count(*) from public.notifications where user_id = fan and venue_id = 't-prog'));
  n := public._sched_save('t-prog', quiz || zed || jsonb_build_array(quiz->0 || jsonb_build_object('date', d + 24)));
  perform pg_temp.ok(n = 1 and (select count(*) from public.notifications where user_id = fan and venue_id = 't-prog') = 2, 'programme: one more quiz, no message');
  perform pg_temp.ok((select bool_and(source_url like 'https://prog.example/%') from public.events where venue_id = 't-prog'), 'programme: each night links to its own page');
  insert into public.events (venue_id, title, event_date, time_text, source) values ('t-prog', 'Something else', d + 5, '20:00', 'venue website');
  perform pg_temp.ok((select count(*) from public.notifications where user_id = fan and venue_id = 't-prog') = 3, 'programme: shows added another way still tell followers');
  delete from public.events where venue_id = 't-prog' and title = 'Something else';
  -- ours before the check found it: no link, the home page, another site
  insert into public.events (venue_id, title, event_date, time_text, source, source_url) values ('t-prog', 'Karaoke night', d + 6, 'from 8pm · regular weekly slot', 'venue website', null),
    ('t-prog', 'Karaoke', d + 13, 'time not published', 'venue website', 'https://prog.example/'), ('t-prog', 'Karaoke night', d + 20, '20:00', 'venue website', 'https://other.example/e/77');
  n := public._sched_save('t-prog', quiz || zed || (select jsonb_agg(jsonb_build_object('date', d + g, 'title', 'Karaoke', 'time', '8pm', 'url', 'https://prog.example/karaoke')) from unnest(array[6, 13, 20]) g));
  perform pg_temp.ok(n = 0 and (select count(*) from public.events where venue_id = 't-prog' and title like 'Karaoke%' and source_url = 'https://prog.example/karaoke' and public._show_start(event_date, time_text) is not null) = 3, 'programme: older nights get the link and the time');
  n := public._sched_save('t-prog', quiz || zed || jsonb_build_array(jsonb_build_object('date', d + 13, 'title', 'Karaoke', 'time', '8pm'), quiz->0 || jsonb_build_object('date', d + 24)));
  perform pg_temp.ok((select string_agg((e.event_date - d)::text, ',' order by e.event_date) from public.schedule_gone g join public.events e on e.id = g.event_id where g.venue_id = 't-prog' and g.status = 'pending') = '6,20', 'programme: what the website drops is noticed, older nights too: '
    || coalesce((select string_agg((e.event_date - d)::text, ',' order by e.event_date) from public.schedule_gone g join public.events e on e.id = g.event_id where g.venue_id = 't-prog' and g.status = 'pending'), 'none'));
  -- a listing had a show first, under the same name: the website's time and link win, and it's watched
  n := public._sched_save('t-prog', jsonb_build_array(jsonb_build_object('date', d + 30, 'title', 'Mona Rivers', 'time', '21:00', 'url', 'https://list.example/7')), true, 'onradar.events');
  for n in 1..2 loop
    perform public._sched_save('t-prog', quiz || zed || jsonb_build_array(jsonb_build_object('date', d + 13, 'title', 'Karaoke', 'time', '8pm'), jsonb_build_object('date', d + 30, 'title', 'Mona Rivers', 'time', '8:30pm', 'url', 'https://prog.example/mona')));
    perform public._dup_scan_shows(false);
    perform pg_temp.ok((select string_agg(concat_ws(' ', e.time_text, e.source, e.source_url, (select count(*) from public.schedule_finds f where f.event_id = e.id)), ', ') from public.events e where e.venue_id = 't-prog' and e.event_date = d + 30) = '8:30pm venue website https://prog.example/mona 1',
      'programme: the website takes over a listing''s show, check ' || n || ': ' || coalesce((select string_agg(concat_ws(' ', e.time_text, e.source, e.source_url, (select count(*) from public.schedule_finds f where f.event_id = e.id)), ', ') from public.events e where e.venue_id = 't-prog' and e.event_date = d + 30), 'none'));
  end loop;
  -- closed by the team: nothing comes in, until it opens after all
  insert into public.closures (kind, target, from_date, to_date, created_by) values ('venue', 't-prog', d + 40, d + 50, boss) returning id into c;
  n := public._sched_save('t-prog', jsonb_build_array(jsonb_build_object('date', d + 45, 'title', 'Quiz with Bob', 'time', '8pm')), true, 'onradar.events') + public._sched_save('t-prog', jsonb_build_array(jsonb_build_object('date', d + 46, 'title', 'Quiz with Bob', 'time', '8pm')), true);
  perform pg_temp.ok(n = 0 and not exists (select 1 from public.events where venue_id = 't-prog' and event_date between d + 40 and d + 50), 'closed: no shows from listings or the website');
  for n in 1..2 loop
    perform public._sched_save('t-prog', quiz || zed || (select jsonb_agg(jsonb_build_object('date', d + g, 'title', 'Quiz with Bob', 'time', '8pm')) from unnest(array[45, 46]) g));
  end loop;
  perform pg_temp.ok((select string_agg(body, ' / ') from public.notifications where user_id = boss and venue_id = 't-prog' and kind = 'schedule_finds') = 'Test Programme Bar’s website lists 2 shows on days marked as closed in the app: '
    || to_char(d + 45, 'FMDy FMDD FMMon') || ', ' || to_char(d + 46, 'FMDy FMDD FMMon') || '. If it’s open after all, change its “🚪 Closed days” and the next check adds the shows.', 'closed: the team is told once that the website has shows then: '
    || coalesce((select string_agg(body, ' / ') from public.notifications where user_id = boss and venue_id = 't-prog' and kind = 'schedule_finds'), 'no message'));
  insert into public.events (venue_id, title, event_date, time_text, source, posted_by) values ('t-prog', 'Private view', d + 47, '20:00', 'owner', boss) returning id into k;
  perform pg_temp.ok(k is not null, 'closed: the owner can still add one');
  delete from public.closures where id = c;
  n := public._sched_save('t-prog', jsonb_build_array(jsonb_build_object('date', d + 45, 'title', 'Quiz with Bob', 'time', '8pm')), true, 'onradar.events') + public._sched_save('t-prog', jsonb_build_array(jsonb_build_object('date', d + 46, 'title', 'Quiz with Bob', 'time', '8pm')), true);
  perform pg_temp.ok(n = 2, 'closed: open after all, and both come in: ' || n);
  insert into public.closures (kind, target, from_date, to_date) values ('venue', 't-prog', d + 60, d + 70);
  n := public._sched_save('t-prog', jsonb_build_array(jsonb_build_object('date', d + 65, 'title', 'Christmas party', 'time', '8pm')), true, 'onradar.events');
  perform pg_temp.ok(n = 1, 'closed for the winter according to Muse: its party comes in');
end $$;

-- closed days that Muse reports: what was set by hand in the app stays (migration 262)
do $$
declare d date := public.cy_today(); c uuid; r text; it jsonb := jsonb_build_object('kind', 'venue_close', 'venue_id', 't-one', 'note', 'From a file');
begin
  insert into public.closures (kind, target, from_date, to_date, note, created_by) values ('venue', 't-one', d + 10, d + 50, 'Set by hand', '00000000-0000-4000-8000-000000000001') returning id into c;
  r := public._muse_apply_item(it || jsonb_build_object('from', d + 10, 'to', d + 50), false);
  perform pg_temp.ok(r like 'skip: already marked%', 'closed by hand, the same days in the file: ' || r);
  r := public._muse_apply_item(it || jsonb_build_object('from', d + 10, 'to', d + 80), false);
  perform pg_temp.ok(r like 'hold: its closed days were set by hand%', 'closed by hand, other days in the file: ' || r);
  r := public._muse_apply_item(it || jsonb_build_object('from', d + 2, 'to', d + 4), false);
  perform pg_temp.ok(r like 'done%' and (select count(*) from public.closures where target = 't-one') = 2, 'closed by hand later on, a few days before that in the file: ' || r);
  perform pg_temp.ok((select note || ' ' || (to_date - d) from public.closures where id = c) = 'Set by hand 50', 'closed by hand: stays as it was');
  r := public._muse_apply_item(it || jsonb_build_object('from', d + 10, 'to', d + 80), true);
  perform pg_temp.ok(r like 'done%' and (select to_date - d from public.closures where id = c) = 80, 'closed by hand, and an admin agrees with the file: ' || r);
end $$;

-- the same show listed one day apart (migration 263): asked, never joined by itself
set session_replication_role = replica;
insert into public.venues (id, name, district, kind) select 't-nd' || g, 'Day Test ' || g || ' Bar', 'Limassol', 'bar' from generate_series(1, 18) g;
insert into auth.users (id) values ('00000000-0000-4000-8000-000000000003') on conflict do nothing;
insert into public.profiles (id, username) values ('00000000-0000-4000-8000-000000000003', 'TestFan3') on conflict do nothing;
set session_replication_role = origin;
create or replace function pg_temp.show(v text, d date, t text, h text, src text, u text default null, mid text default null) returns uuid language sql as
  $$ insert into public.events (venue_id, event_date, title, time_text, source, source_url, muse_id) values (v, d, t, h, src, u, mid) returning id $$;
create or replace function pg_temp.asked(v text) returns text language sql as
  $$ select coalesce(string_agg(c.reason, ' / ' order by a.event_date), 'nothing') from public.dup_checks c join public.events a on a.id::text = c.a_id where c.kind = 'next_day' and c.status = 'pending' and c.venue_id = v $$;
do $$
declare d date := public.cy_today() + 60; o text := 'the onradar.events listing'; i text := 'the info.cy events listing'; m text := 'a public listing (Some Map)'; fan uuid := '00000000-0000-4000-8000-000000000002'; fan3 uuid := '00000000-0000-4000-8000-000000000003';
        a uuid; b uuid; c public.dup_checks; r jsonb; j jsonb; e public.events; n int; g int; s text; night date := public.cy_night();
begin
  perform pg_temp.asadmin();
  -- 1. two sites say one day, a third the day after
  a := pg_temp.show('t-nd1', d, 'Zed Blackwood in Limassol', '22:00', o, 'https://on.example/1');
  b := pg_temp.show('t-nd1', d + 1, 'Zed Blackwood at Day Test 1', '22:00', m, 'https://map.example/1', 'CNE-ND1');
  update public.events set descr = 'Doors at nine on ' || to_char(d + 1, 'FMDay') || '.' where id = b;
  insert into public.listing_finds (source, ref, title, event_date, venue_id, url, status) values (i, 'nd:1', 'Zed Blackwood live', d, 't-nd1', 'https://info.example/1', 'duplicate');
  -- 2. one site has both nights, whatever another says; 3. the names say two nights; 4. no name in it; 5. other start times
  perform pg_temp.show('t-nd2', d, 'Mona Rivers', '21:00', o), pg_temp.show('t-nd2', d + 1, 'Mona Rivers', '21:00', i);
  insert into public.listing_finds (source, ref, title, event_date, venue_id, status) values (o, 'nd:2', 'Mona Rivers live in Limassol', d + 1, 't-nd2', 'duplicate');
  perform pg_temp.show('t-nd3', d, 'Christmas Eve with Zed Blackwood', '21:00', o), pg_temp.show('t-nd3', d + 1, 'Christmas Day with Zed Blackwood', '21:00', i);
  perform pg_temp.show('t-nd3', d + 9, 'Mona Rivers', '21:00', o), pg_temp.show('t-nd3', d + 10, 'Mona Rivers, second concert', '21:00', i);
  perform pg_temp.show('t-nd4', d, 'Live music', '21:00', o), pg_temp.show('t-nd4', d + 1, 'Live music night', '21:00', i);
  perform pg_temp.show('t-nd4', d + 9, 'Karaoke', '21:00', o), pg_temp.show('t-nd4', d + 10, 'Karaoke', '21:00', i);
  perform pg_temp.show('t-nd5', d, 'Mona Rivers', '16:00', o), pg_temp.show('t-nd5', d + 1, 'Mona Rivers', '20:00', i);
  -- 6. "Sunday 00:00" for Saturday's party; 7. no time on one of them
  perform pg_temp.show('t-nd6', d, 'Zed Blackwood', '22:00', o), pg_temp.show('t-nd6', d + 1, 'Zed Blackwood', '00:00', i);
  perform pg_temp.show('t-nd7', d, 'Opera Gala Celebrate The Love', '20:30', o), pg_temp.show('t-nd7', d + 1, 'Opera Gala: Celebrate the Love', 'time not published', m);
  -- 8. a weekly night, and one site a day off for one week; 9. a run of shows in one week
  for g in 0..3 loop perform pg_temp.show('t-nd8', d + 7 * g, 'Salsa with Mona Rivers', '21:00', o); end loop;
  perform pg_temp.show('t-nd8', d + 8, 'Salsa with Mona Rivers', '21:00', i), pg_temp.show('t-nd8', d + 15, 'Salsa with Mona Rivers', '21:00', i);
  for g in 0..3 loop perform pg_temp.show('t-nd9', d + g, 'Mona Rivers: The Musical', '20:30', o); end loop;
  perform pg_temp.show('t-nd9', d + 4, 'Mona Rivers: The Musical', '20:30', i);
  -- 10. the bar's own website says one of the days; 11. the text gives both
  perform pg_temp.show('t-nd10', d, 'Mona Rivers', '9pm', 'venue website'), pg_temp.show('t-nd10', d + 1, 'Mona Rivers', '21:00', i);
  perform pg_temp.show('t-nd11', d, 'Mona Rivers', '21:00', o), pg_temp.show('t-nd11', d + 1, 'Mona Rivers', '21:00', i);
  update public.events set descr = 'Live on ' || extract(day from d)::int || ' & ' || extract(day from d + 1)::int || ' of the month.' where venue_id = 't-nd11' and event_date = d;
  g := (select count(*) from public.events where venue_id like 't-nd%');
  r := public._dup_scan_shows(true);
  s := (select string_agg(q->>'venue', ',' order by substr(q->>'venue', 5)::int) from jsonb_array_elements(r->'would') q where q->>'what' = 'ask day' and q->>'venue' like 't-nd%');
  perform pg_temp.ok(s = 't-nd1,t-nd6,t-nd7,t-nd8,t-nd10' and not exists (select 1 from public.dup_checks where kind = 'next_day' and venue_id like 't-nd%'), 'a day apart: a trial run says what it would ask and writes nothing: ' || coalesce(s, 'nothing'));
  r := public._dup_scan_shows(false);
  n := (select count(*) from public.dup_checks where kind = 'next_day' and status = 'pending' and venue_id like 't-nd%');
  perform pg_temp.ok(n = 5 and (r->>'next_day')::int >= 5 and (r->>'waiting')::int >= (r->>'next_day')::int, 'a day apart: five questions: ' || n || ' ' || (r - 'would')::text);
  perform pg_temp.ok(pg_temp.asked('t-nd1') = '2 sources say ' || to_char(d, 'Dy FMDD Mon') || ', 1 says ' || to_char(d + 1, 'Dy FMDD Mon'), 'a day apart 1: ' || pg_temp.asked('t-nd1'));
  foreach s in array '{t-nd2,t-nd3,t-nd4,t-nd5,t-nd9,t-nd11}'::text[] loop perform pg_temp.ok(pg_temp.asked(s) = 'nothing', 'a day apart, two real nights at ' || s || ': ' || pg_temp.asked(s)); end loop;
  perform pg_temp.ok(pg_temp.asked('t-nd6') like '1 source says%', 'a day apart 6, midnight: ' || pg_temp.asked('t-nd6'));
  perform pg_temp.ok(pg_temp.asked('t-nd7') like '1 source says%', 'a day apart 7, no time: ' || pg_temp.asked('t-nd7'));
  perform pg_temp.ok(pg_temp.asked('t-nd8') = '1 source says ' || to_char(d + 7, 'Dy FMDD Mon') || ', 1 says ' || to_char(d + 8, 'Dy FMDD Mon') || '. Its other dates: 3 ' || to_char(d, 'FMDay') || 's and 1 ' || to_char(d + 1, 'FMDay'), 'a day apart 8, a weekly night, one date at a time: ' || pg_temp.asked('t-nd8'));
  perform pg_temp.ok(pg_temp.asked('t-nd10') = 'The place’s own website says ' || to_char(d, 'Dy FMDD Mon'), 'a day apart 10: ' || pg_temp.asked('t-nd10'));
  perform pg_temp.ok((select count(*) from public.events where venue_id like 't-nd%') = g, 'a day apart: nothing is joined by itself');

  -- what Admin sees
  select * into c from public.dup_checks where kind = 'next_day' and venue_id = 't-nd1';
  select q into j from jsonb_array_elements(public.admin_dup_list('shows')->'waiting') q where (q->>'id')::bigint = c.id;
  perform pg_temp.ok(j->>'kind' = 'show' and (j->>'next')::boolean and (j->'a'->>'date')::date = d and (j->'b'->>'date')::date = d + 1, 'a day apart: the earlier day comes first in Admin');
  perform pg_temp.ok((select string_agg(x->>'name' || ' ' || (x->>'url'), ', ' order by x->>'name') from jsonb_array_elements(j->'a'->'sites') x) = 'info.cy https://info.example/1, onradar.events https://on.example/1' and j->'b'->'sites'->0->>'name' = 'Some Map',
    'a day apart: with the sites for each day: ' || (j->'a'->'sites')::text);

  -- the answer: the first day is right. One fan was going on the wrong day, another had it in the calendar and was going on the right day too
  insert into public.going (user_id, event_id, remind_at) values (fan, b, public._show_start(d + 1, '22:00') - interval '1 hour'), (fan3, a, public._show_start(d, '22:00') - interval '1 hour');
  insert into public.my_calendar (user_id, event_id) values (fan3, b) on conflict do nothing;
  r := public.admin_dup_decide(c.id, 'merge', a::text);
  select * into e from public.events where id = a;
  perform pg_temp.ok((r->>'told')::int = 2 and not exists (select 1 from public.events where id = b), 'right day: the other day is off, two people told: ' || r::text);
  perform pg_temp.ok(e.source_url = 'https://on.example/1' and e.muse_id is null and e.descr is null and e.event_date = d, 'right day: keeps its own link, and not the other one''s Muse ID or text: ' || concat_ws(' ', e.source_url, e.muse_id, e.descr));
  perform pg_temp.ok((select remind_at from public.going where user_id = fan and event_id = a) = public._show_start(d, '22:00') - interval '1 hour', 'right day: whoever was going is moved, reminder too');
  s := (select string_agg(distinct body, ' | ') from public.notifications where event_id = a and kind = 'show_update');
  perform pg_temp.ok(s = 'Date corrected: “Zed Blackwood in Limassol” at Day Test 1 Bar is on ' || to_char(d, 'FMDay FMDD FMMonth') || ', not ' || to_char(d + 1, 'FMDay FMDD FMMonth') || '. We’ve moved it on your list.', 'right day, the message: ' || coalesce(s, 'none'));
  perform pg_temp.ok((select label from public.admin_log order by at desc, id desc limit 1) = 'Date corrected: Zed Blackwood at Day Test 1 at Day Test 1 Bar is on ' || to_char(d, 'Dy FMDD Mon') || ', not ' || to_char(d + 1, 'Dy FMDD Mon'), 'right day, the activity log: ' || (select label from public.admin_log order by at desc, id desc limit 1));
  select q into j from jsonb_array_elements(public.admin_dup_list('shows')->'recent') q where (q->>'id')::bigint = c.id;
  perform pg_temp.ok((j->>'next')::boolean and (j->>'undo')::boolean and j->>'dropped' like 'Zed Blackwood at Day Test 1 · %', 'right day: under Merged lately, with Undo: ' || (j->>'dropped'));
  n := public._sched_save('t-nd1', jsonb_build_array(jsonb_build_object('date', d + 1, 'title', 'Zed Blackwood at Day Test 1', 'time', '22:00')), true, 'Cyprus.bz');
  insert into public.events (venue_id, event_date, title, time_text, source, muse_id) values ('t-nd1', d + 1, 'Zed Blackwood', '22:00', m, 'CNE-ND1');
  perform pg_temp.ok(n = 0 and not exists (select 1 from public.events where venue_id = 't-nd1' and event_date = d + 1), 'right day: the wrong one stays out, from a listing and from Muse');
  r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd1') = 'nothing', 'right day: not asked again');
  -- undone: it was on both days after all
  r := public.admin_dup_undo(c.id);
  perform pg_temp.ok((select string_agg(title || ' ' || (event_date - d), ', ' order by event_date) from public.events where venue_id = 't-nd1') = 'Zed Blackwood in Limassol 0, Zed Blackwood at Day Test 1 1', 'undone: both days are back');
  perform pg_temp.ok((select remind_at from public.going where user_id = fan and event_id = b) = public._show_start(d + 1, '22:00') - interval '1 hour' and not exists (select 1 from public.going where user_id = fan and event_id = a)
    and exists (select 1 from public.my_calendar where user_id = fan3 and event_id = b) and exists (select 1 from public.going where user_id = fan3 and event_id = a), 'undone: everyone has their own day again');
  s := (select string_agg(p.username || ': ' || n1.body, ' | ' order by p.username) from public.notifications n1 join public.profiles p on p.id = n1.user_id where n1.event_id = b and n1.kind = 'show_update');
  perform pg_temp.ok(s like 'TestFan: “Zed Blackwood at Day Test 1” at Day Test 1 Bar is on % after all. We’ve put that day back on your list. | TestFan3: %', 'undone, the message: ' || coalesce(s, 'none'));
  r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd1') = 'nothing' and (select status || ' ' || (a_id = a::text) from public.dup_checks where id = c.id) = 'not_dup true', 'undone: remembered as two nights');

  -- "It's on both days": not asked again, on other dates neither
  select * into c from public.dup_checks where kind = 'next_day' and venue_id = 't-nd7';
  r := public.admin_dup_decide(c.id, 'not_dup');
  perform pg_temp.show('t-nd7', d + 20, 'Opera Gala Celebrate The Love', '20:30', o), pg_temp.show('t-nd7', d + 21, 'Opera Gala: Celebrate the Love', '20:30', m);
  r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd7') = 'nothing' and (select count(*) from public.events where venue_id = 't-nd7') = 4, 'both days: all stay, and it isn''t asked again');
  select q into j from jsonb_array_elements(public.admin_dup_list('shows')->'recent') q where (q->>'id')::bigint = c.id;
  perform pg_temp.ok(j->'days' = jsonb_build_array(d, d + 1) and (j->>'next')::boolean and j->>'status' = 'not_dup', 'both days: under Merged lately, with the two days: ' || (j->'days')::text);
  -- the later day is the right one
  select * into c from public.dup_checks where kind = 'next_day' and venue_id = 't-nd6';
  r := public.admin_dup_decide(c.id, 'merge', c.b_id);
  perform pg_temp.ok((select string_agg((event_date - d)::text, ',') from public.events where venue_id = 't-nd6') = '1' and (r->>'told')::int = 0, 'the later day is right: ' || r::text);
  -- a weekly night: the next week's date comes up once this one is answered
  select * into c from public.dup_checks where kind = 'next_day' and venue_id = 't-nd8';
  r := public.admin_dup_decide(c.id, 'merge', c.a_id); r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd8') = '1 source says ' || to_char(d + 14, 'Dy FMDD Mon') || ', 1 says ' || to_char(d + 15, 'Dy FMDD Mon') || '. Its other dates are ' || to_char(d, 'FMDay') || 's', 'a weekly night: then the week after: ' || pg_temp.asked('t-nd8'));
  -- cancelled or taken off: the question goes, and comes back with the show
  update public.events set cancelled_at = now() where venue_id = 't-nd10' and event_date = d + 1; r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd10') = 'nothing' and (select status from public.dup_checks where kind = 'next_day' and venue_id = 't-nd10') = 'gone', 'one of them cancelled: no question');
  update public.events set cancelled_at = null where venue_id = 't-nd10' and event_date = d + 1; r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd10') like 'The place%', 'on again: asked again');

  -- the right day was yesterday: nobody is put down for it afterwards
  a := pg_temp.show('t-nd12', night - 1, 'Mona Rivers', '21:00', o); b := pg_temp.show('t-nd12', night, 'Mona Rivers', '21:00', i);
  insert into public.going (user_id, event_id) values (fan, b);
  r := public._dup_scan_shows(false);
  select * into c from public.dup_checks where kind = 'next_day' and venue_id = 't-nd12' and status = 'pending';
  r := public.admin_dup_decide(c.id, 'merge', a::text);
  s := (select body from public.notifications where event_id = a and kind = 'show_update' and user_id = fan);
  perform pg_temp.ok(not exists (select 1 from public.going where user_id = fan and event_id in (a, b)) and s like 'Date corrected: “Mona Rivers” at Day Test 12 Bar was on %. We’ve taken it off your list.', 'the right day has passed: ' || coalesce(s, 'no message'));

  -- a show that's in another question waits for that answer first
  perform pg_temp.show('t-nd13', d, 'Zed Blackwood', '21:00', o), pg_temp.show('t-nd13', d, 'Mona Rivers', '21:30', i), pg_temp.show('t-nd13', d + 1, 'Zed Blackwood', '21:00', m);
  r := public._dup_scan_shows(false);
  select * into c from public.dup_checks where venue_id = 't-nd13' and status = 'pending';
  perform pg_temp.ok(c.kind = 'overlap' and pg_temp.asked('t-nd13') = 'nothing', 'two questions about one show: one at a time, first ' || coalesce(c.kind, 'none'));
  r := public.admin_dup_decide(c.id, 'not_dup'); r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd13') like '1 source says%', 'then the date');

  -- two sites that nearly always had two real nights: only asked when something else speaks for one of the days
  insert into public.dup_checks (kind, a_id, b_id, status, src_pair, decided_at, decided_by) select 'next_day', 'x' || q, 'y' || q, 'not_dup', public._src_pair(o, m), now(), '00000000-0000-4000-8000-000000000001' from generate_series(1, 5) q;
  perform pg_temp.show('t-nd14', d, 'Mona Rivers', '21:00', o), pg_temp.show('t-nd14', d + 1, 'Mona Rivers', '21:00', m); r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd14') = 'nothing', 'learned: these two sites usually have two real nights: ' || pg_temp.asked('t-nd14'));
  insert into public.listing_finds (source, ref, title, event_date, venue_id, status) values (i, 'nd:14', 'Mona Rivers', d + 1, 't-nd14', 'duplicate'); r := public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd14') = '1 source says ' || to_char(d, 'Dy FMDD Mon') || ', 2 say ' || to_char(d + 1, 'Dy FMDD Mon'), 'learned: but a third site makes it a question: ' || pg_temp.asked('t-nd14'));
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-4000-8000-000000000002","role":"authenticated"}', false);
  begin perform public.admin_dup_decide(c.id, 'not_dup'); perform pg_temp.ok(false, 'only an admin answers'); exception when others then perform pg_temp.ok(sqlerrm = 'not_admin', 'only an admin answers: ' || sqlerrm); end;
end $$;

-- whoever saved a show hears of it when it moves, and the reminder moves along (migration 264)
set session_replication_role = replica;
insert into public.venues (id, name, district, kind) select 't-mv' || g, 'Move Test ' || g || ' Bar', 'Limassol', 'bar' from generate_series(1, 12) g;
set session_replication_role = origin;
create or replace function pg_temp.saved(ev uuid) returns void language sql as  -- one fan is going, the other has it in the calendar only
  $$ insert into public.going (user_id, event_id, remind_at) select '00000000-0000-4000-8000-000000000002', e.id, coalesce(public._show_start(e.event_date, e.time_text) - interval '1 hour', (e.event_date + time '18:00') at time zone 'Asia/Nicosia') from public.events e where e.id = ev;
     insert into public.my_calendar (user_id, event_id) values ('00000000-0000-4000-8000-000000000003', ev) $$;
create or replace function pg_temp.said(ev uuid, fan int default 2) returns text language sql as  -- every message this fan had about this show
  $$ select coalesce(string_agg(n.body, ' | ' order by n.created_at), 'nothing') from public.notifications n where n.event_id = ev and n.kind = 'show_update' and n.user_id = ('00000000-0000-4000-8000-00000000000' || fan)::uuid $$;
create or replace function pg_temp.rings(ev uuid) returns text language sql as
  $$ select coalesce((select coalesce(to_char(g.remind_at at time zone 'Asia/Nicosia', 'YYYY-MM-DD HH24:MI'), 'no reminder') from public.going g where g.event_id = ev and g.user_id = '00000000-0000-4000-8000-000000000002'), 'not going') $$;
create or replace function pg_temp.dt(d date) returns text language sql as $$ select to_char(d, 'FMDay FMDD FMMonth') $$;
do $$
declare d date := public.cy_today() + 40; w text := 'venue website'; m text := 'a public listing (Some Map)'; o text := 'the onradar.events listing'; fan uuid := '00000000-0000-4000-8000-000000000002'; fan3 uuid := '00000000-0000-4000-8000-000000000003';
        a uuid; b uuid; c uuid; f uuid; r text; j jsonb; e public.events; n int; night date := public.cy_night();
begin
  perform set_config('request.jwt.claims', '', false);
  -- 1. Muse changes a show: another time, then another day, then another place, then only the words
  a := pg_temp.show('t-mv1', d, 'Mona Rivers', '20:00', m); perform pg_temp.saved(a);
  r := public._muse_apply_item(jsonb_build_object('kind', 'event_change', 'event_id', a, 'set', jsonb_build_object('time', '21:00')));
  perform pg_temp.ok(r like 'done%' and pg_temp.said(a) = '“Mona Rivers” at Move Test 1 Bar on ' || pg_temp.dt(d) || ' now starts at 21:00, not 20:00. We’ll remind you an hour before.', 'Muse, another time: ' || pg_temp.said(a));
  perform pg_temp.ok(pg_temp.said(a, 3) = '“Mona Rivers” at Move Test 1 Bar on ' || pg_temp.dt(d) || ' now starts at 21:00, not 20:00.', 'in the calendar only: told, no word about a reminder: ' || pg_temp.said(a, 3));
  perform pg_temp.ok(pg_temp.rings(a) = d || ' 20:00', 'the reminder follows: ' || pg_temp.rings(a));
  delete from public.notifications where event_id = a;
  r := public._muse_apply_item(jsonb_build_object('kind', 'event_change', 'event_id', a, 'set', jsonb_build_object('date', d + 1)));
  perform pg_temp.ok(pg_temp.said(a, 3) = '“Mona Rivers” at Move Test 1 Bar is now on ' || pg_temp.dt(d + 1) || ', not ' || pg_temp.dt(d) || '.' and pg_temp.rings(a) = (d + 1) || ' 20:00', 'Muse, another day: ' || pg_temp.said(a, 3) || ' ' || pg_temp.rings(a));
  delete from public.notifications where event_id = a;
  r := public._muse_apply_item(jsonb_build_object('kind', 'event_change', 'event_id', a, 'set', jsonb_build_object('date', d + 2, 'time', '19:30')));
  perform pg_temp.ok(pg_temp.said(a) = '“Mona Rivers” at Move Test 1 Bar is now on ' || pg_temp.dt(d + 2) || ' at 19:30, not ' || pg_temp.dt(d + 1) || ' at 21:00. We’ll remind you an hour before.' and pg_temp.rings(a) = (d + 2) || ' 18:30', 'Muse, day and time: ' || pg_temp.said(a));
  delete from public.notifications where event_id = a;
  r := public._muse_apply_item(jsonb_build_object('kind', 'event_change', 'event_id', a, 'set', jsonb_build_object('venue_id', 't-mv2')));
  perform pg_temp.ok(pg_temp.said(a, 3) = '“Mona Rivers” on ' || pg_temp.dt(d + 2) || ' is now at Move Test 2 Bar, not Move Test 1 Bar.', 'Muse, another place: ' || pg_temp.said(a, 3));
  delete from public.notifications where event_id = a;
  r := public._muse_apply_item(jsonb_build_object('kind', 'event_change', 'event_id', a, 'set', jsonb_build_object('venue_id', 't-mv1', 'date', d, 'time', '20:00')));
  perform pg_temp.ok(pg_temp.said(a, 3) = '“Mona Rivers” is now at Move Test 1 Bar on ' || pg_temp.dt(d) || ' at 20:00, not at Move Test 2 Bar on ' || pg_temp.dt(d + 2) || ' at 19:30.', 'Muse, everything at once: ' || pg_temp.said(a, 3));
  delete from public.notifications where event_id = a;
  r := public._muse_apply_item(jsonb_build_object('kind', 'event_change', 'event_id', a, 'set', jsonb_build_object('title', 'Mona Rivers and band', 'time', '8pm', 'descr', 'Doors at seven.')));
  perform pg_temp.ok(r like 'done%' and pg_temp.said(a) = 'nothing' and pg_temp.said(a, 3) = 'nothing', 'other words, same start: nobody is told: ' || pg_temp.said(a));

  -- 2. a start that isn't published any more, and comes back: the last one known stays the reminder, and nothing is said twice
  update public.events set time_text = 'time not published' where id = a;
  perform pg_temp.ok(pg_temp.said(a) = 'nothing' and pg_temp.rings(a) = d || ' 19:00', 'the start disappears: no message, the reminder stays: ' || pg_temp.rings(a));
  update public.events set time_text = '20:30' where id = a; update public.events set time_text = 'time not published' where id = a; update public.events set time_text = '20:30' where id = a;
  perform pg_temp.ok(pg_temp.said(a, 3) = '“Mona Rivers and band” at Move Test 1 Bar on ' || pg_temp.dt(d) || ' starts at 20:30.' and pg_temp.rings(a) = d || ' 19:30', 'the start becomes known, twice: said once: ' || pg_temp.said(a, 3));
  delete from public.notifications where event_id = a;
  update public.events set event_date = d + 1, time_text = 'time not published' where id = a;
  perform pg_temp.ok(pg_temp.said(a) = '“Mona Rivers and band” at Move Test 1 Bar is now on ' || pg_temp.dt(d + 1) || ', not ' || pg_temp.dt(d) || '. We’ll remind you at 6pm that day.' and pg_temp.rings(a) = (d + 1) || ' 18:00', 'another day, start unknown: ' || pg_temp.said(a));
  delete from public.notifications where event_id = a;

  -- 3. a quiet data fix, a cancelled show, a night that's over, a show nobody saved, a start after midnight
  perform set_config('cn.quiet_shows', '1', true); update public.events set event_date = d, time_text = '22:00' where id = a; perform set_config('cn.quiet_shows', '', true);
  perform pg_temp.ok(pg_temp.said(a) = 'nothing' and pg_temp.rings(a) = d || ' 21:00', 'a quiet data fix: nobody hears, the reminder follows: ' || pg_temp.rings(a));
  update public.events set time_text = '00:30' where id = a;
  perform pg_temp.ok(pg_temp.said(a, 3) like '% on ' || pg_temp.dt(d) || ' now starts at 00:30, not 22:00.' and pg_temp.rings(a) = d || ' 23:30', 'half past midnight belongs to the same night: ' || pg_temp.said(a, 3) || ' ' || pg_temp.rings(a));
  delete from public.notifications where event_id = a;
  update public.events set cancelled_at = now() where id = a; delete from public.notifications where event_id = a; update public.events set event_date = d + 3 where id = a;
  perform pg_temp.ok(pg_temp.said(a) = 'nothing', 'cancelled already: nothing about a new day');
  b := pg_temp.show('t-mv3', night - 3, 'Mona Rivers', '20:00', m); perform pg_temp.saved(b); update public.events set event_date = night - 2 where id = b;
  perform pg_temp.ok(pg_temp.said(b) = 'nothing', 'both nights are over: nothing');
  b := pg_temp.show('t-mv3', night + 1, 'Mona Rivers', '20:00', m); perform pg_temp.saved(b); update public.events set event_date = night - 1 where id = b;
  perform pg_temp.ok(pg_temp.said(b) = '“Mona Rivers” at Move Test 3 Bar was on ' || pg_temp.dt(night - 1) || ', not ' || pg_temp.dt(night + 1) || '.' and pg_temp.rings(b) = 'no reminder', 'the right night has passed: ' || pg_temp.said(b));
  b := pg_temp.show('t-mv3', d, 'Move Test 3 Bar: Mona Rivers', '20:00', m); perform pg_temp.saved(b); update public.events set time_text = '19:00' where id = b;
  perform pg_temp.ok(pg_temp.said(b, 3) = '“Move Test 3 Bar: Mona Rivers” on ' || pg_temp.dt(d) || ' now starts at 19:00, not 20:00.', 'the place isn''t named twice: ' || pg_temp.said(b, 3));

  -- 4. changed in the app by the team: one message each, in the words the app always used
  delete from public.notifications where event_id = b;
  perform pg_temp.asadmin(); n := public.edit_shows(array[b], 'Move Test 3 Bar: Mona Rivers', '18:00', d + 1);
  perform pg_temp.ok(n = 1 and (select count(*) from public.notifications where event_id = b and kind = 'show_update' and user_id in (fan, fan3)) = 2 and pg_temp.said(b) like '%moved to ' || pg_temp.dt(d + 1) || ', time now 18:00.' and pg_temp.rings(b) = (d + 1) || ' 17:00', 'edited in the app: told once: ' || pg_temp.said(b));
  perform pg_temp.ok(coalesce(current_setting('cn.quiet_shows', true), '') = '', 'and not kept quiet afterwards');

  -- 5. two copies become one: whoever had only the copy that goes
  a := pg_temp.show('t-mv4', d, 'Mona Rivers live', '21:00', w); b := pg_temp.show('t-mv4', d, 'An evening with Mona Rivers', '20:00', o); perform pg_temp.saved(b);
  perform public.admin_show_merge(a, b);
  perform pg_temp.ok(pg_temp.said(a) = '“An evening with Mona Rivers” at Move Test 4 Bar on ' || pg_temp.dt(d) || ' now starts at 21:00, not 20:00. We’ll remind you an hour before.' and pg_temp.rings(a) = d || ' 20:00', 'a copy with another start: ' || pg_temp.said(a));
  a := pg_temp.show('t-mv5', d, 'Mona Rivers', '21:00', w); b := pg_temp.show('t-mv5', d, 'Mona Rivers', '9pm', o); perform pg_temp.saved(b); perform public.admin_show_merge(a, b);
  perform pg_temp.ok(pg_temp.said(a) = 'nothing' and pg_temp.rings(a) = d || ' 20:00', 'a copy with the same start: nothing to tell');
  a := pg_temp.show('t-mv5', d + 1, 'Mona Rivers', 'time not published', w); b := pg_temp.show('t-mv5', d + 1, 'Mona Rivers', '9pm', o);
  insert into public.going (user_id, event_id, remind_at) values (fan, a, (d + 1 + time '18:00') at time zone 'Asia/Nicosia'), (fan3, b, (d + 1 + time '20:00') at time zone 'Asia/Nicosia'); perform public.admin_show_merge(a, b);
  perform pg_temp.ok(pg_temp.said(a) like '% starts at 21:00. We’ll remind you an hour before.' and pg_temp.said(a, 3) = 'nothing' and pg_temp.rings(a) = (d + 1) || ' 20:00', 'the copy knew the start: news for one, not for the other: ' || pg_temp.said(a) || ' / ' || pg_temp.said(a, 3));
  a := pg_temp.show('t-mv5', d + 2, 'Mona Rivers', '21:00', w); b := pg_temp.show('t-mv6', d + 2, 'Mona Rivers', '21:00', o); perform pg_temp.saved(b); perform public.admin_show_merge(a, b);
  perform pg_temp.ok(pg_temp.said(a, 3) = '“Mona Rivers” on ' || pg_temp.dt(d + 2) || ' is now at Move Test 5 Bar, not Move Test 6 Bar.', 'the copy was at the wrong place: ' || pg_temp.said(a, 3));

  -- 6. two listings of one place are merged: the shows haven't gone anywhere, one of them listed at both
  a := pg_temp.show('t-mv7', d, 'Mona Rivers', '21:00', o); b := pg_temp.show('t-mv8', d, 'Mona Rivers', '21:00', w); c := pg_temp.show('t-mv8', d + 4, 'Zed Blackwood', '21:00', o);
  perform pg_temp.saved(a); perform pg_temp.saved(c); j := public.admin_merge('venue', 't-mv7', 't-mv8');
  select * into e from public.events where venue_id = 't-mv7' and event_date = d;
  perform pg_temp.ok((select count(*) from public.events where venue_id = 't-mv7') = 2 and e.id = b and pg_temp.said(b) = 'nothing' and pg_temp.said(c) = 'nothing' and pg_temp.rings(b) = d || ' 20:00' and pg_temp.rings(c) = (d + 4) || ' 20:00',
    'two listings of one place: nobody is told, the reminders stay: ' || pg_temp.said(b) || ' / ' || pg_temp.said(c));
  perform pg_temp.ok((select new_id from public.moved_profiles where kind = 'venue' and old_id = 't-mv8') = 't-mv7' and not exists (select 1 from public.venues where id = 't-mv8'), 'and links to the old place still lead to the new one');

  -- 7. a match: bars showing it follow the kick-off, a bar with its own time or its own website doesn't
  insert into public.fixtures (sport, competition, home, away, title, kickoff) values ('football', 'Test League', 'Reds', 'Blues', 'Reds v Blues', (d + time '17:30') at time zone 'Asia/Nicosia') returning id into f;
  insert into public.events (venue_id, event_date, title, time_text, source, fixture_id) values ('t-mv9', d, 'Showing: Reds v Blues', '17:30', 'the venue', f) returning id into a;
  insert into public.events (venue_id, event_date, title, time_text, source, fixture_id) values ('t-mv10', d, 'Reds v Blues, quiz first', '16:00', 'owner', f) returning id into b;
  insert into public.events (venue_id, event_date, title, time_text, source, fixture_id) values ('t-mv11', d, 'Reds v Blues', '17:30', w, f) returning id into c;
  perform pg_temp.saved(a); perform pg_temp.saved(b); perform pg_temp.saved(c);
  update public.fixtures set kickoff = (d + 1 + time '20:00') at time zone 'Asia/Nicosia' where id = f;
  perform pg_temp.ok(pg_temp.said(a) = '“Reds v Blues” at Move Test 9 Bar is now on ' || pg_temp.dt(d + 1) || ' at 20:00, not ' || pg_temp.dt(d) || ' at 17:30. We’ll remind you an hour before.' and pg_temp.rings(a) = (d + 1) || ' 19:00'
    and (select fixture_id from public.events where id = a) = f, 'a match moves: ' || pg_temp.said(a));
  perform pg_temp.ok(pg_temp.said(b) = 'nothing' and pg_temp.said(c) = 'nothing' and (select time_text from public.events where id = b) = '16:00' and (select event_date from public.events where id = c) = d, 'a match moves: not where the bar has its own time or website');
  delete from public.notifications where event_id = a;
  update public.fixtures set time_tbc = true where id = f;
  perform pg_temp.ok((select time_text from public.events where id = a) = 'Time to be confirmed' and pg_temp.said(a) = 'nothing' and pg_temp.rings(a) = (d + 1) || ' 19:00', 'kick-off to be confirmed: nothing to tell yet');
  perform public.admin_fixture_save(jsonb_build_object('id', f, 'kickoff', ((d + 1 + time '00:30') at time zone 'Asia/Nicosia')::text, 'tbc', false));
  perform pg_temp.ok(pg_temp.said(a) = '“Reds v Blues” at Move Test 9 Bar is now on ' || pg_temp.dt(d) || ' at 00:30, not ' || pg_temp.dt(d + 1) || '. We’ll remind you an hour before.' and pg_temp.rings(a) = d || ' 23:30', 'moved by hand in Admin, after midnight: told once: ' || pg_temp.said(a));
  update public.fixtures set note = 'Neutral ground' where id = f;
  perform pg_temp.ok(pg_temp.said(a) not like '% | %', 'a note on the match: nothing more');
end $$;

-- the bar's own website moves a show (migration 264)
create or replace function pg_temp.site(v text, variadic items text[]) returns int language sql as  -- each item: 'days from today|title|time'
  $$ select public._sched_save(v, (select jsonb_agg(jsonb_build_object('date', public.cy_today() + split_part(i, '|', 1)::int, 'title', split_part(i, '|', 2), 'time', nullif(split_part(i, '|', 3), ''), 'url', 'https://bar.example/shows')) from unnest(items) i)) $$;
create or replace function pg_temp.list(v text) returns text language sql as
  $$ select coalesce(string_agg((e.event_date - public.cy_today()) || ' ' || e.title || ' ' || e.time_text || case when e.cancelled_at is null then '' else ' cancelled' end, ', ' order by e.event_date, e.title), 'empty') from public.events e where e.venue_id = v $$;
do $$
declare t date := public.cy_today(); a uuid; b uuid; n int; r text;
begin
  perform set_config('request.jwt.claims', '', false);
  insert into public.venues (id, name, district, kind) select 't-ws' || g, 'Site Test ' || g || ' Bar', 'Limassol', 'bar' from generate_series(1, 9) g;
  -- another time
  n := pg_temp.site('t-ws1', '10|Zed Blackwood|20:00', '30|New Year Party|21:00'); select id into a from public.events where venue_id = 't-ws1' and event_date = t + 10; perform pg_temp.saved(a);
  n := pg_temp.site('t-ws1', '10|Zed Blackwood|21:30', '30|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws1') = '10 Zed Blackwood 21:30, 30 New Year Party 21:00' and pg_temp.said(a, 3) = '“Zed Blackwood” at Site Test 1 Bar on ' || pg_temp.dt(t + 10) || ' now starts at 21:30, not 20:00.' and pg_temp.rings(a) = (t + 10) || ' 20:30', 'website, another time: ' || pg_temp.said(a, 3));
  -- another day, then back again; a listing that still has the old day stays out
  delete from public.notifications where event_id = a;
  n := pg_temp.site('t-ws1', '13|Zed Blackwood|21:30', '30|New Year Party|21:00');
  perform pg_temp.ok(n = 0 and pg_temp.list('t-ws1') = '13 Zed Blackwood 21:30, 30 New Year Party 21:00' and pg_temp.said(a) = '“Zed Blackwood” at Site Test 1 Bar is now on ' || pg_temp.dt(t + 13) || ', not ' || pg_temp.dt(t + 10) || '. We’ll remind you an hour before.' and pg_temp.rings(a) = (t + 13) || ' 20:30',
    'website, another day: moved, not listed twice: ' || pg_temp.list('t-ws1') || ' / ' || pg_temp.said(a));
  perform pg_temp.ok((select update_msg from public.events where id = a) = 'Moved from ' || pg_temp.dt(t + 10) || ' to ' || pg_temp.dt(t + 13) || ', according to the place’s own website.' and not exists (select 1 from public.schedule_gone where event_id = a), 'website, another day: on the show page too, and no question in Admin');
  n := public._sched_save('t-ws1', jsonb_build_array(jsonb_build_object('date', t + 10, 'title', 'Zed Blackwood', 'time', '21:30')), true, 'the onradar.events listing');
  perform pg_temp.ok(pg_temp.list('t-ws1') = '13 Zed Blackwood 21:30, 30 New Year Party 21:00', 'an event site that still has the old day: ' || pg_temp.list('t-ws1'));
  n := pg_temp.site('t-ws1', '13|Zed Blackwood|21:30', '30|New Year Party|21:00'); delete from public.notifications where event_id = a;
  n := pg_temp.site('t-ws1', '10|Zed Blackwood|21:30', '30|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws1') = '10 Zed Blackwood 21:30, 30 New Year Party 21:00' and pg_temp.said(a, 3) like '%is now on ' || pg_temp.dt(t + 10) || ', not %', 'website, back to the first day: ' || pg_temp.list('t-ws1'));
  -- both days on the website after all: the other one is a second night
  n := pg_temp.site('t-ws1', '10|Zed Blackwood|21:30', '13|Zed Blackwood|21:30', '30|New Year Party|21:00');
  perform pg_temp.ok(n = 1 and pg_temp.list('t-ws1') = '10 Zed Blackwood 21:30, 13 Zed Blackwood 21:30, 30 New Year Party 21:00', 'website, both days: two nights: ' || pg_temp.list('t-ws1'));
  -- one of two nights comes off: that isn't a move
  select id into b from public.events where venue_id = 't-ws1' and event_date = t + 13;
  n := pg_temp.site('t-ws1', '10|Zed Blackwood|21:30', '30|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws1') like '10 Zed Blackwood 21:30, 13 Zed Blackwood 21:30,%' and exists (select 1 from public.schedule_gone where event_id = b and status = 'pending'), 'website, one of two nights is gone: a question in Admin, as before');

  -- not moved: a general name, a whole number of weeks, today's show, past the end of the list, a partly read list, one the owner posted
  n := pg_temp.site('t-ws2', '10|Live music|20:00', '40|New Year Party|21:00'); n := pg_temp.site('t-ws2', '13|Live music|20:00', '40|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws2') = '10 Live music 20:00, 13 Live music 20:00, 40 New Year Party 21:00', '"Live music" on another day is another night: ' || pg_temp.list('t-ws2'));
  n := pg_temp.site('t-ws3', '10|Zed Blackwood|20:00', '40|New Year Party|21:00'); n := pg_temp.site('t-ws3', '17|Zed Blackwood|20:00', '40|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws3') = '10 Zed Blackwood 20:00, 17 Zed Blackwood 20:00, 40 New Year Party 21:00', 'a week later: could be every week: ' || pg_temp.list('t-ws3'));
  n := pg_temp.site('t-ws4', '0|Zed Blackwood|23:59', '40|New Year Party|21:00'); n := pg_temp.site('t-ws4', '3|Zed Blackwood|20:00', '40|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws4') = '0 Zed Blackwood 23:59, 3 Zed Blackwood 20:00, 40 New Year Party 21:00', 'tonight''s show drops off the list once it starts: the next one is its own: ' || pg_temp.list('t-ws4'));
  n := pg_temp.site('t-ws5', '20|Zed Blackwood|20:00'); n := pg_temp.site('t-ws5', '5|Zed Blackwood|20:00');
  perform pg_temp.ok(pg_temp.list('t-ws5') = '5 Zed Blackwood 20:00, 20 Zed Blackwood 20:00', 'a list that ends before our show says nothing about it: ' || pg_temp.list('t-ws5'));
  n := pg_temp.site('t-ws6', '10|Zed Blackwood|20:00', '40|New Year Party|21:00');
  n := public._sched_save('t-ws6', jsonb_build_array(jsonb_build_object('date', t + 12, 'title', 'Zed Blackwood', 'time', '20:00'), jsonb_build_object('date', t + 40, 'title', 'New Year Party', 'time', '21:00')), true);
  perform pg_temp.ok(pg_temp.list('t-ws6') = '10 Zed Blackwood 20:00, 12 Zed Blackwood 20:00, 40 New Year Party 21:00', 'a list that was only partly read: ' || pg_temp.list('t-ws6'));
  n := pg_temp.site('t-ws7', '40|New Year Party|21:00'); insert into public.events (venue_id, event_date, title, time_text, source, posted_by) values ('t-ws7', t + 10, 'Zed Blackwood', '20:00', 'owner', '00000000-0000-4000-8000-000000000001');
  n := pg_temp.site('t-ws7', '12|Zed Blackwood|20:00', '40|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws7') = '10 Zed Blackwood 20:00, 12 Zed Blackwood 20:00, 40 New Year Party 21:00', 'posted by its owner: stays where the owner put it: ' || pg_temp.list('t-ws7'));

  -- the team took it off for the new day before: it isn't moved there
  n := pg_temp.site('t-ws8', '10|Zed Blackwood|20:00', '12|Zed Blackwood|20:00', '40|New Year Party|21:00'); perform pg_temp.asadmin();
  perform public.admin_show_remove((select id from public.events where venue_id = 't-ws8' and event_date = t + 12), 'other', 'wrong day'); perform set_config('request.jwt.claims', '', false);
  n := pg_temp.site('t-ws8', '12|Zed Blackwood|20:00', '40|New Year Party|21:00');
  perform pg_temp.ok(pg_temp.list('t-ws8') like '10 Zed Blackwood 20:00, 40 New%' or pg_temp.list('t-ws8') like '10 Zed Blackwood 20:00, 12 Zed Blackwood 20:00 cancelled, 40 New%', 'taken off for that day by the team: ' || pg_temp.list('t-ws8'));
  -- an event site had the new day already: one show in the end, and whoever saved it hears once
  n := pg_temp.site('t-ws9', '10|Zed Blackwood|20:00', '40|New Year Party|21:00'); select id into a from public.events where venue_id = 't-ws9' and event_date = t + 10; perform pg_temp.saved(a);
  n := public._sched_save('t-ws9', jsonb_build_array(jsonb_build_object('date', t + 12, 'title', 'Zed Blackwood', 'time', '20:30')), true, 'the onradar.events listing');
  n := pg_temp.site('t-ws9', '12|Zed Blackwood|20:00', '40|New Year Party|21:00'); perform public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.list('t-ws9') = '12 Zed Blackwood 20:00, 40 New Year Party 21:00' and pg_temp.said(a, 3) = '“Zed Blackwood” at Site Test 9 Bar is now on ' || pg_temp.dt(t + 12) || ', not ' || pg_temp.dt(t + 10) || '.', 'an event site had the new day already: ' || pg_temp.list('t-ws9') || ' / ' || pg_temp.said(a, 3));
end $$;

-- three nights in a row, of which one site names only the first or the last (migration 265): a run, nothing to ask
do $$
declare d date := public.cy_today() + 60; l text := 'the LetsGo Cyprus events listing'; h text := 'a public listing (eventshub.cy)'; q text;
begin
  perform pg_temp.asadmin();
  perform pg_temp.show('t-nd15', d, 'Comedy "A Night in Paradise"', '20:30', l), pg_temp.show('t-nd15', d + 1, 'A Night in Paradise - The Sequel (Mia Nyxta Ston Paradeiso)', '20:30', h), pg_temp.show('t-nd15', d + 2, 'A Night in Paradise - The Sequel (Mia Nyxta Ston Paradeiso)', '20:30', h);
  perform pg_temp.show('t-nd16', d, 'Mona Rivers', '21:00', h), pg_temp.show('t-nd16', d + 1, 'Mona Rivers', '21:00', h), pg_temp.show('t-nd16', d + 2, 'Mona Rivers live', '21:00', l);
  -- something else on the third night doesn't make it a run
  perform pg_temp.show('t-nd17', d, 'Mona Rivers', '21:00', l), pg_temp.show('t-nd17', d + 1, 'Mona Rivers', '21:00', h), pg_temp.show('t-nd17', d + 2, 'Zed Blackwood', '21:00', h);
  perform pg_temp.show('t-nd18', d, 'Mona Rivers', '21:00', l), pg_temp.show('t-nd18', d + 1, 'Mona Rivers', '21:00', h);
  perform public._dup_scan_shows(false);
  foreach q in array '{t-nd15,t-nd16}'::text[] loop perform pg_temp.ok(pg_temp.asked(q) = 'nothing', 'three nights in a row at ' || q || ': ' || pg_temp.asked(q)); end loop;
  foreach q in array '{t-nd17,t-nd18}'::text[] loop perform pg_temp.ok(pg_temp.asked(q) like '1 source says%', 'not a run at ' || q || ', so it still asks: ' || pg_temp.asked(q)); end loop;
  -- the third night comes in later: the question goes away by itself
  perform pg_temp.show('t-nd18', d + 2, 'Mona Rivers', '21:00', h); perform public._dup_scan_shows(false);
  perform pg_temp.ok(pg_temp.asked('t-nd18') = 'nothing' and (select status from public.dup_checks where kind = 'next_day' and venue_id = 't-nd18') = 'gone', 'a third night that comes in later takes the question away: ' || pg_temp.asked('t-nd18'));
end $$;
