-- 027: "Report a problem" in every page footer. A report about the app itself (kind 'site') names the page it was sent from.
-- Signed-out visitors can send these too (a broken sign-in should still be reportable), with a site-wide hourly cap.
-- Every new report notifies the admins (in the app and by push); unread report notifications are combined into one.
alter table public.reports drop constraint if exists reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('venue','act','taxi','show','food','site'));
alter table public.reports drop constraint if exists reports_reason_check;
alter table public.reports add constraint reports_reason_check check (reason in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','bug','suggestion','other'));
alter table public.reports add column if not exists device text not null default '';

create or replace function public._notify_admins_report(p_text text) returns void
language plpgsql security definer set search_path = '' as $$
declare a record; nid uuid; n int;
begin
  for a in select user_id from public.admins loop
    select id into nid from public.notifications where user_id = a.user_id and kind = 'new_report' and not read order by created_at desc limit 1;
    if nid is not null then
      select count(*) into n from public.reports where status = 'open';
      update public.notifications set body = n || ' open problem reports to check. The newest: ' || p_text where id = nid;
    else
      insert into public.notifications (user_id, kind, body) values (a.user_id, 'new_report', 'New problem report: ' || p_text);
    end if;
  end loop;
end $$;
revoke all on function public._notify_admins_report(text) from public, anon, authenticated;

drop function if exists public.submit_report(text,text,text,text);
create or replace function public.submit_report(p_kind text, p_target text, p_reason text, p_details text, p_device text default '') returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); rid uuid; det text := left(btrim(coalesce(p_details, '')), 1000); tgt text := left(btrim(coalesce(p_target, '')), 150);
  labels jsonb := '{"wrong_hours":"wrong opening hours","closed":"closed down","wrong_info":"wrong information","wrong_location":"wrong place on the map","show_cancelled":"show not happening","offensive":"something offensive","bug":"something isn’t working","suggestion":"a suggestion","other":"something else"}';
begin
  if p_kind = 'site' then
    if p_reason not in ('bug','wrong_info','offensive','suggestion','other') then raise exception 'bad_reason'; end if;
    if det = '' then raise exception 'need_details'; end if;
    if tgt = '' then tgt := 'Unknown page'; end if;
    if uid is null and (select count(*) from public.reports where user_id is null and created_at > now() - interval '1 hour') >= 20 then raise exception 'too_many'; end if;
  else
    if uid is null then raise exception 'sign_in_required'; end if;
    if p_reason not in ('wrong_hours','closed','wrong_info','wrong_location','show_cancelled','offensive','other') then raise exception 'bad_reason'; end if;
    if not (case p_kind when 'venue' then exists (select 1 from public.venues where id = tgt)
                        when 'act' then exists (select 1 from public.acts where id = tgt)
                        when 'taxi' then exists (select 1 from public.taxis where id = tgt)
                        when 'food' then exists (select 1 from public.food where id = tgt)
                        when 'show' then exists (select 1 from public.events where id::text = tgt)
                        else false end) then raise exception 'unknown_profile'; end if;
    if p_reason = 'other' and det = '' then raise exception 'need_details'; end if;
    select id into rid from public.reports where user_id = uid and kind = p_kind and target_id = tgt and reason = p_reason and status = 'open';
    if rid is not null then update public.reports set details = coalesce(nullif(det, ''), details) where id = rid; return rid; end if;
  end if;
  if uid is not null and (select count(*) from public.reports where user_id = uid and created_at > now() - interval '1 day') >= 10 then raise exception 'too_many'; end if;
  insert into public.reports (user_id, kind, target_id, reason, details, device) values (uid, p_kind, tgt, p_reason, det, left(coalesce(p_device, ''), 200)) returning id into rid;
  perform public._notify_admins_report((labels ->> p_reason) || case when p_kind = 'site' then ' (' || tgt || ')' else '' end);
  return rid;
end $$;
revoke all on function public.submit_report(text,text,text,text,text) from public;
grant execute on function public.submit_report(text,text,text,text,text) to anon, authenticated;

drop function if exists public.admin_reports();
create or replace function public.admin_reports() returns table (id uuid, kind text, target_id text, reason text, details text, created_at timestamptz, reporter text, same_target bigint, device text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query select r.id, r.kind, r.target_id, r.reason, r.details, r.created_at,
    case when r.user_id is null then 'a signed-out visitor' else coalesce(p.display_name, 'Someone') end,
    (select count(*) from public.reports x where x.kind = r.kind and x.target_id = r.target_id and x.status = 'open'), r.device
  from public.reports r left join public.profiles p on p.id = r.user_id
  where r.status = 'open' order by r.created_at;
end $$;
revoke all on function public.admin_reports() from public, anon;
grant execute on function public.admin_reports() to authenticated;

-- Push title for the new notification
create or replace function public._push_title(p_kind text) returns text
language sql immutable set search_path = '' as $$
  select case p_kind
    when 'new_show' then 'New show'
    when 'show_reminder' then 'Starting soon'
    when 'going_cancelled' then 'Show cancelled'
    when 'new_deal' then 'New deal'
    when 'plan_joined' then 'Someone joined your plan'
    when 'plan_updated' then 'Plan changed'
    when 'plan_deleted' then 'Plan cancelled'
    when 'new_follower' then 'New follower'
    when 'taxi_recommended' then 'Your taxi firm was recommended'
    when 'booking_request' then 'New booking request'
    when 'booking_reply' then 'Booking update'
    when 'show_cancelled' then 'Show cancelled'
    when 'claim_verified' then 'Claim verified'
    when 'claim_declined' then 'Claim not approved'
    when 'claim_removed' then 'Claim removed'
    when 'venue_added' then 'Now on the map'
    when 'act_added' then 'New act'
    when 'act_added_own' then 'Your act is on Cyprus Nights'
    when 'act_declined' then 'Act not added'
    when 'dispute_upheld' then 'Dispute update'
    when 'dispute_declined' then 'Dispute update'
    when 'new_report' then 'New problem report'
    else 'Cyprus Nights' end
$$;

-- Push link for report notifications opens the admin Reports tab
create or replace function public._queue_push() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.push_queue (user_id, title, body, url, tag)
  select n.user_id, public._push_title(n.kind), left(n.body, 300),
         case when n.kind in ('new_show','show_reminder') and n.event_id is not null then './?show=' || n.event_id
              when n.kind in ('going_cancelled','new_deal') and n.venue_id is not null then './?bar=' || n.venue_id
              when n.kind in ('plan_joined','plan_updated') and n.plan_id is not null then './?myplan=' || n.plan_id
              when n.kind = 'new_report' then './?admin=reports'
              else './' end,
         'n-' || n.id
  from new_rows n
  where exists (select 1 from public.push_subs p where p.user_id = n.user_id);
  if found then perform public._kick_push(); end if;
  return null;
end $$;
