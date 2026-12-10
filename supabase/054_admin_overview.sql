-- 054: One-screen admin overview: this week against last week, the busiest bars, and the points economy.
create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare t0 timestamptz := now() - interval '7 days'; t1 timestamptz := now() - interval '14 days';
        d0 date := (now() at time zone 'Asia/Nicosia')::date - 6; d1 date := (now() at time zone 'Asia/Nicosia')::date - 13;
        tv text[] := array(select id from public.venues where test_only);
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return jsonb_build_object(
    'accounts', (select count(*) from public.profiles),
    'push', (select count(distinct user_id) from public.push_subs),
    'week', jsonb_build_object(
      'signups', jsonb_build_array((select count(*) from public.profiles where created_at >= t0), (select count(*) from public.profiles where created_at >= t1 and created_at < t0)),
      'active', jsonb_build_array(
         (select count(distinct x) from (select user_id x from public.stamps where created_at >= t0 union select user_id from public.points_ledger where created_at >= t0 and amount > 0) a),
         (select count(distinct x) from (select user_id x from public.stamps where created_at >= t1 and created_at < t0 union select user_id from public.points_ledger where created_at >= t1 and created_at < t0 and amount > 0) a)),
      'checkins', jsonb_build_array((select count(*) from public.biz_points where kind = 'venue' and reason = 'checkin' and not (target = any(tv)) and created_at >= t0),
                                    (select count(*) from public.biz_points where kind = 'venue' and reason = 'checkin' and not (target = any(tv)) and created_at >= t1 and created_at < t0)),
      'visits', jsonb_build_array((select count(*) from public.stamps where not (venue_id = any(tv)) and created_at >= t0), (select count(*) from public.stamps where not (venue_id = any(tv)) and created_at >= t1 and created_at < t0)),
      'reviews', jsonb_build_array((select count(*) from public.reviews where not (coalesce(venue_id,'') = any(tv)) and created_at >= t0), (select count(*) from public.reviews where not (coalesce(venue_id,'') = any(tv)) and created_at >= t1 and created_at < t0)),
      'follows', jsonb_build_array((select count(*) from public.follows where created_at >= t0), (select count(*) from public.follows where created_at >= t1 and created_at < t0)),
      'going', jsonb_build_array((select count(*) from public.going where created_at >= t0), (select count(*) from public.going where created_at >= t1 and created_at < t0)),
      'views', jsonb_build_array((select coalesce(sum(n),0) from public.profile_views where day >= d0 and not (target_id = any(tv))), (select coalesce(sum(n),0) from public.profile_views where day >= d1 and day < d0 and not (target_id = any(tv))))),
    'top', coalesce((select jsonb_agg(x order by (x->>'visits')::int desc, (x->>'views')::int desc) from (
        select jsonb_build_object('id', v.id, 'name', v.name,
          'visits', (select count(*) from public.stamps s where s.venue_id = v.id and s.created_at >= t0),
          'checkins', (select count(*) from public.biz_points b where b.kind = 'venue' and b.target = v.id and b.reason = 'checkin' and b.created_at >= t0),
          'reviews', (select count(*) from public.reviews r where r.venue_id = v.id and r.kind = 'venue' and r.created_at >= t0),
          'views', (select coalesce(sum(n),0) from public.profile_views p where p.kind = 'venue' and p.target_id = v.id and p.day >= d0)) x
        from public.venues v where not v.test_only
         and (exists (select 1 from public.stamps s where s.venue_id = v.id and s.created_at >= t0)
              or exists (select 1 from public.profile_views p where p.kind = 'venue' and p.target_id = v.id and p.day >= d0))
        order by (select count(*) from public.stamps s where s.venue_id = v.id and s.created_at >= t0) desc,
                 (select coalesce(sum(n),0) from public.profile_views p where p.kind = 'venue' and p.target_id = v.id and p.day >= d0) desc
        limit 5) t), '[]'),
    'points', jsonb_build_object(
      'balances', (select coalesce(sum(amount),0) from public.points_ledger),
      'holders', (select count(*) from (select user_id from public.points_ledger group by user_id having sum(amount) > 0) h),
      'earned', (select coalesce(sum(amount),0) from public.points_ledger where amount > 0 and created_at >= t0),
      'spent', (select coalesce(-sum(amount),0) from public.points_ledger where reason = 'spend' and created_at >= t0),
      'taken', (select coalesce(-sum(amount),0) from public.points_ledger where reason = 'adjust' and created_at >= t0),
      'biz_balances', (select coalesce(sum(amount),0) from public.biz_points where not (target = any(tv))),
      'biz_earned', (select coalesce(sum(amount),0) from public.biz_points where amount > 0 and not (target = any(tv)) and created_at >= t0),
      'biz_spent', (select coalesce(-sum(amount),0) from public.biz_points where amount < 0 and not (target = any(tv)) and created_at >= t0)),
    'flags', (select count(*) from public.visit_flags where resolved_at is null));
end $$;
revoke all on function public.admin_overview() from public, anon;
grant execute on function public.admin_overview() to authenticated;
