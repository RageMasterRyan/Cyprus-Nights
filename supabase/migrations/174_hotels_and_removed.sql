-- 19 Dec 2026 (owner's asks):
-- 1) Hotels: a new place type, purple on the map. A hotel with a bar carries the "hotel_bar" tag and is listed under Bars too.
-- 2) "Remove" for admins: never deletes. The profile is hidden (off the map, lists and search for everyone but its owner
--    and admins) and recorded in removed_profiles, the "Removed" folder, so it can be checked or restored later.
--    reason 'auto_no_hours' is reserved for automatic removals; nothing uses it yet (places without hours stay on the map
--    and are only left out of "Open now", which the app does).
alter table public.venues drop constraint if exists venues_kind_check;
alter table public.venues add constraint venues_kind_check check (kind = any (array['bar','taverna','restaurant','cafe','event_venue','hotel']));

create table if not exists public.removed_profiles (
  id bigserial primary key,
  kind text not null check (kind in ('venue','act')),
  target_id text not null,
  name text,
  district text,
  reason text not null default 'manual' check (reason in ('manual','auto_no_hours')),
  note text check (note is null or length(note) <= 300),
  removed_by uuid references auth.users(id) on delete set null,
  removed_at timestamptz not null default now(),
  restored_at timestamptz,
  restored_by uuid references auth.users(id) on delete set null
);
create index if not exists removed_profiles_target on public.removed_profiles (kind, target_id);
create index if not exists removed_profiles_removed_by_ix on public.removed_profiles (removed_by);
create index if not exists removed_profiles_restored_by_ix on public.removed_profiles (restored_by);
alter table public.removed_profiles enable row level security; -- admins only, through the functions below

create or replace function public.admin_remove_profile(p_kind text, p_target text, p_note text default null)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare nm text; dist text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind = 'venue' then
    update public.venues set hidden = true where id = p_target returning name, district into nm, dist;
  elsif p_kind = 'act' then
    update public.acts set hidden = true where id = p_target returning name into nm;
  else raise exception 'bad_kind'; end if;
  if nm is null then raise exception 'no_such_profile'; end if;
  if not exists (select 1 from public.removed_profiles where kind = p_kind and target_id = p_target and restored_at is null) then
    insert into public.removed_profiles (kind, target_id, name, district, reason, note, removed_by)
    values (p_kind, p_target, nm, dist, 'manual', nullif(btrim(left(coalesce(p_note, ''), 300)), ''), auth.uid());
  end if;
  perform public._admin_log('admin_remove_profile', jsonb_build_object('p_kind', p_kind, 'p_target', p_target), 'Removed ' || nm || coalesce(' · ' || nullif(btrim(p_note), ''), ''));
  return jsonb_build_object('ok', true, 'name', nm);
end $$;

create or replace function public.admin_restore_profile(p_kind text, p_target text)
returns jsonb language plpgsql security definer set search_path to '' as $$
declare nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind = 'venue' then update public.venues set hidden = false where id = p_target returning name into nm;
  elsif p_kind = 'act' then update public.acts set hidden = false where id = p_target returning name into nm;
  else raise exception 'bad_kind'; end if;
  if nm is null then raise exception 'no_such_profile'; end if;
  update public.removed_profiles set restored_at = now(), restored_by = auth.uid() where kind = p_kind and target_id = p_target and restored_at is null;
  perform public._admin_log('admin_restore_profile', jsonb_build_object('p_kind', p_kind, 'p_target', p_target), 'Put back ' || nm);
  return jsonb_build_object('ok', true, 'name', nm);
end $$;

create or replace function public.admin_removed_list()
returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'target', r.target_id,
      'name', coalesce(v.name, a.name, r.name), 'district', coalesce(v.district, r.district), 'reason', r.reason, 'note', r.note,
      'by', (select p.username from public.profiles p where p.id = r.removed_by), 'at', r.removed_at,
      'restored_at', r.restored_at, 'gone', v.id is null and a.id is null) order by r.restored_at is not null, r.removed_at desc)
    from public.removed_profiles r
    left join public.venues v on r.kind = 'venue' and v.id = r.target_id
    left join public.acts a on r.kind = 'act' and a.id = r.target_id), '[]'::jsonb);
end $$;

revoke execute on function public.admin_remove_profile(text, text, text), public.admin_restore_profile(text, text), public.admin_removed_list() from public, anon;
grant execute on function public.admin_remove_profile(text, text, text), public.admin_restore_profile(text, text), public.admin_removed_list() to authenticated;

-- Hotels already listed: the clear stand-alone ones become hotels; two hotel bars get the tag.
update public.venues set kind = 'hotel' where kind = 'event_venue' and name in
  ('Annabelle Hotel','Cavo Zoe Seaside Hotel','Jubilee Hotel Troodos','Minthis Resort','Nissi Beach Resort','Parklane Resort & Spa',
   'Pendeli Resort','Poseidonia Beach Hotel','Radisson Beach Resort','Radisson Blu Hotel','The GrandResort');
update public.venues set tags = array_append(coalesce(tags, '{}'), 'hotel_bar')
  where name in ('Captain''s Bar and Terrace - St. Raphael Resort','King’s Resort Pool Bar') and not ('hotel_bar' = any(coalesce(tags, '{}')));
