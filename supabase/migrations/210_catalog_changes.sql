-- 210 (dev note 28): let the app keep the bar, act, show and taxi lists on the phone and download only what changed.
-- Why: every app open read ~1 MB (2,700 places, 2,000 shows). On the free plan (5 GB downloads a month) that is only
-- ~5,000 opens. With this the phone keeps its copy and asks "what changed since <time>?", usually a few KB.
-- * updated_at on the four tables, set by a trigger on every insert/update.
-- * catalog_gone remembers deleted ids (kept 30 days; the app does a full reload if its copy is older than 14 days).
-- * catalog_changes(p_since) returns the changed rows the caller is allowed to see, with exactly the columns the
--   app reads (keep in step with VENUE_COLS/ACT_COLS/EV_COLS/TAXI_COLS in src/js/01_map_data.js), plus the ids
--   that were deleted or that the caller can no longer see (hidden place, cancelled show). It applies the same
--   rules as the public read policies (hidden places only for their owner or an admin; cancelled shows never).
--   Security definer so it can list "gone" ids, but it never returns a row the caller couldn't read anyway.
-- * p_since null = just tell me the server time (used before a full load).
alter table public.venues add column if not exists updated_at timestamptz not null default now();
alter table public.acts   add column if not exists updated_at timestamptz not null default now();
alter table public.events add column if not exists updated_at timestamptz not null default now();
alter table public.taxis  add column if not exists updated_at timestamptz not null default now();
create index if not exists venues_updated_at on public.venues(updated_at);
create index if not exists acts_updated_at on public.acts(updated_at);
create index if not exists events_updated_at on public.events(updated_at);
create index if not exists taxis_updated_at on public.taxis(updated_at);

create or replace function public._catalog_touch() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end $$;

create table if not exists public.catalog_gone (tbl text not null, id text not null, at timestamptz not null default now());
create index if not exists catalog_gone_at on public.catalog_gone(at);
alter table public.catalog_gone enable row level security; -- no policies: only read through catalog_changes

create or replace function public._catalog_gone() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into public.catalog_gone(tbl, id) values (tg_table_name, old.id::text); return old; end $$;

do $$ declare t text; begin
  foreach t in array array['venues','acts','events','taxis'] loop
    execute format('drop trigger if exists catalog_touch on public.%I', t);
    execute format('create trigger catalog_touch before insert or update on public.%I for each row execute function public._catalog_touch()', t);
    execute format('drop trigger if exists catalog_gone on public.%I', t);
    execute format('create trigger catalog_gone after delete on public.%I for each row execute function public._catalog_gone()', t);
  end loop;
end $$;

create or replace function public.catalog_changes(p_since timestamptz) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); adm boolean := public.is_admin(); out jsonb;
begin
  if p_since is null then return jsonb_build_object('now', now()); end if;
  if p_since < now() - interval '30 days' then return jsonb_build_object('now', now(), 'full', true); end if;
  select jsonb_build_object(
    'now', now(),
    'venues', coalesce((select jsonb_agg(to_jsonb(x)) from (
       select hidden,id,kind,name,area,district,lat,lng,phone,website,bio,tier,source,level,hours,hours_lines,hours_note,booking_url,pic_url,banner_url,links,seed,claimed_by,tags,test_only
       from public.venues v where v.updated_at >= p_since and ((not v.hidden) or v.claimed_by = uid or adm)) x), '[]'::jsonb),
    'acts', coalesce((select jsonb_agg(to_jsonb(x)) from (
       select hidden,id,name,descr,bio,slot,home_venue,pic_url,banner_url,links,claimed_by,tags,test_only
       from public.acts a where a.updated_at >= p_since and ((not a.hidden) or a.claimed_by = uid or adm)) x), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(x)) from (
       select id,venue_id,act_ids,title,event_date,time_text,source,source_url,series_id,descr,pic_url,update_msg,update_at,fixture_id
       from public.events e where e.updated_at >= p_since and e.cancelled_at is null) x), '[]'::jsonb),
    'taxis', coalesce((select jsonb_agg(to_jsonb(x)) from (
       select id,name,area,district,lat,lng,phone,website,bio,hours,hours_lines,hours_note,level,links,pic_url,banner_url,source,claimed_by
       from public.taxis t where t.updated_at >= p_since) x), '[]'::jsonb),
    'gone', jsonb_build_object(
       'venues', coalesce((select jsonb_agg(id) from (
          select id from public.venues v where v.updated_at >= p_since and not ((not v.hidden) or v.claimed_by = uid or adm)
          union select id from public.catalog_gone g where g.tbl = 'venues' and g.at >= p_since) z), '[]'::jsonb),
       'acts', coalesce((select jsonb_agg(id) from (
          select id from public.acts a where a.updated_at >= p_since and not ((not a.hidden) or a.claimed_by = uid or adm)
          union select id from public.catalog_gone g where g.tbl = 'acts' and g.at >= p_since) z), '[]'::jsonb),
       'events', coalesce((select jsonb_agg(id) from (
          select id::text id from public.events e where e.updated_at >= p_since and e.cancelled_at is not null
          union select id from public.catalog_gone g where g.tbl = 'events' and g.at >= p_since) z), '[]'::jsonb),
       'taxis', coalesce((select jsonb_agg(id) from public.catalog_gone g where g.tbl = 'taxis' and g.at >= p_since), '[]'::jsonb)
    )) into out;
  return out;
end $$;
revoke all on function public.catalog_changes(timestamptz) from public;
grant execute on function public.catalog_changes(timestamptz) to anon, authenticated;
revoke all on function public._catalog_gone() from public, anon, authenticated;
revoke all on function public._catalog_touch() from public, anon, authenticated;

-- Old "gone" rows are only needed for 30 days
do $$ begin
  if exists (select 1 from cron.job where jobname = 'catalog-gone-cleanup') then perform cron.unschedule('catalog-gone-cleanup'); end if;
  perform cron.schedule('catalog-gone-cleanup', '17 3 * * *', $c$delete from public.catalog_gone where at < now() - interval '30 days'$c$);
end $$;
