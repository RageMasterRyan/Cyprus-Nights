-- 216 (22 Dec 2026): one word for a confirmed stay everywhere: "verified visit" (the app and pages changed at the same time).
-- "Check-in" = you tapped Check in; "verified visit" = we confirmed you stayed 15 minutes.
do $$
declare f text; d text;
begin
  foreach f in array array['public.owner_detail(text,text,text,integer)','public._safety_scan()'] loop
    d := pg_get_functiondef(f::regprocedure);
    d := replace(replace(d, 'verified stay', 'verified visit'), 'Verified stay', 'Verified visit');
    execute d;
  end loop;
end $$;
