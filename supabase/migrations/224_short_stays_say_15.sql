-- 224: a stay is verified after 15 minutes (189), but a review still showed "Stayed 30 min" for an automatic stay of 15 to 29.
-- The shortest a reviewed stay can say is now 15 minutes, in both places that set it.
do $$
declare f regprocedure; d text;
begin
  foreach f in array array['public.submit_visit_review(uuid,text,text,numeric,jsonb,text,text)'::regprocedure, 'public._visit_ended()'::regprocedure] loop
    d := pg_get_functiondef(f);
    if (length(d) - length(replace(d, 'greatest(30, least(720', ''))) / length('greatest(30, least(720') <> 1 then raise exception '% changed shape', f; end if;
    execute replace(d, 'greatest(30, least(720', 'greatest(15, least(720');
  end loop;
end $$;
