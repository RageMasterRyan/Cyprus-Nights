-- 159: followers list for owners and loyalty achievements (dev note 10, 18 Dec 2026).
-- * owner_followers(kind, id): every current follower with the date they followed, how long ago, and their display name
--   ONLY when that member's trophy page is public (on_leaderboard). Everyone else is "A member". Owner or admin only.
-- * Members: Loyal Fan (follow a bar or act for a year, silver) and Ride or Die (3 years, gold), lifetime.
-- * Bars and acts: kept 10 / 50 / 100 followers for a year (bronze/silver/gold) and for 3 years (silver/gold/legend), lifetime.
--   Unfollowing deletes the follows row, so only people still following count.
-- * Time alone unlocks these, so a daily job (cron 'follow-anniversaries') re-checks everyone whose follow turned 1 or 3 years old.

create or replace function public.owner_followers(p_kind text, p_id text) returns jsonb
language plpgsql stable security definer set search_path to '' as $$
begin
  if not (case p_kind when 'venue' then public.can_manage_venue(p_id) when 'act' then public.can_manage_act(p_id) else false end)
    then raise exception 'not_owner'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id),
    'y1', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id and f.created_at <= now() - interval '365 days'),
    'y3', (select count(*) from public.follows f where f.kind = p_kind and f.target_id = p_id and f.created_at <= now() - interval '1095 days'),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('at', q.created_at, 'name', q.nm) order by q.created_at)
      from (select f.created_at, case when p.on_leaderboard then p.username end nm
            from public.follows f left join public.profiles p on p.id = f.user_id
            where f.kind = p_kind and f.target_id = p_id order by f.created_at limit 1000) q), '[]'::jsonb));
end $$;
revoke execute on function public.owner_followers(text, text) from public, anon;
grant execute on function public.owner_followers(text, text) to authenticated;

do $$ declare f text; g text;
begin
  -- member achievement list
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  if f not like '%loyal_fan%' then
    g := replace(f, $a$('l_lb_m1','Hall of Legends','legend',3,'life','lb_m1')$a$,
      $a$('l_lb_m1','Hall of Legends','legend',3,'life','lb_m1'), ('loyal_fan','Loyal Fan','silver',1,'life','fol1y'), ('ride_or_die','Ride or Die','gold',1,'life','fol3y')$a$);
    if g = f then raise exception '_achv_def edit did not apply'; end if; execute g;
  end if;
  -- member counts
  f := pg_get_functiondef('public._achv_life(uuid)'::regprocedure);
  if f not like '%fol1y%' then
    g := replace(f, $a$  union all select 'lb_' || code, count(*)::int from public.lb_awards where kind = 'member'$a$,
      $a$  union all select 'fol1y', (select count(*) from public.follows fo where fo.user_id = p_uid and fo.created_at <= now() - interval '365 days')::int
  union all select 'fol3y', (select count(*) from public.follows fo where fo.user_id = p_uid and fo.created_at <= now() - interval '1095 days')::int
  union all select 'lb_' || code, count(*)::int from public.lb_awards where kind = 'member'$a$);
    if g = f then raise exception '_achv_life edit did not apply'; end if; execute g;
  end if;
  -- business achievement list
  f := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  if f not like '%vl_keep10%' then
    g := replace(f, $a$('act','a_verified','Verified','bronze',1,'life','verified')$a$,
      $a$('act','a_verified','Verified','bronze',1,'life','verified'),
  ('venue','vl_keep10','Loyal Ten','bronze',10,'life','keep1y'), ('venue','vl_keep50','Loyal Fifty','silver',50,'life','keep1y'), ('venue','vl_keep100','Loyal Hundred','gold',100,'life','keep1y'),
  ('venue','vl_keep3_10','Old Friends','silver',10,'life','keep3y'), ('venue','vl_keep3_50','Through Thick and Thin','gold',50,'life','keep3y'), ('venue','vl_keep3_100','Lifers','legend',100,'life','keep3y'),
  ('act','al_keep10','Loyal Ten','bronze',10,'life','keep1y'), ('act','al_keep50','Loyal Fifty','silver',50,'life','keep1y'), ('act','al_keep100','Loyal Hundred','gold',100,'life','keep1y'),
  ('act','al_keep3_10','Old Friends','silver',10,'life','keep3y'), ('act','al_keep3_50','Through Thick and Thin','gold',50,'life','keep3y'), ('act','al_keep3_100','Lifers','legend',100,'life','keep3y')$a$);
    if g = f then raise exception '_biz_achv_def edit did not apply'; end if; execute g;
  end if;
  -- business counts
  f := pg_get_functiondef('public._biz_life(text,text)'::regprocedure);
  if f not like '%keep1y%' then
    g := replace(f, $a$  union all select 'verified', count(*)::int from public.claims$a$,
      $a$  union all select 'keep1y', count(*)::int from public.follows fo where fo.kind = p_kind and fo.target_id = p_target and fo.created_at <= now() - interval '365 days'
  union all select 'keep3y', count(*)::int from public.follows fo where fo.kind = p_kind and fo.target_id = p_target and fo.created_at <= now() - interval '1095 days'
  union all select 'verified', count(*)::int from public.claims$a$);
    if g = f then raise exception '_biz_life edit did not apply'; end if; execute g;
  end if;
end $$;

-- Daily: anyone whose follow turned 1 or 3 years old in the last 3 days gets their achievements re-checked
create or replace function public._follow_anniversaries() returns void
language plpgsql security definer set search_path to '' as $$
declare r record;
begin
  for r in select distinct f.user_id from public.follows f
           where (f.created_at between now() - interval '368 days' and now() - interval '365 days')
              or (f.created_at between now() - interval '1098 days' and now() - interval '1095 days') loop
    perform public._award(r.user_id);
  end loop;
  for r in select distinct f.kind, f.target_id from public.follows f
           where (f.created_at between now() - interval '368 days' and now() - interval '365 days')
              or (f.created_at between now() - interval '1098 days' and now() - interval '1095 days') loop
    perform public._biz_award(r.kind, r.target_id, public._biz_level(public._biz_total(r.kind, r.target_id), r.kind));
  end loop;
end $$;
revoke execute on function public._follow_anniversaries() from public, anon, authenticated;
select cron.unschedule('follow-anniversaries') where exists (select 1 from cron.job where jobname = 'follow-anniversaries');
select cron.schedule('follow-anniversaries', '17 3 * * *', $c$select public._follow_anniversaries()$c$);
