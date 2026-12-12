-- 138: birthday and anniversary gift points are spending-only ('grant'), so they never count towards levels,
-- leaderboards or Bar of the Month vote weight. Points resets keep them (refs birthday:YYYY / anniversary:YYYY).
-- Applied by editing _send_gifts(), _points_reset(uuid) and admin_biz_points_reset(text,text) in place.
update public.points_ledger set reason = 'grant' where reason = 'gift' and ref like 'birthday:%';
update public.biz_points set reason = 'grant' where reason = 'gift' and ref like 'anniversary:%';
