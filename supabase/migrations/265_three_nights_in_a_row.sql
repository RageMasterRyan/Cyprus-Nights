-- 265: three nights in a row aren't "the same show, two dates".
--
-- "A Night in Paradise" plays in Larnaca on 15, 16 and 17 January 2027. LetsGo Cyprus gives the first night only and eventshub.cy the other two,
-- so the check from 263 asked the owner whether it's on the 15th or the 16th. It took four nights or more to count as a run. When one of the two
-- sites also has the night after (or the night before), the other one simply names the first (or the last) night, and there's nothing to ask.
-- The question that is waiting goes away by itself at the next check.
do $$
declare d text := pg_get_functiondef('public._next_day_pairs(date)'::regprocedure);
  a text := '    -- a run of shows: more than three nights,';
  b text := '    -- three nights in a row, two of them on one site: a run, of which the other site names only the first or the last night' || chr(10)
    || '    if exists (select 1 from public._show_sites(r.v_id, r.db, r.tb, r.nm, true) x join public._show_sites(r.v_id, r.db + 1, r.tb, r.nm, true) y on y.src = x.src)' || chr(10)
    || '      or exists (select 1 from public._show_sites(r.v_id, r.da - 1, r.ta, r.nm, true) x join public._show_sites(r.v_id, r.da, r.ta, r.nm, true) y on y.src = x.src) then continue; end if;' || chr(10);
begin
  if position('three nights in a row' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception '_next_day_pairs changed shape'; end if;
  execute replace(d, a, b || a);
end $$;
