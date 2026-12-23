-- 262: closed days that Muse reports.
-- 1. Closed days set by hand in the app (by the team, or by the owner on their page) are never changed by a file on its own:
--    the same days are skipped, other days wait for an admin.
-- 2. "Reopening 1 March" means the last closed day is 28 February. Four places were shown as closed on the day they open again.
-- The third part of this fix is in tools/muse_auto.py (closed_days): a place isn't closed on a night with a show, so a winter
-- closure starts after the holiday parties (Castle Club, December 2026) and ends before a later show.
do $$
declare d text := pg_get_functiondef('public._muse_apply_item(jsonb,boolean)'::regprocedure);
  a text := $a$  elsif k = 'venue_close' then
    update public.closures set to_date = greatest(to_date, (it->>'to')::date), note = it->>'note'
      where kind = 'venue' and target = v.id and to_date >= (it->>'from')::date;
$a$;
  b text := $b$  elsif k = 'venue_close' then
    if not p_force and exists (select 1 from public.closures c where c.kind = 'venue' and c.target = v.id and c.created_by is not null
        and c.from_date <= (it->>'to')::date and c.to_date >= (it->>'from')::date) then
      return case when exists (select 1 from public.closures c where c.kind = 'venue' and c.target = v.id and c.created_by is not null
          and c.from_date <= (it->>'from')::date and c.to_date >= (it->>'to')::date)
        then 'skip: already marked as closed in the app' else 'hold: its closed days were set by hand in the app, and this would change them' end;
    end if;
    update public.closures set to_date = greatest(to_date, (it->>'to')::date), note = it->>'note'
      where kind = 'venue' and target = v.id and to_date >= (it->>'from')::date and (p_force or created_by is null);
$b$;
begin
  if position('its closed days were set by hand' in d) > 0 then return; end if;
  if position(a in d) = 0 then raise exception '_muse_apply_item changed shape'; end if;
  execute replace(d, a, b);
end $$;

update public.closures c set to_date = c.to_date - 1
where c.kind = 'venue' and c.created_by is null and c.to_date > c.from_date
  and c.to_date = to_date(substring(c.note from 'reopening (\d{1,2} [A-Z][a-z]+ 20\d\d)'), 'DD FMMonth YYYY');
