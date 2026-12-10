-- 085: Everyone can see a bar's Regulars perks (title, details, dates), so people know what being a Regular gets them.
-- Codes are still only given to Regulars (claim_perk checks), and the given-out/used counts are still owner-only.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.bar_perks(text)'::regprocedure);
  f := replace(f, $a$'deals', case when reg or own then coalesce($a$, $a$'deals', case when true then coalesce($a$);
  if position('case when true then' in f) = 0 then raise exception 'bar_perks edit did not apply'; end if;
  execute f;
end $mig$;
