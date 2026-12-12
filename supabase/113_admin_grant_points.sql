-- 113: admins can give points "just for spending" (reason 'grant'): they add to the balance but never to
-- earned points, so they don't move levels, leaderboards, vote weight or level badges.
alter table public.points_ledger drop constraint if exists points_ledger_reason_check;
alter table public.points_ledger add constraint points_ledger_reason_check check (reason = any (array['visit','new_bar','review','report','achievement','spend','mission','first_review','regular','collection','challenge','adjust','starter','gift','grant']));

-- Every "earned points" sum: positive amounts count, except spending-only grants; admin adjustments count either way
do $mig$
declare r record; f text; g text;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ~ 'amount > 0 or (\w+\.)?reason = ''adjust''' loop
    f := pg_get_functiondef(r.oid);
    g := regexp_replace(f, '\((\w+\.)?amount > 0 or (\w+\.)?reason = ''adjust''\)', '(((\1amount > 0 and \1reason <> ''grant'') or \2reason = ''adjust''))', 'g');
    g := regexp_replace(g, 'filter \(where amount > 0 or reason = ''adjust''\)', 'filter (where (amount > 0 and reason <> ''grant'') or reason = ''adjust'')', 'g');
    if g <> f then execute g; end if;
  end loop;
  -- the same filter written without brackets inside filter(...)
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc like '%filter (where amount > 0 or reason = ''adjust'')%' loop
    f := pg_get_functiondef(r.oid);
    execute replace(f, 'filter (where amount > 0 or reason = ''adjust'')', 'filter (where (amount > 0 and reason <> ''grant'') or reason = ''adjust'')');
  end loop;
  -- grants are never held for a frozen account, and never count as "too many points too fast"
  f := pg_get_functiondef('public._hold_points()'::regprocedure);
  execute replace(f, 'new.reason <> ''adjust''', 'new.reason not in (''adjust'',''grant'')');
  f := pg_get_functiondef('public._safety_scan()'::regprocedure);
  execute replace(f, 'amount > 0 and reason <> ''adjust''', 'amount > 0 and reason not in (''adjust'',''grant'')');
end $mig$;

drop function if exists public.admin_adjust_points(uuid, integer, text);
create or replace function public.admin_adjust_points(p_user uuid, p_amount integer, p_reason text, p_spend_only boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare r text := trim(coalesce(p_reason, '')); nm text; so boolean := coalesce(p_spend_only, false) and p_amount > 0;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 10000 then raise exception 'bad_points'; end if;
  if length(r) < 3 or length(r) > 200 then raise exception 'bad_reason'; end if;
  select username into nm from public.profiles where id = p_user;
  if not found then raise exception 'no_such_member'; end if;
  perform public._admin_log('admin_adjust_points', jsonb_build_object('p_user', p_user, 'p_amount', p_amount, 'p_reason', r, 'p_spend_only', so),
    coalesce(nm, 'a member') || ' · ' || case when p_amount > 0 then '+' else '' end || p_amount || ' points' || case when so then ' (spending only)' else '' end || ' · ' || r);
  insert into public.points_ledger (user_id, reason, amount, ref) values (p_user, case when so then 'grant' else 'adjust' end, p_amount, 'admin:' || gen_random_uuid() || ':' || r);
  insert into public.notifications (user_id, kind, body) values (p_user, 'account_notice',
    'The Cyprus Nights team ' || case when p_amount > 0 then 'added ' || p_amount || ' points to' else 'took ' || abs(p_amount) || ' points off' end
    || ' your account' || case when so then ' to spend in the points shop (they don''t count towards your level or the leaderboards)' else '' end
    || ': ' || r || '. If you have a question, please use Report a problem at the top of the page.');
  return (select coalesce(sum(amount), 0) from public.points_all where user_id = p_user);
end $$;
revoke all on function public.admin_adjust_points(uuid, integer, text, boolean) from public, anon;
grant execute on function public.admin_adjust_points(uuid, integer, text, boolean) to authenticated;

-- Name looks (frame, name colour, level) for any names shown in the app: plans, friends, going lists
create or replace function public.member_looks(p_names text[]) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(p.username, jsonb_build_object(
    'frame', p.frame, 'style', p.name_style,
    'level', public._member_level(coalesce((select sum(l.amount) from public.points_ledger l where l.user_id = p.id and ((l.amount > 0 and l.reason <> 'grant') or l.reason = 'adjust')), 0)::int))), '{}'::jsonb)
  from public.profiles p
  where p.username = any (p_names[1:60]) and p.username is not null;
$$;
revoke all on function public.member_looks(text[]) from public;
grant execute on function public.member_looks(text[]) to anon, authenticated;
