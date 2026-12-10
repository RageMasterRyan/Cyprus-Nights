-- 079: "Report a problem" from the header sends richer details for the admins: the page, recent screens,
-- recent errors, device and permission states (no location). Two new reasons for site reports.
alter table public.reports add column if not exists context jsonb;

drop function if exists public.submit_report(text,text,text,text,text);
create or replace function public.submit_report(p_kind text, p_target text, p_reason text, p_details text, p_device text default '', p_context jsonb default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); rid uuid; det text := left(btrim(coalesce(p_details, '')), 1000); tgt text := left(btrim(coalesce(p_target, '')), 150);
  ctx jsonb := case when p_context is not null and jsonb_typeof(p_context) = 'object' and octet_length(p_context::text) <= 12000 then p_context else null end;
  labels jsonb := '{"wrong_hours":"wrong opening hours","closed":"closed down","wrong_info":"wrong information","wrong_location":"wrong place on the map","show_cancelled":"show not happening","offensive":"something offensive","bug":"something isn’t working","check_in":"checking in isn’t working","account":"a problem with their account or points","suggestion":"a suggestion","other":"something else"}';
begin
  if p_kind = 'site' then
    if p_reason not in ('bug','check_in','account','wrong_info','offensive','suggestion','other') then raise exception 'bad_reason'; end if;
    if det = '' then raise exception 'need_details'; end if;
    if tgt = '' then tgt := 'Unknown page'; end if;
    if uid is null and (select count(*) from public.reports where user_id is null and created_at > now() - interval '1 hour') >= 20 then raise exception 'too_many'; end if;
  else
    if uid is null then raise exception 'sign_in_required'; end if;
    if p_reason not in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','other') then raise exception 'bad_reason'; end if;
    if not (case p_kind when 'venue' then exists (select 1 from public.venues where id = tgt)
                        when 'act' then exists (select 1 from public.acts where id = tgt)
                        when 'taxi' then exists (select 1 from public.taxis where id = tgt)
                        when 'show' then exists (select 1 from public.events where id::text = tgt)
                        else false end) then raise exception 'unknown_profile'; end if;
    if p_reason = 'other' and det = '' then raise exception 'need_details'; end if;
    select id into rid from public.reports where user_id = uid and kind = p_kind and target_id = tgt and reason = p_reason and status = 'open';
    if rid is not null then update public.reports set details = coalesce(nullif(det, ''), details), context = coalesce(ctx, context) where id = rid; return rid; end if;
  end if;
  if uid is not null and (select count(*) from public.reports where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many'; end if;
  insert into public.reports (user_id, kind, target_id, reason, details, device, context) values (uid, p_kind, tgt, p_reason, det, left(coalesce(p_device, ''), 200), ctx) returning id into rid;
  perform public._notify_admins_report((labels ->> p_reason) || case when p_kind = 'site' then ' (' || tgt || ')' else '' end);
  return rid;
end $$;
revoke all on function public.submit_report(text,text,text,text,text,jsonb) from public;
grant execute on function public.submit_report(text,text,text,text,text,jsonb) to anon, authenticated;

drop function if exists public.admin_reports();
create or replace function public.admin_reports()
returns table(id uuid, kind text, target_id text, reason text, details text, created_at timestamptz, reporter text, same_target bigint, device text, context jsonb, reporter_id uuid, reporter_username text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query select r.id, r.kind, r.target_id, r.reason, r.details, r.created_at,
    case when r.user_id is null then 'a signed-out visitor' else coalesce(p.display_name, 'Someone') end,
    (select count(*) from public.reports x where x.kind = r.kind and x.target_id = r.target_id and x.status = 'open'), r.device, r.context, r.user_id, p.username
  from public.reports r left join public.profiles p on p.id = r.user_id
  where r.status = 'open' order by r.created_at;
end $$;
revoke all on function public.admin_reports() from public, anon;
grant execute on function public.admin_reports() to authenticated;
