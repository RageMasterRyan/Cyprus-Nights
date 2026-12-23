-- 259: a bar's website that publishes its programme for the whole year. The Meeting Bar did (23 Dec 2026): 321 nights in 2027.
-- 1. A night that repeats one already listed at that place goes in without a message. Followers and verified owners hear of a new name
--    once, not of every Karaoke Monday until December. (One check on 19 Dec had sent two people 12 messages.)
-- 2. A show that was in the app before the check found it on the bar's website gets the direct link to its page there (69 of the 82
--    shows from bars' websites only led to the home page), and is watched from then on: when the website drops it, Admin hears about
--    it. Eleven January nights at a bar that's closed in January had gone unnoticed.
-- 3. A day that the place's owner or the team marked as closed takes no shows from websites, listings or Muse. Closures that Muse
--    found don't count here: a club that's closed for the winter still has its Christmas parties.

create or replace function public._team_closed(p_venue text, p_date date) returns boolean
language sql stable security definer set search_path to '' as $$
  select exists (select 1 from public.closures c where c.kind = 'venue' and c.target = p_venue and c.created_by is not null and p_date between c.from_date and c.to_date) $$;
revoke all on function public._team_closed(text, date) from public, anon, authenticated;
grant execute on function public._team_closed(text, date) to service_role;

-- A show of ours that the place's website lists too, perhaps from before the check found it there. It gets the direct link (instead of
-- none, the home page or another site's page), and is watched from now on.
create or replace function public._show_on_site(p_event uuid, p_title text, p_time text, p_link text) returns void
language sql security definer set search_path to '' as $$
  update public.events e set source_url = p_link where e.id = p_event and p_link is not null and e.source_url is distinct from p_link
    and (e.source_url is null or e.source_url ~ '^https?://[^/]+/?$' or split_part(e.source_url, '/', 3) <> split_part(p_link, '/', 3));
  insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
    select e.venue_id, e.event_date, p_title, p_time, p_link, 'added', now(), e.id from public.events e
     where e.id = p_event and not exists (select 1 from public.schedule_finds f where f.event_id = p_event)
    on conflict do nothing $$;
revoke all on function public._show_on_site(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public._show_on_site(uuid, text, text, text) to service_role;

CREATE OR REPLACE FUNCTION public._skip_removed_show()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.posted_by is null and (public._team_closed(new.venue_id, new.event_date) or exists (
    select 1 from public.removed_shows r
    where (new.muse_id is not null and r.muse_id = new.muse_id)
       or (r.venue_id = new.venue_id and r.event_date = new.event_date
           and r.title_key = public._show_key(new.title)))) then
    return null;
  end if;
  return new;
end $function$;

CREATE OR REPLACE FUNCTION public._sched_save(p_venue text, p_items jsonb, p_partial boolean DEFAULT false, p_source text DEFAULT 'venue website'::text)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare it jsonb; d date; t text; nt text; tm text; st timestamptz; lnk text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
  nm text; r record; m record; acts text[]; asks text[][]; eid uuid; maxd date; ev record; owner uuid; vname text; x text[]; told uuid[] := '{}'; again boolean;
  src text := coalesce(p_source, 'venue website'); rk int := public._show_src_rank(coalesce(p_source, 'venue website'), null);
  quiet text := coalesce(current_setting('cn.quiet_shows', true), '');
begin
  select name, claimed_by into vname, owner from public.venues where id = p_venue;
  if not found then return 0; end if;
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
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and public._dup_same_show(d, f.title, f.time_text, t, it->>'time')) then continue; end if;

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
    if eid is null and public._team_closed(p_venue, d) then continue; end if;  -- closed that day: looked at again next time, in case it opens after all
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

  select max((value->>'date')::date) into maxd from jsonb_array_elements(coalesce(p_items,'[]'::jsonb))
    where (value->>'date') ~ '^\d{4}-\d\d-\d\d$';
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
  return made;
end $function$;
