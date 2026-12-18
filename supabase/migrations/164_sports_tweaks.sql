-- Sports tweaks (18 Dec 2026)
-- 1. Fan alerts: one message a day per member, however many of their teams or leagues play.
--    Following a whole league could otherwise mean ten notifications on a Saturday.
create or replace function public._sport_fan_alerts() returns int
language plpgsql security definer set search_path to '' as $$
declare r record; n int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  for r in
    with due as (
      select t.user_id, f.id fid, f.title, f.kickoff, f.time_tbc, f.sport,
             (select count(*) from public.events e where e.fixture_id = f.id and e.cancelled_at is null) places
        from public.fixtures f join public.fan_teams t on t.team in (f.home, f.away, f.competition)
       where f.status = 'scheduled' and ((f.kickoff at time zone 'Asia/Nicosia') - interval '6 hours')::date = today
         and not exists (select 1 from public.sport_notified s where s.user_id = t.user_id and s.fixture_id = f.id)
       group by t.user_id, f.id)
    select user_id, array_agg(fid order by kickoff) fids, array_agg(title order by kickoff) titles,
           (array_agg(kickoff order by kickoff))[1] k1, (array_agg(time_tbc order by kickoff))[1] tbc1,
           (array_agg(sport order by kickoff))[1] sport1, (array_agg(places order by kickoff))[1] places1, count(*) n
      from due where places > 0 group by user_id
  loop
    insert into public.sport_notified (user_id, fixture_id) select r.user_id, unnest(r.fids) on conflict do nothing;
    insert into public.notifications (user_id, kind, body) values (r.user_id, 'sport',
      case r.sport1 when 'darts' then '🎯 ' when 'boxing' then '🥊 ' when 'mma' then '🥊 ' when 'rugby' then '🏉 ' when 'motorsport' then '🏎️ ' else '⚽ ' end ||
      case when r.n = 1 then r.titles[1] || case when r.tbc1 then ' is on today' else ' starts at ' || to_char(r.k1 at time zone 'Asia/Nicosia', 'HH24:MI') end
             || '. ' || r.places1 || case when r.places1 = 1 then ' place is' else ' places are' end || ' showing it. Tap to see where.'
           else r.n || ' of your matches are on today: ' || array_to_string(r.titles[1:2], ', ') || case when r.n > 2 then ' and ' || (r.n - 2) || ' more' else '' end
             || '. Tap to see where they’re showing.' end);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function public._sport_fan_alerts() from public, anon, authenticated;

-- 2. Admin activity log: a Sports tab (watched a match, followed a team) and team names as the "place"
do $$ declare d text; n text; begin
  d := pg_get_functiondef('public.admin_activity_log(text,text,bigint)'::regprocedure);
  if position('''sports''' in d) > 0 then return; end if;
  n := replace(d, 'when ''reports'' then array[''report'',''claim'']', 'when ''reports'' then array[''report'',''claim''] when ''sports'' then array[''watched'',''fan_team'']');
  n := replace(n, 'when ''member'' then pm.username end', 'when ''member'' then pm.username when ''team'' then l.target_id end');
  if n = d or position('''team''' in n) = 0 then raise exception 'admin_activity_log edit did not apply'; end if;
  execute n;
end $$;
