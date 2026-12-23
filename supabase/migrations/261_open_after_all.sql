-- 261: a bar's own website with shows on days that are marked as closed. Since 259 those shows are left out, and nobody would have
-- noticed a bar that opens again earlier than it said. Now the admins and the verified owner get a message (once a week at most), with
-- the days; the shows come in with the first check after the closed days are changed.
create or replace function public._open_after_all(p_venue text, p_days date[]) returns void
language plpgsql security definer set search_path to '' as $$
declare v record; n int := cardinality(coalesce(p_days, '{}'));
begin
  if n = 0 then return; end if;
  select name, claimed_by into v from public.venues where id = p_venue;
  insert into public.notifications (user_id, kind, body, venue_id)
    select w.id, 'schedule_finds', v.name || '’s website lists ' || case when n = 1 then 'a show on a day' else n || ' shows on days' end || ' marked as closed in the app: '
        || (select string_agg(to_char(x.d, 'FMDy FMDD FMMon'), ', ' order by x.d) from (select d from unnest(p_days) d order by d limit 3) x) || case when n > 3 then ' and more' else '' end
        || '. If it’s open after all, change its “🚪 Closed days” and the next check adds ' || case when n = 1 then 'the show.' else 'the shows.' end, p_venue
      from (select user_id id from public.admins union select v.claimed_by where v.claimed_by is not null) w
     where not exists (select 1 from public.notifications o where o.user_id = w.id and o.venue_id = p_venue and o.body like '%“🚪 Closed days”%' and o.created_at > now() - interval '7 days');
end $$;
revoke all on function public._open_after_all(text, date[]) from public, anon, authenticated;
grant execute on function public._open_after_all(text, date[]) to service_role;

do $$
declare d text := pg_get_functiondef('public._sched_save(text,jsonb,boolean,text)'::regprocedure); r record;
begin
  if position('_open_after_all' in d) > 0 then return; end if;
  for r in select * from (values
    ($q$told uuid[] := '{}'; again boolean;$q$, $q$told uuid[] := '{}'; again boolean; odd date[] := '{}';$q$),
    ($q$    if eid is null and public._team_closed(p_venue, d) then continue; end if;  -- closed that day: looked at again next time, in case it opens after all$q$,
     $q$    if eid is null and public._team_closed(p_venue, d) then  -- closed that day: looked at again next time, in case it opens after all
      if rk = 1 and not p_partial then odd := odd || d; end if;
      continue;
    end if;$q$),
    ($q$  perform public._sched_tell(told, true);$q$, $q$  perform public._sched_tell(told, true);
  perform public._open_after_all(p_venue, odd);$q$)) x(was, now_is) loop
    if position(r.was in d) = 0 then raise exception '_sched_save changed shape: %', r.was; end if;
    d := replace(d, r.was, r.now_is);
  end loop;
  execute d;
end $$;
