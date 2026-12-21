-- 209: the admin is treated like the owner in a bar's or act's owner tools
-- (owner, 21 Dec 2026: "I should be treated like the owner when I hit admin tools").
-- _biz_owner_ok is the one gate for the shop, what's shown on the page, looks, flair,
-- challenges, highlights and thank-yous, so adding the admin here covers them all.
-- This is a security-definer function, not a read policy, so is_admin() is fine here.
create or replace function public._biz_owner_ok(p_kind text, p_target text)
 returns boolean language sql stable security definer set search_path to ''
as $function$
  select (select auth.uid()) is not null and (
    public.is_admin()
    or (p_kind = 'venue' and exists (select 1 from public.venues where id = p_target and claimed_by = (select auth.uid())))
    or (p_kind = 'act' and exists (select 1 from public.acts where id = p_target and claimed_by = (select auth.uid())))) $function$;
