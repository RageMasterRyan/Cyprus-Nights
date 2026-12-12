-- 118: friends achievements for members, and Bar of the Month lifetime goals of 3 (Hall of Fame), 12 and 30 wins.
do $mig$
declare f text;
begin
  -- Members: friends and nights out with friends
  f := pg_get_functiondef('public._achv_def()'::regprocedure);
  f := replace(f, $a$('l_lb_m10','Leaderboard Regular','gold',6,'life','lb_m10')$a$,
    $a$('first_friend','Plus One','bronze',1,'life','friends'), ('l_friends10','The Crew','silver',10,'life','friends'), ('l_friends25','Social Butterfly','gold',25,'life','friends'),
  ('with_friends','Out with Friends','bronze',1,'life','frnights'), ('l_frnights10','Squad Goals','silver',10,'life','frnights'), ('l_frnights50','Inseparable','gold',50,'life','frnights'),
  ('m_frnights4','Friends Month','silver',4,'month','frnights'),
  ('l_lb_m10','Leaderboard Regular','gold',6,'life','lb_m10')$a$);
  if position('first_friend' in f) = 0 then raise exception '_achv_def edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._achv_life(uuid)'::regprocedure);
  f := replace(f, $a$  union all select 'lb_' || code$a$,
    $a$  union all select 'friends', (select count(*) from public.member_follows mf where mf.follower = p_uid)::int
  union all select 'frnights', (select count(distinct s.night) from s where exists (select 1 from public.stamps o join public.member_follows mf on mf.follower = p_uid and mf.followee = o.user_id
              where o.venue_id = s.venue_id and o.night = s.night))::int
  union all select 'lb_' || code$a$);
  if position('frnights' in f) = 0 then raise exception '_achv_life edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._achv_occ(uuid)'::regprocedure);
  if position('frnights' in f) = 0 then
    -- monthly count of nights out with a friend at the same bar
    f := regexp_replace(f, '(\n\$function\$)', E'\n  union all select ''frnights'', date_trunc(''month'', s.night)::date, count(distinct s.night)::int from s\n    where exists (select 1 from public.stamps o join public.member_follows mf on mf.follower = p_uid and mf.followee = o.user_id where o.venue_id = s.venue_id and o.night = s.night)\n    group by 2\\1');
    execute f;
  end if;

  -- Becoming friends can unlock the friends achievements straight away
  f := pg_get_functiondef('public.friend_respond(text,boolean)'::regprocedure);
  f := replace(f, $a$  return 'friends';$a$, $a$  perform public._award(uid); perform public._award(t);
  return 'friends';$a$);
  if position('_award(uid)' in f) = 0 then raise exception 'friend_respond edit did not apply'; end if;
  execute f;

  -- Bars: Hall of Fame at 3 wins, a year's worth (12), Island Royalty at 30
  f := pg_get_functiondef('public._biz_achv_def()'::regprocedure);
  f := replace(f, $a$('venue','v_bom3','Repeat Winner','silver',3,'life','bom'), ('venue','v_bom10','Hall of Fame','gold',10,'life','bom'), ('venue','v_bom25','Island Royalty','legend',25,'life','bom')$a$,
    $a$('venue','v_bom3','Hall of Fame','gold',3,'life','bom'), ('venue','v_bom12','A Year of Wins','gold',12,'life','bom'), ('venue','v_bom30','Island Royalty','legend',30,'life','bom')$a$);
  if position('v_bom30' in f) = 0 then raise exception '_biz_achv_def edit did not apply'; end if;
  execute f;

  f := pg_get_functiondef('public._biz_shop()'::regprocedure);
  f := replace(f, $a$'ban:hall',1500,'v_bom10'$a$, $a$'ban:hall',1500,'v_bom3'$a$);
  if position($a$'ban:hall',1500,'v_bom3'$a$ in f) = 0 then raise exception '_biz_shop edit did not apply'; end if;
  execute f;
end $mig$;
