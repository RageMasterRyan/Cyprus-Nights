-- 175: "Remove from the map" is now the only way to hide a bar, place or act (owner's request, 19 Dec 2026).
-- The old "Hide it" button (admin_biz_hide) is gone from the app. The function stays only so old
-- Activity-log "Undo" entries still work, but it now goes through remove/restore, so every hide is
-- recorded in Admin -> Removed. Owners are told, as the old Hide did.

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
  perform public._biz_notify(p_kind, p_target, nm || ' has been taken off the Cyprus Nights map by the team. You can still see and edit it. If you have a question, please use Report a problem at the top of the page.');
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
  perform public._biz_notify(p_kind, p_target, nm || ' is back on the Cyprus Nights map.');
  return jsonb_build_object('ok', true, 'name', nm);
end $$;

create or replace function public.admin_biz_hide(p_kind text, p_target text, p_hide boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if coalesce(p_hide, false) then perform public.admin_remove_profile(p_kind, p_target, 'Undo in the activity log');
  else perform public.admin_restore_profile(p_kind, p_target); end if;
  return coalesce(p_hide, false);
end $$;

-- Anything hidden with the old button goes into the Removed folder, so nothing is hidden without a record.
insert into public.removed_profiles (kind, target_id, name, district, reason, note)
select 'venue', v.id, v.name, v.district, 'manual', 'Hidden with the old Hide button'
from public.venues v where v.hidden and not exists (select 1 from public.removed_profiles r where r.kind = 'venue' and r.target_id = v.id and r.restored_at is null);
insert into public.removed_profiles (kind, target_id, name, reason, note)
select 'act', a.id, a.name, 'manual', 'Hidden with the old Hide button'
from public.acts a where a.hidden and not exists (select 1 from public.removed_profiles r where r.kind = 'act' and r.target_id = a.id and r.restored_at is null);
