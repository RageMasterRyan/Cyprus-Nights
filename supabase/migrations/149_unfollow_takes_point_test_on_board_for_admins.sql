-- 149: Unfollowing takes the business's follow point back, and test bars and acts show on the leaderboards for admins only (17 Dec 2026).
-- Applied as migration 'unfollow_takes_point_test_on_board_for_admins'. Saved afterwards from the database's migration history; the text below is exactly what ran.
create or replace function public._biz_on_unfollow() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  -- losing a follower takes back the follow point (following again gives it back), so points match real followers
  if old.kind in ('venue','act') then
    delete from public.biz_points where kind = old.kind and target = old.target_id and reason = 'follow' and ref = old.user_id::text;
  end if;
  return null;
end $$;
revoke all on function public._biz_on_unfollow() from public, anon, authenticated;
drop trigger if exists biz_on_unfollow on public.follows;
create trigger biz_on_unfollow after delete on public.follows for each row execute function public._biz_on_unfollow();
do $m$
declare d text := pg_get_functiondef('public.biz_leaderboard(text,text,text,text[])'::regprocedure); n text;
begin
  n := replace(d, 'v.id = sc.id and not v.test_only and', 'v.id = sc.id and (not v.test_only or public.is_admin()) and');
  n := replace(n, 'a.id = sc.id and not coalesce(a.test_only, false))', 'a.id = sc.id and (not coalesce(a.test_only, false) or public.is_admin()))');
  if n = d or position('public.is_admin()))' in n) = 0 then raise exception 'pattern'; end if;
  execute n;
end $m$;
