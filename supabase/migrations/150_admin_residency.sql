-- 150: Local or tourist tag for admins, from the private "Where do you live?" answer (17 Dec 2026).
-- Applied as migration 'admin_residency'. Saved afterwards from the database's migration history; the text below is exactly what ran.
-- Local or tourist, from "Where do you live?" (a Cyprus district = local, "I'm visiting Cyprus" = tourist). Admins only for now.
create or replace function public._residency(p_uid uuid) returns text language sql stable security definer set search_path to '' as $$
  select case when d.lives = 'visitor' then 'tourist' when d.lives in ('Ayia Napa','Larnaca','Limassol','Nicosia','Paphos','Famagusta') then 'local' end
  from public.demographics d where d.user_id = p_uid
$$;
revoke all on function public._residency(uuid) from public, anon, authenticated;
create or replace function public.admin_residency() returns jsonb language plpgsql stable security definer set search_path to '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'reviews', coalesce((select jsonb_object_agg(ra.review_id::text, r) from (select ra.review_id, public._residency(ra.user_id) r from public.review_authors ra) ra where r is not null), '{}'),
    'members', coalesce((select jsonb_object_agg(p.id::text, public._residency(p.id)) from public.profiles p where public._residency(p.id) is not null), '{}'));
end $$;
revoke all on function public.admin_residency() from public, anon;
grant execute on function public.admin_residency() to authenticated;
