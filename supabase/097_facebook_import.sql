-- 097: "Import my Facebook events". A verified bar owner lets Cyprus Nights read their official
-- Facebook page each week. Upcoming Facebook Events become shows (source 'facebook page');
-- posts that look like a show wait in Admin → Schedule check. The page's access key is kept in
-- Supabase Vault (encrypted) and only the server can read it. The owner can stop it at any time.
create table if not exists public.fb_imports (
  venue_id text primary key references public.venues(id) on delete cascade,
  page_id text not null, page_name text, page_url text,
  secret_id uuid, connected_by uuid references auth.users(id) on delete set null,
  connected_at timestamptz not null default now(), enabled boolean not null default true,
  last_run_at timestamptz, last_new int, last_posts int, last_error text);
alter table public.fb_imports enable row level security;

create table if not exists public.fb_post_finds (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null references public.venues(id) on delete cascade,
  post_id text not null unique, message text, permalink text, posted_at timestamptz,
  status text not null default 'pending' check (status in ('pending','dismissed','added')),
  created_at timestamptz not null default now(), decided_at timestamptz);
alter table public.fb_post_finds enable row level security;

create or replace function public._can_manage_bar(p_user uuid, p_venue text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.venues v where v.id = p_venue and v.claimed_by = p_user)
      or exists (select 1 from public.admins a where a.user_id = p_user);
$$;

-- Server only: save (or replace) the page link and its key
create or replace function public._fb_import_save(p_user uuid, p_venue text, p_page_id text, p_page_name text, p_page_url text, p_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public._can_manage_bar(p_user, p_venue) then raise exception 'not_owner'; end if;
  select secret_id into sid from public.fb_imports where venue_id = p_venue;
  if sid is not null and exists (select 1 from vault.secrets where id = sid) then
    perform vault.update_secret(sid, p_token);
  else
    sid := vault.create_secret(p_token, 'fb_page_' || p_venue || '_' || extract(epoch from now())::bigint, 'Facebook page key for Cyprus Nights event import');
  end if;
  insert into public.fb_imports (venue_id, page_id, page_name, page_url, secret_id, connected_by, connected_at, enabled, last_error)
  values (p_venue, p_page_id, left(p_page_name, 200), left(p_page_url, 300), sid, p_user, now(), true, null)
  on conflict (venue_id) do update set page_id = excluded.page_id, page_name = excluded.page_name, page_url = excluded.page_url,
    secret_id = excluded.secret_id, connected_by = excluded.connected_by, connected_at = now(), enabled = true, last_error = null;
end $$;

create or replace function public._fb_import_list(p_venue text default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('venue', f.venue_id, 'page', f.page_id, 'name', v.name, 'token', s.decrypted_secret)), '[]'::jsonb)
  from public.fb_imports f join public.venues v on v.id = f.venue_id join vault.decrypted_secrets s on s.id = f.secret_id
  where f.enabled and (p_venue is null or f.venue_id = p_venue);
$$;

-- Server only: add upcoming Facebook Events as shows (same rules as the website check, without "gone" alerts)
create or replace function public._fb_events_save(p_venue text, p_items jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare it jsonb; d date; t text; made int := 0; today date := (now() at time zone 'Asia/Nicosia')::date; eid uuid; added uuid[] := '{}';
begin
  if not exists (select 1 from public.venues where id = p_venue) then return 0; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) loop
    begin d := (it->>'date')::date; exception when others then continue; end;
    t := left(btrim(coalesce(it->>'title','')), 140);
    if d is null or d < today or d > today + 120 or t = '' or public._sched_norm(t) = '' then continue; end if;
    if exists (select 1 from public.events e where e.venue_id = p_venue and e.event_date = d and public._sched_same(e.title, t)) then continue; end if;
    if exists (select 1 from public.schedule_finds f where f.venue_id = p_venue and f.event_date = d and public._sched_same(f.title, t)) then continue; end if;
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by, descr)
      values (p_venue, '{}', t, d, coalesce(nullif(left(btrim(coalesce(it->>'time','')),40),''), 'time not published'), 'facebook page', null,
              nullif(left(btrim(coalesce(it->>'descr','')), 1500), ''))
      returning id into eid;
    insert into public.schedule_finds (venue_id, event_date, title, time_text, source_url, status, decided_at, event_id)
      values (p_venue, d, t, nullif(left(btrim(coalesce(it->>'time','')),40),''), nullif(it->>'url',''), 'added', now(), eid)
      on conflict do nothing;
    made := made + 1; added := added || eid;
  end loop;
  perform public._sched_tell(added, true);
  return made;
end $$;

create or replace function public._fb_posts_save(p_venue text, p_posts jsonb) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with ins as (
    insert into public.fb_post_finds (venue_id, post_id, message, permalink, posted_at)
    select p_venue, x->>'id', left(x->>'message', 2000), left(x->>'url', 400), (x->>'at')::timestamptz
    from jsonb_array_elements(coalesce(p_posts,'[]'::jsonb)) x where coalesce(x->>'id','') <> ''
    on conflict (post_id) do nothing returning 1)
  select count(*) into n from ins;
  return n;
end $$;

create or replace function public._fb_import_ran(p_venue text, p_new int, p_posts int, p_error text) returns void
language sql security definer set search_path = '' as $$
  update public.fb_imports set last_run_at = now(), last_new = p_new, last_posts = p_posts, last_error = left(p_error, 300) where venue_id = p_venue;
$$;

-- Weekly timer, and "Check now"
create or replace function public._kick_fb_import(p_venue text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://wisabofypanacfgxlcmf.supabase.co/functions/v1/fb-import',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'push_cron_secret')),
    body := jsonb_build_object('mode', 'run', 'venue', p_venue), timeout_milliseconds := 60000);
end $$;

-- For the owner (and admins)
create or replace function public.fb_import_status(p_venue text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare f record;
begin
  if not public._can_manage_bar((select auth.uid()), p_venue) then raise exception 'not_allowed'; end if;
  select * into f from public.fb_imports where venue_id = p_venue;
  if not found then return jsonb_build_object('connected', false); end if;
  return jsonb_build_object('connected', true, 'enabled', f.enabled, 'page_name', f.page_name, 'page_url', f.page_url, 'since', f.connected_at,
    'last_run_at', f.last_run_at, 'last_new', f.last_new, 'last_posts', f.last_posts, 'last_error', f.last_error,
    'total', (select count(*) from public.events e where e.venue_id = p_venue and e.source = 'facebook page'));
end $$;

create or replace function public.fb_import_off(p_venue text) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  if not public._can_manage_bar((select auth.uid()), p_venue) then raise exception 'not_allowed'; end if;
  delete from public.fb_imports where venue_id = p_venue returning secret_id into sid;
  if sid is not null then delete from vault.secrets where id = sid; end if;
end $$;

create or replace function public.fb_import_run(p_venue text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public._can_manage_bar((select auth.uid()), p_venue) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from public.fb_imports where venue_id = p_venue and enabled) then raise exception 'not_connected'; end if;
  if exists (select 1 from public.fb_imports where venue_id = p_venue and last_run_at > now() - interval '3 minutes') then raise exception 'too_soon'; end if;
  update public.fb_imports set last_run_at = now(), last_error = null where venue_id = p_venue;
  perform public._kick_fb_import(p_venue);
end $$;

-- Admin: Facebook posts that may be shows
create or replace function public.admin_fb_posts() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'venue', p.venue_id, 'name', v.name, 'message', p.message, 'url', p.permalink, 'at', p.posted_at) order by p.posted_at desc)
    from public.fb_post_finds p join public.venues v on v.id = p.venue_id where p.status = 'pending'), '[]'::jsonb);
end $$;

create or replace function public.admin_fb_post_decide(p_id uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_status not in ('dismissed','added') then raise exception 'bad_status'; end if;
  update public.fb_post_finds set status = p_status, decided_at = now() where id = p_id;
  perform public._admin_log('admin_fb_post_decide', jsonb_build_object('p_id', p_id, 'p_status', p_status));
end $$;

revoke all on function public._can_manage_bar(uuid,text) from public, anon, authenticated;
revoke all on function public._fb_import_save(uuid,text,text,text,text,text) from public, anon, authenticated;
revoke all on function public._fb_import_list(text) from public, anon, authenticated;
revoke all on function public._fb_events_save(text,jsonb) from public, anon, authenticated;
revoke all on function public._fb_posts_save(text,jsonb) from public, anon, authenticated;
revoke all on function public._fb_import_ran(text,int,int,text) from public, anon, authenticated;
revoke all on function public._kick_fb_import(text) from public, anon, authenticated;
grant execute on function public._can_manage_bar(uuid,text), public._fb_import_save(uuid,text,text,text,text,text), public._fb_import_list(text),
  public._fb_events_save(text,jsonb), public._fb_posts_save(text,jsonb), public._fb_import_ran(text,int,int,text) to service_role;
revoke all on function public.fb_import_status(text), public.fb_import_off(text), public.fb_import_run(text), public.admin_fb_posts(), public.admin_fb_post_decide(uuid,text) from public, anon;
grant execute on function public.fb_import_status(text), public.fb_import_off(text), public.fb_import_run(text), public.admin_fb_posts(), public.admin_fb_post_decide(uuid,text) to authenticated;

select cron.schedule('fb-import', '52 5 * * 1', $c$select public._kick_fb_import()$c$);
