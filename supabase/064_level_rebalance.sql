-- 064 (applied as migration "level_rebalance"): levels rebalanced.
-- Level 1 to 2 costs one first night; each level after costs 20% more; no cap. Level L starts at round(base*5*(1.2^(L-1)-1)).
-- base: visitors 65 (computed in the app), bars 45, acts 55. Names 1-10, then "Legendary · Nth degree".
create or replace function public._biz_level(p int, p_kind text) returns int
language plpgsql immutable set search_path = '' as $$
declare l int := 1; base numeric := case p_kind when 'act' then 55 when 'venue' then 45 else 50 end;
begin
  while round(5 * base * (power(1.2::numeric, l) - 1)) <= greatest(p, 0) loop l := l + 1; end loop;
  return l;
end $$;
create or replace function public._biz_level(p int) returns int
language sql immutable set search_path = '' as $$ select public._biz_level(p, 'venue') $$;
create or replace function public._biz_level_name(l int) returns text
language sql immutable set search_path = '' as $$
  select case when l <= 10 then (array['New Find','Discovered','Familiar','Favoured','Stellar','Heroic','Celebrated','Famous','Iconic','Legendary'])[l]
    else 'Legendary · ' || (l - 10) || case when (l - 10) % 100 between 11 and 13 then 'th' when (l - 10) % 10 = 1 then 'st' when (l - 10) % 10 = 2 then 'nd' when (l - 10) % 10 = 3 then 'rd' else 'th' end
         || ' degree' end $$;
-- Every caller now passes the kind: _biz_on_bom, _biz_give, _biz_award, _regular_stamp, _biz_daily_awards,
-- _crown_leaderboards and biz_profile were rewritten in place to call _biz_level(total, kind).
