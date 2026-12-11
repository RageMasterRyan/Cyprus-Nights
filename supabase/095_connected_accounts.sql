-- 095: Connected accounts. Members can link Google, Facebook and X to one Cyprus Nights account
-- (Supabase manual identity linking, switched on in Auth settings). Admins see which are connected
-- in the member lookup, as a basis for later verification. Only which services are linked is shown, never their details.
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.admin_member(uuid)'::regprocedure);
  f := replace(f, $a$'paused', exists$a$, $a$'connected', coalesce((select jsonb_agg(jsonb_build_object('provider', i.provider, 'since', i.created_at) order by i.created_at) from auth.identities i where i.user_id = p_user), '[]'::jsonb),
    'paused', exists$a$);
  if position('''connected''' in f) = 0 then raise exception 'admin_member edit did not apply'; end if;
  execute f;
end $mig$;
