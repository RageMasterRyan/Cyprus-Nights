-- 075: The weekly schedule check adds events straight away (source 'venue website'; the show page says so),
-- links acts it recognises, asks an admin about names it isn't sure of, and spots shows that disappear
-- from a bar's website: the bar's owner (or an admin, for unclaimed bars) is asked whether to cancel them.
create extension if not exists pg_trgm with schema extensions;

-- Names the admin has already decided about: act_id null means "not an act".
create table if not exists public.act_aliases (
  name_norm text primary key,
  act_id text references public.acts(id) on delete cascade,
  decided_by uuid references auth.users(id),
  decided_at timestamptz not null default now()
);
alter table public.act_aliases enable row level security;

create table if not exists public.act_queue (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  name_norm text not null,
  suggest_act text references public.acts(id) on delete set null,
  venue_id text references public.venues(id) on delete cascade,
  event_ids uuid[] not null default '{}',
  status text not null default 'pending' check (status in ('pending','linked','new','notact')),
  act_id text references public.acts(id) on delete set null,
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);
create unique index if not exists act_queue_pending on public.act_queue (name_norm) where status = 'pending';
alter table public.act_queue enable row level security;

create table if not exists public.schedule_gone (
  event_id uuid primary key references public.events(id) on delete cascade,
  venue_id text not null references public.venues(id) on delete cascade,
  noticed_at timestamptz not null default now(),
  status text not null default 'pending' check (status in ('pending','kept','cancelled')),
  decided_at timestamptz,
  decided_by uuid references auth.users(id)
);
alter table public.schedule_gone enable row level security;

create or replace function public._sched_same(a text, b text) returns boolean
language sql immutable set search_path = '' as $$
  select na <> '' and nb <> '' and (left(na,10) = left(nb,10)
    or (length(na) >= 4 and position(na in nb) > 0) or (length(nb) >= 4 and position(nb in na) > 0))
  from (select public._sched_norm(a) na, public._sched_norm(b) nb) x;
$$;

-- What to do with a performer name found on a website: link | ask | new | none.
create or replace function public._act_resolve(p_name text, out verdict text, out act_id text, out suggest text)
language plpgsql stable security definer set search_path = '' as $$
declare n text := public._sched_norm(p_name); n2 text; al record; best record;
begin
  verdict := 'none';
  if length(n) < 3 then return; end if;
  n2 := regexp_replace(n, '^(dj|the)', '');
  select * into al from public.act_aliases where name_norm = n;
  if found then
    if al.act_id is null then verdict := 'none'; else verdict := 'link'; act_id := al.act_id; end if;
    return;
  end if;
  select a.id into act_id from public.acts a where not a.test_only
    and (public._sched_norm(a.name) = n or regexp_replace(public._sched_norm(a.name), '^(dj|the)', '') = n2) limit 1;
  if act_id is not null then verdict := 'link'; return; end if;
  select a.id, greatest(extensions.similarity(lower(a.name), lower(p_name)),
           case when length(public._sched_norm(a.name)) >= 5 and (position(public._sched_norm(a.name) in n) > 0 or position(n in public._sched_norm(a.name)) > 0) then 0.9 else 0 end) sc
    into best from public.acts a where not a.test_only order by 2 desc limit 1;
  if best.sc >= 0.4 then verdict := 'ask'; suggest := best.id; else verdict := 'new'; end if;
end $$;
revoke all on function public._act_resolve(text) from public, anon, authenticated;

create or replace function public._sched_save(p_venue text, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare it jsonb; d date; t text; nt text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date;
  nm text; r record; acts text[]; asks text[][]; eid uuid; maxd date; ev record; owner uuid; vname text; x text[];
begin
  if not exists (select 1 from public.venues where id = p_venue) then return 0; end if;
  select name, claimed_by into vname, owner from public.venues where id = p_venue;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    t := left(btrim(coalesce(it->>'title','')), 140);
    if d is null or d < today or d > today + 120 or t = '' then continue; end if;
    nt := public._sched_norm(t);
    if nt = '' then continue; end if;
    if exists (select 1 from public.events e where e.venue_id = p_venue and e.event_date = d and public._sched_same(e.title, t)) then continue; end if;
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and public._sched_same(f.title, t)) then continue; end if;
    acts := '{}'; asks := '{}';
    for nm in select btrim(value) from jsonb_array_elements_text(coalesce(it->'acts','[]'::jsonb)) loop
      if nm = '' then continue; end if;
      r := public._act_resolve(nm);
      if r.verdict = 'link' and not r.act_id = any(acts) then acts := acts || r.act_id;
      elsif r.verdict in ('ask','new') then asks := asks || array[[left(nm,80), coalesce(r.suggest,'')]]; end if;
    end loop;
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by)
      values (p_venue, acts, t, d, coalesce(nullif(left(btrim(coalesce(it->>'time','')),40),''), 'time not published'), 'venue website', null)
      returning id into eid;
    insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
      values (p_venue, d, t, nullif(left(btrim(coalesce(it->>'time','')),40),''), nullif(it->>'url',''), 'added', now(), eid)
      on conflict do nothing;
    made := made + 1;
    if cardinality(asks) > 0 then
      foreach x slice 1 in array asks loop
        insert into public.act_queue (name, name_norm, suggest_act, venue_id, event_ids)
          values (x[1], public._sched_norm(x[1]), nullif(x[2],''), p_venue, array[eid])
          on conflict (name_norm) where status = 'pending' do update set event_ids = public.act_queue.event_ids || eid;
      end loop;
    end if;
  end loop;

  -- Shows we took from this website that are no longer on it. Only dates the website still covers are checked.
  select max((value->>'date')::date) into maxd from jsonb_array_elements(coalesce(p_items,'[]'::jsonb))
    where (value->>'date') ~ '^\d{4}-\d\d-\d\d$';
  if maxd is not null and maxd >= today then
    delete from public.schedule_gone g using public.events e where g.event_id = e.id and g.status = 'pending' and g.venue_id = p_venue
      and exists (select 1 from jsonb_array_elements(p_items) i where i.value->>'date' = e.event_date::text and public._sched_same(e.title, i.value->>'title'));
    for ev in select e.* from public.events e where e.venue_id = p_venue and e.source = 'venue website' and e.cancelled_at is null
        and e.event_date between today and maxd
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
  return made;
end $$;
revoke all on function public._sched_save(text, jsonb) from public, anon, authenticated;
grant execute on function public._sched_save(text, jsonb) to service_role;

-- After a run: one note to admins, only if something happened.
create or replace function public._sched_notify(p_new int) returns void
language plpgsql security definer set search_path = '' as $$
declare a uuid; q int; g int; msg text;
begin
  q := (select count(*) from public.act_queue where status = 'pending');
  g := (select count(*) from public.schedule_gone s join public.venues v on v.id = s.venue_id where s.status = 'pending' and v.claimed_by is null);
  if coalesce(p_new,0) = 0 and not exists (select 1 from public.act_queue where status = 'pending' and created_at > now() - interval '30 minutes')
     and not exists (select 1 from public.schedule_gone where status = 'pending' and noticed_at > now() - interval '30 minutes') then return; end if;
  msg := '📅 Weekly schedule check: ' || coalesce(p_new,0) || ' new event' || case when p_new = 1 then '' else 's' end || ' added from bar websites.';
  if q > 0 then msg := msg || ' ' || q || ' performer name' || case when q = 1 then '' else 's' end || ' to confirm.'; end if;
  if g > 0 then msg := msg || ' ' || g || ' show' || case when g = 1 then '' else 's' end || ' gone from a website.'; end if;
  if q > 0 or g > 0 then msg := msg || ' See Admin → Schedule check.'; end if;
  for a in select user_id from public.admins loop
    insert into public.notifications (user_id, kind, body) values (a, 'schedule_finds', msg);
  end loop;
end $$;
revoke all on function public._sched_notify(int) from public, anon, authenticated;
grant execute on function public._sched_notify(int) to service_role;

drop function if exists public.admin_schedule_finds();
drop function if exists public.admin_schedule_decide(uuid, boolean);

create or replace function public.admin_schedule_review() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'acts', coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'venue', v.name, 'suggest', q.suggest_act, 'suggest_name', sa.name,
        'events', (select coalesce(jsonb_agg(jsonb_build_object('title', e.title, 'date', e.event_date) order by e.event_date), '[]'::jsonb) from public.events e where e.id = any(q.event_ids)))
        order by q.created_at)
      from public.act_queue q left join public.venues v on v.id = q.venue_id left join public.acts sa on sa.id = q.suggest_act
      where q.status = 'pending'), '[]'::jsonb),
    'gone', coalesce((select jsonb_agg(jsonb_build_object('event', e.id, 'title', e.title, 'date', e.event_date, 'venue', v.name, 'claimed', v.claimed_by is not null) order by e.event_date)
      from public.schedule_gone g join public.events e on e.id = g.event_id join public.venues v on v.id = g.venue_id
      where g.status = 'pending' and e.cancelled_at is null and e.event_date >= today), '[]'::jsonb),
    'added', coalesce((select jsonb_agg(jsonb_build_object('title', f.title, 'date', f.event_date, 'venue', v.name, 'url', f.source_url, 'event', f.event_id) order by f.found_at desc, f.event_date)
      from public.schedule_finds f join public.venues v on v.id = f.venue_id
      where f.status = 'added' and f.found_at > now() - interval '14 days'), '[]'::jsonb));
end $$;
revoke all on function public.admin_schedule_review() from public, anon;
grant execute on function public.admin_schedule_review() to authenticated;

-- link: attach to an existing act; new: create an act profile with this name; notact: never ask again.
create or replace function public.admin_act_decide(p_id uuid, p_action text, p_act text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare q public.act_queue; aid text; base text; n int := 1; today date := (now() at time zone 'Asia/Nicosia')::date;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_action not in ('link','new','notact') then raise exception 'bad_request'; end if;
  select * into q from public.act_queue where id = p_id and status = 'pending' for update;
  if not found then return 'gone'; end if;
  if p_action = 'link' then
    select id into aid from public.acts where id = p_act and not test_only;
    if aid is null then raise exception 'no_such_act'; end if;
  elsif p_action = 'new' then
    base := 'act-' || coalesce(nullif(btrim(regexp_replace(lower(q.name), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'new');
    base := left(base, 40); aid := base;
    while exists (select 1 from public.acts where id = aid) loop n := n + 1; aid := base || '-' || n; end loop;
    insert into public.acts (id, name, home_venue) values (aid,
      case when q.name = upper(q.name) then regexp_replace(initcap(q.name), '\mDj\M', 'DJ', 'g') else q.name end, q.venue_id);
  end if;
  insert into public.act_aliases (name_norm, act_id, decided_by) values (q.name_norm, aid, auth.uid())
    on conflict (name_norm) do update set act_id = excluded.act_id, decided_by = excluded.decided_by, decided_at = now();
  if aid is not null then
    update public.events set act_ids = act_ids || aid where id = any(q.event_ids) and not aid = any(act_ids);
    -- The act's followers hear about its upcoming shows, as they would for any new show.
    insert into public.notifications (user_id, body, kind, venue_id, act_id, event_id)
    select distinct on (f.user_id) f.user_id,
      left(a.name || ' has a new show at ' || coalesce(v.name, 'a bar') || ': ' || e.title || ', ' || trim(to_char(e.event_date, 'Dy FMDD Mon'))
        || case when coalesce(e.time_text,'') <> '' then ' · ' || e.time_text else '' end, 400), 'new_show', e.venue_id, aid, e.id
    from public.events e join public.follows f on f.kind = 'act' and f.target_id = aid
      join public.acts a on a.id = aid left join public.venues v on v.id = e.venue_id
    where e.id = any(q.event_ids) and e.event_date >= today and e.cancelled_at is null
    order by f.user_id, e.event_date;
  end if;
  update public.act_queue set status = case p_action when 'link' then 'linked' when 'new' then 'new' else 'notact' end,
    act_id = aid, decided_at = now(), decided_by = auth.uid() where id = p_id;
  return coalesce(aid, 'notact');
end $$;
revoke all on function public.admin_act_decide(uuid, text, text) from public, anon;
grant execute on function public.admin_act_decide(uuid, text, text) to authenticated;

-- The bar's owner (or an admin) answers "this show is no longer on your website".
create or replace function public.sched_gone_decide(p_event uuid, p_cancel boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare g public.schedule_gone;
begin
  if auth.uid() is null then raise exception 'sign_in_required'; end if;
  select * into g from public.schedule_gone where event_id = p_event and status = 'pending' for update;
  if not found then return 'gone'; end if;
  if not public.can_manage_venue(g.venue_id) then raise exception 'not_allowed'; end if;
  if p_cancel and exists (select 1 from public.events where id = p_event and cancelled_at is null) then
    perform public.cancel_shows(array[p_event], 'venue');
  end if;
  update public.schedule_gone set status = case when p_cancel then 'cancelled' else 'kept' end, decided_at = now(), decided_by = auth.uid()
    where event_id = p_event;
  update public.notifications set read = true where kind = 'sched_removed' and event_id = p_event;
  return case when p_cancel then 'cancelled' else 'kept' end;
end $$;
revoke all on function public.sched_gone_decide(uuid, boolean) from public, anon;
grant execute on function public.sched_gone_decide(uuid, boolean) to authenticated;

-- Website events now tell the bar's (and act's) followers like any other new show.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._notify_followers()'::regprocedure);
  f := replace(f, $a$n.source in ('owner','act','act_confirmed','bar_confirmed','admin')$a$, $a$n.source in ('owner','act','act_confirmed','bar_confirmed','admin','venue website')$a$);
  if position('''venue website''' in f) = 0 then raise exception '_notify_followers edit did not apply'; end if;
  execute f;
  f := regexp_replace(pg_get_functiondef('public._push_title(text)'::regprocedure), 'when ''admin_message'' then', 'when ''sched_removed'' then ''Show gone from your website?'' when ''admin_message'' then');
  if position('sched_removed' in f) = 0 then raise exception 'push title edit did not apply'; end if;
  execute f;
end $mig$;

-- Finds still waiting from the first run are found again (and added) on the next run.
delete from public.schedule_finds where status = 'pending';

-- Matching also compares words, so "Mr Greek with DJ Nikos Gkatsos" matches "MR GREEK - DJ Nikos Gkatsos - Sunday 13th December"
-- (at least 75% of the shorter title's words), while "UEFA Europa League" and "UEFA Conference League" stay different.
create or replace function public._sched_words(t text) returns text[]
language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct w), '{}') from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(t,''), '[^[:alnum:]]+', ' ', 'g')), '\s+')) w
  where length(w) >= 3 and w not in ('the','and','with','live','show','night','bar','for','from');
$$;
create or replace function public._sched_same(a text, b text) returns boolean
language sql immutable set search_path = '' as $$
  select na <> '' and nb <> '' and (left(na,10) = left(nb,10)
    or (length(na) >= 4 and position(na in nb) > 0) or (length(nb) >= 4 and position(nb in na) > 0)
    or (least(cardinality(wa), cardinality(wb)) >= 2
        and (select count(*) from unnest(wa) x where x = any(wb))::numeric / least(cardinality(wa), cardinality(wb)) >= 0.75))
  from (select public._sched_norm(a) na, public._sched_norm(b) nb, public._sched_words(a) wa, public._sched_words(b) wb) x;
$$;
-- Only shows the check itself added are watched for removal (older website imports may come from other pages).
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._sched_save(text,jsonb)'::regprocedure);
  if position('sf.event_id = e.id' in f) = 0 then
    f := replace(f, $a$where e.venue_id = p_venue and e.source = 'venue website' and e.cancelled_at is null$a$,
      $a$where e.venue_id = p_venue and e.source = 'venue website' and e.cancelled_at is null
        and exists (select 1 from public.schedule_finds sf where sf.event_id = e.id)$a$);
    execute f;
  end if;
end $mig$;
