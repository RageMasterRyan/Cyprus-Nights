-- 151: A "Verified" award for bars and acts, given as soon as the owner's claim is verified (17 Dec 2026).
-- Applied as migration 'biz_verified_badge'. Saved afterwards from the database's migration history; the text below is exactly what ran.
do $do$ declare d text := pg_get_functiondef('public._biz_achv_def'::regproc); n text;
begin
  n := regexp_replace(d, '\)\s*\$function\$\s*$', '), (''venue'',''v_verified'',''Verified'',''bronze'',1,''life'',''verified''), (''act'',''a_verified'',''Verified'',''bronze'',1,''life'',''verified'')
$function$');
  if n = d then raise exception 'def not patched'; end if;
  execute n;
  d := pg_get_functiondef('public._biz_life'::regproc);
  n := regexp_replace(d, '\$function\$\s*$', '  union all select ''verified'', count(*)::int from public.claims where kind = p_kind and target_id = p_target and status = ''verified''
$function$');
  if n = d then raise exception 'life not patched'; end if;
  execute n;
end $do$;

create or replace function public._claim_verified_award() returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'verified' and new.kind in ('venue','act') and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    perform public._biz_award(new.kind, new.target_id, public._biz_level(public._biz_total(new.kind, new.target_id), new.kind));
  end if;
  return null;
end $$;
revoke execute on function public._claim_verified_award() from public, anon, authenticated;
drop trigger if exists claim_verified_award on public.claims;
create trigger claim_verified_award after insert or update of status on public.claims for each row execute function public._claim_verified_award();
