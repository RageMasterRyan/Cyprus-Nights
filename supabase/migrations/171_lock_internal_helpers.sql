-- Safety check-up (19 Dec 2026): internal helper functions that the public didn't need to call directly.
-- They are still used inside the database (by other functions and triggers, which run as their owner).
-- _review_visible stays callable: review read policies use it.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('_achv_points','_beta_check','_biz_on_stay_seen','_bom_board','_deal_limit','_event_link_fixture',
                        '_fan_team_log','_member_cover','_member_pinned','_member_style','_shop_price')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
  end loop;
end $$;
alter function public._muse_slug set search_path = public;
