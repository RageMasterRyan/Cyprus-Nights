-- 114: no automatic limit on reports from signed-in members; admins can mute one person's reports instead.
-- Muted reports are still saved (status 'muted') but don't notify admins or show in the open list.
alter table public.profiles add column if not exists reports_muted boolean not null default false;
alter table public.reports drop constraint if exists reports_status_check;
alter table public.reports add constraint reports_status_check check (status = any (array['open','fixed','dismissed','muted']));
-- "checking in isn't working" and "account or points" were allowed by submit_report but refused here
alter table public.reports drop constraint if exists reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason = any (array['wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','bug','check_in','account','suggestion','other']));
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.submit_report(text,text,text,text,text,jsonb)'::regprocedure);
  f := replace(f, $a$  if uid is not null and (select count(*) from public.reports where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many'; end if;
  insert into public.reports (user_id, kind, target_id, reason, details, device, context) values (uid, p_kind, tgt, p_reason, det, left(coalesce(p_device, ''), 200), ctx) returning id into rid;
  perform public._notify_admins_report($a$, $a$  if uid is not null and exists (select 1 from public.profiles where id = uid and reports_muted) then
    insert into public.reports (user_id, kind, target_id, reason, details, device, context, status) values (uid, p_kind, tgt, p_reason, det, left(coalesce(p_device, ''), 200), ctx, 'muted') returning id into rid;
    return rid;
  end if;
  insert into public.reports (user_id, kind, target_id, reason, details, device, context) values (uid, p_kind, tgt, p_reason, det, left(coalesce(p_device, ''), 200), ctx) returning id into rid;
  perform public._notify_admins_report($a$);
  if position('reports_muted' in f) = 0 then raise exception 'submit_report edit did not apply'; end if;
  execute f;
end $mig$;

create or replace function public.admin_mute_reports(p_user uuid, p_mute boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.profiles set reports_muted = coalesce(p_mute, false) where id = p_user returning username into nm;
  if not found then raise exception 'no_such_member'; end if;
  perform public._admin_log('admin_mute_reports', jsonb_build_object('p_user', p_user, 'p_mute', p_mute),
    coalesce(nm, 'a member') || case when p_mute then ' · reports muted' else ' · reports unmuted' end);
end $$;
revoke all on function public.admin_mute_reports(uuid, boolean) from public, anon;
grant execute on function public.admin_mute_reports(uuid, boolean) to authenticated;

-- admin_member shows whether their reports are muted
do $mig$
declare f text;
begin
  f := pg_get_functiondef('public.admin_member(uuid)'::regprocedure);
  f := replace(f, $a$'on_board', p.on_leaderboard,$a$, $a$'on_board', p.on_leaderboard, 'reports_muted', p.reports_muted,$a$);
  if position('reports_muted' in f) = 0 then raise exception 'admin_member edit did not apply'; end if;
  execute f;
end $mig$;
