-- Admin tools for one show at a time: find, merge two shows, remove one.
-- Remove asks why: the bar cancelled / the act cancelled (counts toward that side's
-- cancellations) or other (no blame: the show is deleted and remembered in
-- removed_shows so website, listing and Muse re-imports do not bring it back).

create table if not exists public.removed_shows (
  id bigint generated always as identity primary key,
  event_id uuid,
  muse_id text,
  venue_id text,
  event_date date,
  title text,
  title_key text,
  note text,
  removed_by uuid,
  removed_at timestamptz not null default now()
);
alter table public.removed_shows enable row level security;
create index if not exists removed_shows_vd on public.removed_shows (venue_id, event_date);
create index if not exists removed_shows_muse on public.removed_shows (muse_id) where muse_id is not null;

create or replace function public._show_key(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]+', '', 'g')
$$;

-- Imports (no posted_by) skip a show the admin removed. Owner/act posts still go in.
create or replace function public._skip_removed_show() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.posted_by is null and exists (
    select 1 from public.removed_shows r
    where (new.muse_id is not null and r.muse_id = new.muse_id)
       or (r.venue_id = new.venue_id and r.event_date = new.event_date
           and r.title_key = public._show_key(new.title))) then
    return null;
  end if;
  return new;
end $$;
drop trigger if exists events_skip_removed on public.events;
create trigger events_skip_removed before insert on public.events
  for each row execute function public._skip_removed_show();

create or replace function public.admin_show_search(q text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare k text := btrim(coalesce(q, ''));
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if length(k) < 2 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(x order by x->>'date', x->>'title') from (
    select jsonb_build_object('id', e.id, 'title', e.title, 'date', e.event_date, 'time', e.time_text,
      'venue', v.name, 'venue_id', e.venue_id, 'cancelled', e.cancelled_at is not null) x
    from public.events e left join public.venues v on v.id = e.venue_id
    where e.event_date >= current_date - 14
      and (e.title ilike '%' || k || '%' or v.name ilike '%' || k || '%' or e.id::text = k)
    order by e.event_date, e.title limit 25) s), '[]'::jsonb);
end $$;

create or replace function public.admin_show_merge(p_keep uuid, p_drop uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare k record; d record;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_keep is null or p_drop is null or p_keep = p_drop then raise exception 'same_show'; end if;
  select e.*, v.name vname into k from public.events e left join public.venues v on v.id = e.venue_id where e.id = p_keep;
  select e.*, v.name vname into d from public.events e left join public.venues v on v.id = e.venue_id where e.id = p_drop;
  if k.id is null or d.id is null then raise exception 'not_found'; end if;
  perform public._merge_events(p_keep, p_drop);
  insert into public.dup_checks (kind, a_id, b_id, score, reason, certain, status, kept_id, dropped_label, found_at, decided_at, decided_by)
  values ('show', p_keep::text, p_drop::text, 1, 'Merged by hand from the show page or merge tool', true, 'merged', p_keep::text,
    left(d.title || ' · ' || coalesce(d.vname, '') || ' · ' || d.event_date, 200), now(), now(), auth.uid())
  on conflict (kind, a_id, b_id) do update set status = 'merged', kept_id = excluded.kept_id, decided_at = now(), decided_by = auth.uid();
  perform public._admin_log('admin_show_merge', jsonb_build_object('keep', p_keep, 'drop', p_drop, 'dropped', d.title), k.title);
  return jsonb_build_object('kept', k.title, 'date', k.event_date, 'venue', k.vname);
end $$;

create or replace function public.admin_show_remove(p_event uuid, p_why text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare e record; n text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_why not in ('venue', 'act', 'other') then raise exception 'bad_reason'; end if;
  select * into e from public.events where id = p_event;
  if e.id is null then raise exception 'not_found'; end if;
  if p_why in ('venue', 'act') then
    if p_why = 'act' and coalesce(array_length(e.act_ids, 1), 0) = 0 then raise exception 'no_act'; end if;
    if e.cancelled_at is not null then raise exception 'already_cancelled'; end if;
    update public.events set cancelled_at = now(), cancelled_by = auth.uid(), cancelled_as = p_why,
      cancelled_act = case when p_why = 'act' then e.act_ids[1] end,
      cancel_reason = case when n is not null and length(n) >= 10 then left(n, 300)
        when p_why = 'act' then 'The act cancelled (confirmed by the Cyprus Nights team).'
        else 'The bar cancelled (confirmed by the Cyprus Nights team).' end,
      cancel_check = 'real'
    where id = p_event;
  else
    insert into public.removed_shows (event_id, muse_id, venue_id, event_date, title, title_key, note, removed_by)
    values (e.id, e.muse_id, e.venue_id, e.event_date, e.title, public._show_key(e.title), n, auth.uid());
    delete from public.events where id = p_event;
  end if;
  perform public._admin_log('admin_show_remove', jsonb_build_object('event', p_event, 'why', p_why, 'note', n), e.title);
  return jsonb_build_object('title', e.title, 'why', p_why);
end $$;

revoke all on function public.admin_show_search(text), public.admin_show_merge(uuid, uuid), public.admin_show_remove(uuid, text, text) from public, anon;
grant execute on function public.admin_show_search(text), public.admin_show_merge(uuid, uuid), public.admin_show_remove(uuid, text, text) to authenticated;
revoke all on function public._skip_removed_show(), public._show_key(text) from public, anon, authenticated;
