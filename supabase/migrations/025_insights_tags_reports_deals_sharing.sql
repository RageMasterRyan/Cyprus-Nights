-- 025: Owner insights (page views + stats), tags, "Report a problem", deals, plans with friends, and the late-night food table.

------------------------------------------------------------------ page views and owner insights
-- Daily view counts per profile. No user ids or devices are stored: only a number per day.
create table if not exists public.profile_views (
  kind text not null check (kind in ('venue','act','taxi')),
  target_id text not null,
  day date not null,
  n integer not null default 0,
  primary key (kind, target_id, day)
);
alter table public.profile_views enable row level security; -- no policies: only the functions below touch it
revoke all on public.profile_views from anon, authenticated;

create or replace function public.log_view(p_kind text, p_target text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_kind = 'venue' and not exists (select 1 from public.venues where id = p_target) then return; end if;
  if p_kind = 'act' and not exists (select 1 from public.acts where id = p_target) then return; end if;
  if p_kind = 'taxi' and not exists (select 1 from public.taxis where id = p_target) then return; end if;
  if p_kind not in ('venue','act','taxi') then return; end if;
  insert into public.profile_views (kind, target_id, day, n) values (p_kind, p_target, (now() at time zone 'Asia/Nicosia')::date, 1)
  on conflict (kind, target_id, day) do update set n = public.profile_views.n + 1;
end $$;
revoke all on function public.log_view(text,text) from public;
grant execute on function public.log_view(text,text) to anon, authenticated;

-- Stats for a profile you manage (or any, for admins). Counts only, never who.
create or replace function public.my_insights(p_kind text, p_target text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Nicosia')::date; res jsonb;
begin
  if not (case p_kind when 'venue' then public.can_manage_venue(p_target) when 'act' then public.can_manage_act(p_target)
               when 'taxi' then public.can_manage_taxi(p_target) else false end) then raise exception 'not_owner'; end if;
  res := jsonb_build_object(
    'views_7',   (select coalesce(sum(n),0) from public.profile_views where kind = p_kind and target_id = p_target and day > today - 7),
    'views_prev',(select coalesce(sum(n),0) from public.profile_views where kind = p_kind and target_id = p_target and day > today - 14 and day <= today - 7),
    'views_30',  (select coalesce(sum(n),0) from public.profile_views where kind = p_kind and target_id = p_target and day > today - 30),
    'daily',     (select coalesce(jsonb_agg(jsonb_build_object('day', d::date, 'n', coalesce(v.n,0)) order by d), '[]'::jsonb)
                  from generate_series(today - 13, today, interval '1 day') d
                  left join public.profile_views v on v.kind = p_kind and v.target_id = p_target and v.day = d::date));
  if p_kind in ('venue','act') then
    res := res || jsonb_build_object(
      'followers',   (select count(*) from public.follows where kind = p_kind and target_id = p_target),
      'followers_7', (select count(*) from public.follows where kind = p_kind and target_id = p_target and created_at > now() - interval '7 days'),
      'favourites',  (select count(*) from public.favourites where kind = p_kind and target_id = p_target),
      'shows', (select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'title', e.title, 'date', e.event_date, 'time', e.time_text,
                  'going', (select count(*) from public.going g where g.event_id = e.id),
                  'calendars', (select count(*) from public.my_calendar c where c.event_id = e.id),
                  'plans', (select count(*) from public.night_plans p where p.stops @> jsonb_build_array(jsonb_build_object('ev', e.id::text))))
                order by e.event_date), '[]'::jsonb)
                from (select * from public.events e where e.cancelled_at is null and e.event_date >= today and e.event_date < today + 30
                        and (case when p_kind = 'venue' then e.venue_id = p_target else p_target = any(e.act_ids) end)
                      order by e.event_date limit 40) e));
  end if;
  if p_kind = 'venue' then
    res := res || jsonb_build_object('plans', (select count(*) from public.night_plans p where p.plan_date >= today and p.stops @> jsonb_build_array(jsonb_build_object('bar', p_target))));
  elsif p_kind = 'taxi' then
    res := res || jsonb_build_object('plans', (select count(*) from public.night_plans p where p.plan_date >= today and p.taxi_id = p_target),
                                     'recommended', (select count(*) from public.taxi_recs r where r.taxi_id = p_target));
  end if;
  return res;
end $$;
revoke all on function public.my_insights(text,text) from public, anon;
grant execute on function public.my_insights(text,text) to authenticated;

------------------------------------------------------------------ tags
alter table public.venues add column if not exists tags text[] not null default '{}';
alter table public.acts add column if not exists tags text[] not null default '{}';

create or replace function public.set_tags(p_kind text, p_target text, p_tags text[]) returns text[]
language plpgsql security definer set search_path = '' as $$
declare allowed text[]; clean text[];
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if p_kind = 'venue' then
    if not public.can_manage_venue(p_target) then raise exception 'not_owner'; end if;
    allowed := array['live_music','dj','karaoke','quiz','sports','comedy','dancing','sea_view','outdoor','happy_hour','cocktails','craft_beer','food','pool_darts','lgbtq','wheelchair'];
  elsif p_kind = 'act' then
    if not public.can_manage_act(p_target) then raise exception 'not_owner'; end if;
    allowed := array['rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute','dj','karaoke_host','quiz_host','comedy'];
  else raise exception 'bad_kind'; end if;
  select coalesce(array_agg(distinct t order by t), '{}') into clean from unnest(coalesce(p_tags, '{}')) t where t = any(allowed);
  if cardinality(clean) <> cardinality(array(select distinct t from unnest(coalesce(p_tags, '{}')) t)) then raise exception 'bad_tag'; end if;
  if p_kind = 'venue' then update public.venues set tags = clean where id = p_target;
  else update public.acts set tags = clean where id = p_target; end if;
  return clean;
end $$;
revoke all on function public.set_tags(text,text,text[]) from public, anon;
grant execute on function public.set_tags(text,text,text[]) to authenticated;

------------------------------------------------------------------ late-night food (filled in by a later data step)
create table if not exists public.food (
  id text primary key,
  name text not null,
  area text not null default '',
  district text not null default '',
  lat double precision not null,
  lng double precision not null,
  phone text,
  website text not null,
  cuisine text not null default '',
  bio text,
  hours jsonb,
  hours_lines text[],
  hours_note text,
  level text not null default 'Own website checked',
  source text not null default '',
  links jsonb not null default '[]'::jsonb,
  osm_ref text,
  created_at timestamptz not null default now()
);
alter table public.food enable row level security;
drop policy if exists "food is public" on public.food;
create policy "food is public" on public.food for select to anon, authenticated using (true);
revoke insert, update, delete on public.food from anon, authenticated;

------------------------------------------------------------------ report a problem
create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  kind text not null check (kind in ('venue','act','taxi','show','food')),
  target_id text not null,
  reason text not null check (reason in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','other')),
  details text not null default '',
  status text not null default 'open' check (status in ('open','fixed','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null
);
create index if not exists reports_open_idx on public.reports (status, created_at);
alter table public.reports enable row level security; -- no policies: people send reports through submit_report, admins read them through admin_reports
revoke all on public.reports from anon, authenticated;

create or replace function public.submit_report(p_kind text, p_target text, p_reason text, p_details text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); rid uuid; det text := left(btrim(coalesce(p_details, '')), 500);
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_reason not in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','other') then raise exception 'bad_reason'; end if;
  if not (case p_kind when 'venue' then exists (select 1 from public.venues where id = p_target)
                      when 'act' then exists (select 1 from public.acts where id = p_target)
                      when 'taxi' then exists (select 1 from public.taxis where id = p_target)
                      when 'food' then exists (select 1 from public.food where id = p_target)
                      when 'show' then exists (select 1 from public.events where id::text = p_target)
                      else false end) then raise exception 'unknown_profile'; end if;
  if p_reason = 'other' and det = '' then raise exception 'need_details'; end if;
  select id into rid from public.reports where user_id = uid and kind = p_kind and target_id = p_target and reason = p_reason and status = 'open';
  if rid is not null then update public.reports set details = coalesce(nullif(det, ''), details) where id = rid; return rid; end if;
  if (select count(*) from public.reports where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many'; end if;
  insert into public.reports (user_id, kind, target_id, reason, details) values (uid, p_kind, p_target, p_reason, det) returning id into rid;
  return rid;
end $$;
revoke all on function public.submit_report(text,text,text,text) from public, anon;
grant execute on function public.submit_report(text,text,text,text) to authenticated;

create or replace function public.admin_reports() returns table (id uuid, kind text, target_id text, reason text, details text, created_at timestamptz, reporter text, same_target bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query select r.id, r.kind, r.target_id, r.reason, r.details, r.created_at, coalesce(p.display_name, 'Someone'),
    (select count(*) from public.reports x where x.kind = r.kind and x.target_id = r.target_id and x.status = 'open')
  from public.reports r left join public.profiles p on p.id = r.user_id
  where r.status = 'open' order by r.created_at;
end $$;
revoke all on function public.admin_reports() from public, anon;
grant execute on function public.admin_reports() to authenticated;

create or replace function public.resolve_report(p_id uuid, p_status text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_status not in ('fixed','dismissed') then raise exception 'bad_status'; end if;
  update public.reports set status = p_status, resolved_at = now(), resolved_by = (select auth.uid()) where id = p_id and status = 'open';
  return found;
end $$;
revoke all on function public.resolve_report(uuid,text) from public, anon;
grant execute on function public.resolve_report(uuid,text) to authenticated;

------------------------------------------------------------------ deals
-- A bar's offer for a few days, optionally only between two times each day (end may pass midnight).
create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id) on delete cascade,
  title text not null,
  details text not null default '',
  from_date date not null,
  to_date date not null,
  start_time text,
  end_time text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists deals_venue_idx on public.deals (venue_id, to_date);
alter table public.deals enable row level security;
drop policy if exists "current deals are public" on public.deals;
create policy "current deals are public" on public.deals for select to anon, authenticated using (to_date >= current_date - 1);
revoke insert, update, delete on public.deals from anon, authenticated;

alter table public.notifications add column if not exists plan_id uuid references public.night_plans(id) on delete cascade;
alter table public.notifications add column if not exists deal_id uuid references public.deals(id) on delete cascade;

create or replace function public.post_deal(p_venue text, p_title text, p_details text, p_from date, p_to date, p_start text, p_end text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); did uuid; t text := btrim(coalesce(p_title, '')); today date := (now() at time zone 'Asia/Nicosia')::date; vname text; told boolean;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_venue(p_venue) then raise exception 'not_owner'; end if;
  if length(t) < 3 or length(t) > 80 then raise exception 'bad_title'; end if;
  if p_from is null or p_to is null or p_from < today or p_to < p_from or p_to > p_from + 30 or p_from > today + 60 then raise exception 'bad_dates'; end if;
  if (p_start is null) <> (p_end is null) then raise exception 'bad_times'; end if;
  if p_start is not null and (p_start !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_end !~ '^([01]\d|2[0-3]):[0-5]\d$' or p_start = p_end) then raise exception 'bad_times'; end if;
  if (select count(*) from public.deals where venue_id = p_venue and to_date >= today) >= 5 then raise exception 'too_many'; end if;
  insert into public.deals (venue_id, title, details, from_date, to_date, start_time, end_time, created_by)
  values (p_venue, t, left(btrim(coalesce(p_details, '')), 300), p_from, p_to, p_start, p_end, uid) returning id into did;
  -- Followers hear about at most one deal a day from each bar
  told := exists (select 1 from public.notifications where kind = 'new_deal' and venue_id = p_venue and created_at > now() - interval '24 hours');
  if not told then
    select name into vname from public.venues where id = p_venue;
    insert into public.notifications (user_id, body, kind, venue_id, deal_id)
    select f.user_id, left(vname || ': ' || t || case when p_from = today then ' (today)' else ' (from ' || to_char(p_from, 'FMDy FMDD FMMon') || ')' end, 400), 'new_deal', p_venue, did
    from public.follows f where f.kind = 'venue' and f.target_id = p_venue and f.user_id <> uid;
  end if;
  return did;
end $$;
revoke all on function public.post_deal(text,text,text,date,date,text,text) from public, anon;
grant execute on function public.post_deal(text,text,text,date,date,text,text) to authenticated;

create or replace function public.end_deal(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  select venue_id into v from public.deals where id = p_id;
  if v is null then return false; end if;
  if not public.can_manage_venue(v) then raise exception 'not_owner'; end if;
  delete from public.deals where id = p_id;
  return true;
end $$;
revoke all on function public.end_deal(uuid) from public, anon;
grant execute on function public.end_deal(uuid) to authenticated;

------------------------------------------------------------------ plans with friends
alter table public.night_plans add column if not exists share_token uuid;
create table if not exists public.plan_members (
  plan_id uuid not null references public.night_plans(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (plan_id, user_id)
);
create index if not exists plan_members_user_idx on public.plan_members (user_id);
alter table public.plan_members enable row level security;
drop policy if exists "read own memberships" on public.plan_members;
create policy "read own memberships" on public.plan_members for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on public.plan_members from anon, authenticated;

-- "Maria G." from a display name
create or replace function public._short_name(n text) returns text
language sql immutable set search_path = '' as $$
  select case when coalesce(btrim(n), '') = '' then 'Someone'
              when position(' ' in btrim(n)) = 0 then btrim(n)
              else split_part(btrim(n), ' ', 1) || ' ' || left(regexp_replace(btrim(n), '^.*\s', ''), 1) || '.' end
$$;

create or replace function public.share_plan(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare tok uuid;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  update public.night_plans set share_token = coalesce(share_token, gen_random_uuid()) where id = p_id and user_id = (select auth.uid()) returning share_token into tok;
  if tok is null then raise exception 'not_found'; end if;
  return tok;
end $$;
revoke all on function public.share_plan(uuid) from public, anon;
grant execute on function public.share_plan(uuid) to authenticated;

-- Stop sharing: the old link stops working and everyone who joined is taken off the plan
create or replace function public.unshare_plan(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.night_plans set share_token = null where id = p_id and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
  delete from public.plan_members where plan_id = p_id;
  return true;
end $$;
revoke all on function public.unshare_plan(uuid) from public, anon;
grant execute on function public.unshare_plan(uuid) to authenticated;

-- A shared plan, for anyone with the link (or anyone who joined it, or its owner)
create or replace function public.get_shared_plan(p_id uuid, p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.night_plans; uid uuid := (select auth.uid()); member boolean;
begin
  select * into p from public.night_plans where id = p_id;
  if not found then raise exception 'not_found'; end if;
  member := uid is not null and exists (select 1 from public.plan_members where plan_id = p_id and user_id = uid);
  if not (p.user_id = uid or member or (p.share_token is not null and p.share_token = p_token)) then raise exception 'not_found'; end if;
  return jsonb_build_object('id', p.id, 'name', p.name, 'date', p.plan_date, 'stops', p.stops, 'taxi', p.taxi_id,
    'owner', public._short_name((select display_name from public.profiles where id = p.user_id)),
    'is_owner', p.user_id = uid, 'is_member', member, 'shared', p.share_token is not null,
    'members', (select coalesce(jsonb_agg(public._short_name(pr.display_name) order by m.joined_at), '[]'::jsonb)
                from public.plan_members m left join public.profiles pr on pr.id = m.user_id where m.plan_id = p.id));
end $$;
revoke all on function public.get_shared_plan(uuid,uuid) from public;
grant execute on function public.get_shared_plan(uuid,uuid) to anon, authenticated;

create or replace function public.join_plan(p_id uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.night_plans; added int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into p from public.night_plans where id = p_id;
  if not found or p.share_token is null or p.share_token <> p_token then raise exception 'not_found'; end if;
  if p.user_id = uid then raise exception 'own_plan'; end if;
  if (select count(*) from public.plan_members where plan_id = p_id) >= 30 then raise exception 'too_many'; end if;
  insert into public.plan_members (plan_id, user_id) values (p_id, uid) on conflict do nothing;
  get diagnostics added = row_count;
  if added > 0 then
    insert into public.notifications (user_id, body, kind, plan_id)
    values (p.user_id, left(public._short_name((select display_name from public.profiles where id = uid)) || ' is in for “' || p.name || '”', 400), 'plan_joined', p_id);
  end if;
  return true;
end $$;
revoke all on function public.join_plan(uuid,uuid) from public, anon;
grant execute on function public.join_plan(uuid,uuid) to authenticated;

create or replace function public.leave_plan(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.plan_members where plan_id = p_id and user_id = (select auth.uid());
  return found;
end $$;
revoke all on function public.leave_plan(uuid) from public, anon;
grant execute on function public.leave_plan(uuid) to authenticated;

-- Plans you've joined
create or replace function public.my_joined_plans() returns table (id uuid, name text, plan_date date, stops jsonb, taxi_id text, owner text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.name, p.plan_date, p.stops, p.taxi_id, public._short_name(pr.display_name)
  from public.plan_members m join public.night_plans p on p.id = m.plan_id left join public.profiles pr on pr.id = p.user_id
  where m.user_id = (select auth.uid()) order by p.plan_date desc
$$;
revoke all on function public.my_joined_plans() from public, anon;
grant execute on function public.my_joined_plans() to authenticated;

-- Saving a plan now tells the friends who joined it when the night changes (one unread notice per plan at a time)
create or replace function public.save_plan(p_id uuid, p_name text, p_date date, p_stops jsonb, p_taxi text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); clean jsonb := '[]'::jsonb; s jsonb; nm text := btrim(coalesce(p_name, '')); pid uuid; old public.night_plans;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if nm = '' or length(nm) > 80 then raise exception 'bad_name'; end if;
  if p_date is null or p_date < current_date - 400 or p_date > current_date + 400 then raise exception 'bad_date'; end if;
  if p_stops is null or jsonb_typeof(p_stops) <> 'array' or jsonb_array_length(p_stops) > 10 then raise exception 'bad_stops'; end if;
  for s in select value from jsonb_array_elements(p_stops) loop
    if jsonb_typeof(s) <> 'object' or not exists (select 1 from public.venues where id = s->>'bar') then raise exception 'bad_stops'; end if;
    if coalesce(s->>'time', '') !~ '^([01]\d|2[0-3]):[0-5]\d$' then raise exception 'bad_stops'; end if;
    if s ? 'ev' and s->>'ev' is not null and s->>'ev' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'bad_stops'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('bar', s->>'bar', 'ev', s->>'ev', 'time', s->>'time'));
  end loop;
  if p_taxi is not null and not exists (select 1 from public.taxis where id = p_taxi) then raise exception 'bad_taxi'; end if;
  if p_id is null then
    if (select count(*) from public.night_plans where user_id = uid) >= 100 then raise exception 'too_many'; end if;
    insert into public.night_plans (user_id, name, plan_date, stops, taxi_id) values (uid, nm, p_date, clean, p_taxi) returning id into pid;
  else
    select * into old from public.night_plans where id = p_id and user_id = uid;
    if not found then raise exception 'not_found'; end if;
    update public.night_plans set name = nm, plan_date = p_date, stops = clean, taxi_id = p_taxi, updated_at = now() where id = p_id returning id into pid;
    if old.plan_date <> p_date or old.stops <> clean or coalesce(old.taxi_id, '') <> coalesce(p_taxi, '') then
      insert into public.notifications (user_id, body, kind, plan_id)
      select m.user_id, left(public._short_name((select display_name from public.profiles where id = uid)) || ' changed “' || nm || '” (' || to_char(p_date, 'FMDy FMDD FMMon') || ')', 400), 'plan_updated', pid
      from public.plan_members m
      where m.plan_id = pid and not exists (select 1 from public.notifications n where n.user_id = m.user_id and n.kind = 'plan_updated' and n.plan_id = pid and not n.read);
    end if;
  end if;
  return pid;
end $$;
revoke all on function public.save_plan(uuid,text,date,jsonb,text) from public, anon;
grant execute on function public.save_plan(uuid,text,date,jsonb,text) to authenticated;

-- Deleting a shared plan tells the friends who joined it
create or replace function public.delete_plan(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.night_plans;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into p from public.night_plans where id = p_id and user_id = uid;
  if not found then return false; end if;
  insert into public.notifications (user_id, body, kind)
  select m.user_id, left(public._short_name((select display_name from public.profiles where id = uid)) || ' cancelled “' || p.name || '” (' || to_char(p.plan_date, 'FMDy FMDD FMMon') || ')', 400), 'plan_deleted'
  from public.plan_members m where m.plan_id = p_id;
  delete from public.night_plans where id = p_id;
  return true;
end $$;
revoke all on function public.delete_plan(uuid) from public, anon;
grant execute on function public.delete_plan(uuid) to authenticated;

------------------------------------------------------------------ push titles and links for the new kinds
create or replace function public._push_title(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'new_show' then 'New show'
    when 'show_reminder' then 'Starting soon'
    when 'going_cancelled' then 'Show cancelled'
    when 'new_deal' then 'New deal'
    when 'plan_joined' then 'Someone joined your plan'
    when 'plan_updated' then 'Plan changed'
    when 'plan_deleted' then 'Plan cancelled'
    when 'new_follower' then 'New follower'
    when 'taxi_recommended' then 'Your taxi firm was recommended'
    when 'booking_request' then 'New booking request'
    when 'booking_reply' then 'Booking update'
    when 'show_cancelled' then 'Show cancelled'
    when 'claim_verified' then 'Claim verified'
    when 'claim_declined' then 'Claim not approved'
    when 'claim_removed' then 'Claim removed'
    when 'venue_added' then 'Now on the map'
    when 'act_added' then 'New act'
    when 'act_added_own' then 'Your act is on Cyprus Nights'
    when 'act_declined' then 'Act not added'
    when 'dispute_upheld' then 'Dispute update'
    when 'dispute_declined' then 'Dispute update'
    else 'Cyprus Nights' end
$$;

create or replace function public._queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.push_queue (user_id, title, body, url, tag)
  select n.user_id, public._push_title(n.kind), left(n.body, 300),
         case when n.kind in ('new_show','show_reminder') and n.event_id is not null then './?show=' || n.event_id
              when n.kind in ('going_cancelled','new_deal') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('plan_joined','plan_updated') and n.plan_id is not null then './?myplan=' || n.plan_id
              else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $$;

------------------------------------------------------------------ fix (applied as "shared_plan_token_fix")
-- With nobody signed in, "p.user_id = uid" is null, and "not (null or false)" is null, which skipped the check.
-- Each condition is now a plain true/false, and an empty link code never matches.
create or replace function public.get_shared_plan(p_id uuid, p_token uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare p public.night_plans; uid uuid := (select auth.uid()); member boolean; owner boolean; by_link boolean;
begin
  select * into p from public.night_plans where id = p_id;
  if not found then raise exception 'not_found'; end if;
  owner := uid is not null and p.user_id = uid;
  member := uid is not null and exists (select 1 from public.plan_members where plan_id = p_id and user_id = uid);
  by_link := p.share_token is not null and p_token is not null and p.share_token = p_token;
  if not (owner or member or by_link) then raise exception 'not_found'; end if;
  return jsonb_build_object('id', p.id, 'name', p.name, 'date', p.plan_date, 'stops', p.stops, 'taxi', p.taxi_id,
    'owner', public._short_name((select display_name from public.profiles where id = p.user_id)),
    'is_owner', owner, 'is_member', member, 'shared', p.share_token is not null,
    'members', (select coalesce(jsonb_agg(public._short_name(pr.display_name) order by m.joined_at), '[]'::jsonb)
                from public.plan_members m left join public.profiles pr on pr.id = m.user_id where m.plan_id = p.id));
end $$;
revoke all on function public.get_shared_plan(uuid,uuid) from public;
grant execute on function public.get_shared_plan(uuid,uuid) to anon, authenticated;

create or replace function public.join_plan(p_id uuid, p_token uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); p public.night_plans; added int;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_token is null then raise exception 'not_found'; end if;
  select * into p from public.night_plans where id = p_id;
  if not found or p.share_token is null or p.share_token <> p_token then raise exception 'not_found'; end if;
  if p.user_id = uid then raise exception 'own_plan'; end if;
  if (select count(*) from public.plan_members where plan_id = p_id) >= 30 then raise exception 'too_many'; end if;
  insert into public.plan_members (plan_id, user_id) values (p_id, uid) on conflict do nothing;
  get diagnostics added = row_count;
  if added > 0 then
    insert into public.notifications (user_id, body, kind, plan_id)
    values (p.user_id, left(public._short_name((select display_name from public.profiles where id = uid)) || ' is in for “' || p.name || '”', 400), 'plan_joined', p_id);
  end if;
  return true;
end $$;
revoke all on function public.join_plan(uuid,uuid) from public, anon;
grant execute on function public.join_plan(uuid,uuid) to authenticated;
