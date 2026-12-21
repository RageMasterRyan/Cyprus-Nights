-- 214 (22 Dec 2026): "Start again from zero" (my_fresh_start / admin_fresh_start → _fresh_start) also deletes the
-- person's tracked nights (Track my night, migration 213), as the privacy page says. Only this one line is added.
do $$
declare d text := pg_get_functiondef('public._fresh_start(uuid)'::regprocedure);
begin
  if position('night_tracks' in d) = 0 then
    d := replace(d, '  delete from public.night_plans where user_id = p_uid;',
                    '  delete from public.night_plans where user_id = p_uid;' || chr(10) || '  delete from public.night_tracks where user_id = p_uid; -- 214: tracked nights (points go with them)');
    if position('night_tracks' in d) = 0 then raise exception '_fresh_start changed shape'; end if;
    execute d;
  end if;
end $$;
