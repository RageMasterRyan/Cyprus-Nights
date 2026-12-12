-- 110: 2nd and 3rd place on every monthly leaderboard (badge only, never a win), a badge for every
-- Hall of Fame entry, and repeat Hall of Fame entries (every 3 wins = one entry; the count starts again).
-- Place codes: <win code>_p2 / _p3 (m1, d1, i1, ci1, fol1, go1). They feed no achievement (only 'lb_<code>' metrics
-- that no achievement uses) and the Hall of Fame counts m1 only.

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._crown_leaderboards(boolean)'::regprocedure);
  f := replace(f, $a$lateral (values ('d1', rd = 1), ('d3', rd <= 3), ('i1', ri = 1)) w(c, ok)$a$,
                  $a$lateral (values ('d1', rd = 1), ('d1_p2', rd = 2), ('d1_p3', rd = 3), ('d3', rd <= 3), ('i1', ri = 1), ('i1_p2', ri = 2), ('i1_p3', ri = 3)) w(c, ok)$a$);
  f := replace(f, $a$select 'venue', v.id, lm, m.c from (values$a$, $a$select 'venue', v.id, lm, m.c || case v.rd when 1 then '' when 2 then '_p2' else '_p3' end from (values$a$);
  f := replace(f, $a$where not vv.test_only and s.n > 0) v where v.rd = 1$a$, $a$where not vv.test_only and s.n > 0) v where v.rd <= 3$a$);
  f := replace(f, $a$lateral (values ('i1', ri = 1), ('i3', ri <= 3), ('i10', ri <= 10)) w(c, ok)$a$,
                  $a$lateral (values ('i1', ri = 1), ('i1_p2', ri = 2), ('i1_p3', ri = 3), ('i3', ri <= 3), ('i10', ri <= 10)) w(c, ok)$a$);
  f := replace(f, $a$select 'act', id, lm, 'go1' from$a$, $a$select 'act', id, lm, 'go1' || case ri when 1 then '' when 2 then '_p2' else '_p3' end from$a$);
  f := replace(f, $a$join public.acts a on a.id = s.id where not coalesce(a.test_only, false) and s.n > 0) x where ri = 1$a$,
                  $a$join public.acts a on a.id = s.id where not coalesce(a.test_only, false) and s.n > 0) x where ri <= 3$a$);
  f := replace(f, $a$lateral (values ('m1', rk = 1), ('m3', rk <= 3), ('m10', rk <= 10)) w(c, ok)$a$,
                  $a$lateral (values ('m1', rk = 1), ('m1_p2', rk = 2), ('m1_p3', rk = 3), ('m3', rk <= 3), ('m10', rk <= 10)) w(c, ok)$a$);
  f := replace(f, $a$  for r in select distinct kind, target from public.lb_awards where month = lm loop$a$,
                  $a$  perform public._podium_notify(lm);
  for r in select distinct kind, target from public.lb_awards where month = lm loop$a$);
  if (length(f) - length(replace(f, '_p2', ''))) / 3 < 6 or position('_podium_notify' in f) = 0 then raise exception '_crown_leaderboards edit did not apply fully'; end if;
  execute f;
end $mig$;

-- Notifications for places and Hall of Fame entries in a crowned month.
create or replace function public._podium_notify(p_month date) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; mname text := to_char(p_month, 'FMMonth YYYY'); wins int;
  board text;
begin
  for r in select a.* from public.lb_awards a where a.month = p_month and a.code ~ '^(m1|d1|i1|ci1|fol1|go1)_p[23]$' loop
    board := case split_part(r.code, '_', 1) when 'm1' then 'the points leaderboard' when 'd1' then 'your district’s points leaderboard'
      when 'i1' then case r.kind when 'act' then 'the acts points leaderboard' else 'the island points leaderboard' end
      when 'ci1' then 'your district’s check-ins leaderboard' when 'fol1' then 'your district’s new followers leaderboard'
      when 'go1' then 'the acts “going” leaderboard' end;
    insert into public.notifications (user_id, kind, body, venue_id, act_id)
    select uid, 'achievement', (case when r.code like '%_p2' then '🥈 2nd place' else '🥉 3rd place' end) || ' on ' || board || ' for ' || mname
        || case when r.kind = 'member' then '! Your badge for it is ready to show in your badge slots.' else ' for ' || coalesce(nm, 'your business') || '! The badge is ready to show in your badge slots.' end,
      case when r.kind = 'venue' then r.target end, case when r.kind = 'act' then r.target end
    from (select case r.kind when 'member' then r.target::uuid when 'venue' then (select claimed_by from public.venues where id = r.target)
                   else (select claimed_by from public.acts where id = r.target) end uid,
                 case r.kind when 'venue' then (select name from public.venues where id = r.target) when 'act' then (select name from public.acts where id = r.target) end nm) x
    where uid is not null;
  end loop;
  for r in select a.target from public.lb_awards a where a.month = p_month and a.kind = 'member' and a.code = 'm1' loop
    select count(*) into wins from public.lb_awards where kind = 'member' and target = r.target and code = 'm1';
    if wins % 3 = 0 then
      insert into public.notifications (user_id, kind, body) values (r.target::uuid, 'achievement',
        '🏛 You’re in the Hall of Fame' || case when wins > 3 then ' for the ' || public._ordinal(wins / 3) || ' time' else '' end
        || '! That’s 3 wins on the points leaderboard. A Hall of Fame badge is ready to show in your badge slots, and your count starts again towards the next entry.');
    end if;
  end loop;
end $$;
revoke all on function public._podium_notify(date) from public, anon, authenticated;

create or replace function public._ordinal(n int) returns text language sql immutable set search_path = '' as $$
  select n || case when n % 100 between 11 and 13 then 'th' when n % 10 = 1 then 'st' when n % 10 = 2 then 'nd' when n % 10 = 3 then 'rd' else 'th' end $$;

-- Badges: lb:<code>:<YYYY-MM> for 1st/2nd/3rd, hof:<n> for each Hall of Fame entry.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._member_badge_ok(uuid,text)'::regprocedure);
  f := replace(f, $a$  if p_code = 'founder' then$a$, $a$  if p_code ~ '^lb:m1(_p[23])?:[0-9]{4}-[0-9]{2}$' then
    return exists (select 1 from public.lb_awards a where a.kind = 'member' and a.target = p_uid::text and a.code = split_part(p_code, ':', 2)
                   and to_char(a.month, 'YYYY-MM') = split_part(p_code, ':', 3));
  end if;
  if p_code ~ '^hof:[0-9]{1,3}$' then
    return substr(p_code, 5)::int >= 1 and (select count(*) from public.lb_awards a where a.kind = 'member' and a.target = p_uid::text and a.code = 'm1') / 3 >= substr(p_code, 5)::int;
  end if;
  if p_code = 'founder' then$a$);
  if position('hof:' in f) = 0 then raise exception '_member_badge_ok edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._biz_badge_ok(text,text,text)'::regprocedure);
  f := replace(f, $a$  if p_code ~ '^boy:$a$, $a$  if p_code ~ '^lb:(d1|i1|ci1|fol1|go1)(_p[23])?:[0-9]{4}-[0-9]{2}$' then
    return exists (select 1 from public.lb_awards a where a.kind = p_kind and a.target = p_target and a.code = split_part(p_code, ':', 2)
                   and to_char(a.month, 'YYYY-MM') = split_part(p_code, ':', 3));
  end if;
  if p_code ~ '^boy:$a$);
  if position('lb:(d1' in f) = 0 then raise exception '_biz_badge_ok edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public.public_profile(text)'::regprocedure);
  f := replace(f, $a$      'regular_at',$a$, $a$      'lb', coalesce((select jsonb_agg(a.code || ':' || to_char(a.month, 'YYYY-MM') order by a.month desc, a.code) from public.lb_awards a, p
                where a.kind = 'member' and a.target = p.id::text and a.code ~ '^m1(_p[23])?$'), '[]'),
      'hof', (select count(*) / 3 from public.lb_awards a, p where a.kind = 'member' and a.target = p.id::text and a.code = 'm1'),
      'regular_at',$a$);
  if position('''hof''' in f) = 0 then raise exception 'public_profile edit did not apply'; end if;
  execute f;
end $mig$;

-- Hall of Fame: one entry for every 3 wins. A member with 6 wins has two entries.
create or replace function public.hall_of_fame() returns jsonb
language sql stable security definer set search_path = '' as $$
  with w as (
    select p.id, p.username, a.month, row_number() over (partition by p.id order by a.month) k
    from public.lb_awards a join public.profiles p on p.id::text = a.target
    where a.kind = 'member' and a.code = 'm1' and p.username is not null and p.on_leaderboard),
  e as (select id, username, (k / 3)::int entry, month entered, (select count(*) from w w2 where w2.id = w.id)::int wins from w where k % 3 = 0)
  select coalesce(jsonb_agg(jsonb_build_object('name', e.username, 'entry', e.entry, 'entries', e.wins / 3, 'wins', e.wins, 'entered', e.entered,
      'toward_next', e.wins % 3, 'last_win', (select max(month) from w where w.id = e.id),
      'last_checkin', (select max(v.started_at) from public.visits v where v.user_id = e.id),
      'frame', case when exists (select 1 from public.owned_items o join public.profiles p on p.id = e.id where o.user_id = e.id and o.item = 'frame:' || p.frame) then (select frame from public.profiles where id = e.id) end,
      'style', public._member_style(e.id))
    order by (select max(v.started_at) from public.visits v where v.user_id = e.id) desc nulls last, e.entry desc), '[]')
  from e
$$;
