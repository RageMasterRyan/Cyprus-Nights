-- 266: visitors at the top of Admin → Stats.
--
-- The owner asked how many different people open the site. app_opens has one row per phone or browser per day (133), so the numbers were there
-- but had to be pieced together. Now: today, the last 7 days, and of those how many were here for the first time and how many had been before.
do $$
declare d text := pg_get_functiondef('public.admin_stats(integer)'::regprocedure);
  a text := '      ''since'', (select min(day) from public.app_opens)),';
begin
  if position('ret_7' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception 'admin_stats changed shape'; end if;
  execute replace(d, a, '      ''week'', (select count(distinct device) from public.app_opens where day > today - 7),' || chr(10)
    || '      ''new_7'', (select count(*) from (select device from public.app_opens group by device having min(day) > today - 7) x),' || chr(10)
    || '      ''ret_7'', (select count(*) from (select device from public.app_opens group by device having min(day) <= today - 7 and max(day) > today - 7) x),' || chr(10)
    || '      ''all_time'', (select count(distinct device) from public.app_opens),' || chr(10) || a);
end $$;
