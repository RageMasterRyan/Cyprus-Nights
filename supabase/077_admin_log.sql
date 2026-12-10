-- 077: Admin activity log. Every admin action that changes something is recorded with who did it,
-- when, and a plain description of what it was about. Only admins can read it; nobody can edit it.
create table if not exists public.admin_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  admin_id uuid references auth.users(id) on delete set null,
  action text not null,
  label text,
  args jsonb
);
create index if not exists admin_log_at on public.admin_log (at desc);
alter table public.admin_log enable row level security;

-- A readable "what was it about" for each kind of action, worked out when it happens.
create or replace function public._admin_label(p_action text, a jsonb) returns text
language plpgsql stable security definer set search_path = '' as $$
declare xid uuid; r text;
begin
  begin xid := coalesce(a->>'p_id', a->>'p_flag')::uuid; exception when others then xid := null; end;
  case p_action
    when 'admin_approve_claim', 'admin_decline_claim' then
      select coalesce(v.name, ac.name, t.name, c.target_id) || ' · claimed by ' || coalesce(p.username, 'a member') into r
        from public.claims c left join public.venues v on c.kind = 'venue' and v.id = c.target_id left join public.acts ac on c.kind = 'act' and ac.id = c.target_id
        left join public.taxis t on c.kind = 'taxi' and t.id = c.target_id left join public.profiles p on p.id = c.user_id where c.id = xid;
    when 'admin_approve_act', 'admin_decline_act' then select name into r from public.act_submissions where act_submissions.id = xid;
    when 'admin_approve_submission', 'admin_decline_submission' then select name into r from public.venue_submissions where venue_submissions.id = xid;
    when 'admin_uphold_dispute', 'admin_decline_dispute' then
      select coalesce(v.name, ac.name, d.target_id) into r from public.claim_disputes d left join public.venues v on v.id = d.target_id left join public.acts ac on ac.id = d.target_id where d.id = xid;
    when 'admin_review_flag' then
      select coalesce(p.username, 'a member') || ' at ' || coalesce(v.name, f.venue_id) || case when (a->>'p_genuine')::boolean then ' · genuine' else ' · not genuine' end into r
        from public.visit_flags f left join public.profiles p on p.id = f.user_id left join public.venues v on v.id = f.venue_id where f.id = xid;
    when 'admin_safety_flag' then
      select coalesce(p.username, v.name, ac.name, f.target) || ' · ' || coalesce(a->>'p_action','') into r from public.safety_flags f
        left join public.profiles p on f.kind = 'member' and p.id::text = f.target left join public.venues v on f.kind = 'venue' and v.id = f.target
        left join public.acts ac on f.kind = 'act' and ac.id = f.target where f.id = xid;
    when 'admin_hold' then
      select coalesce((select username from public.profiles where id::text = a->>'p_target'), (select name from public.venues where id = a->>'p_target'),
        (select name from public.acts where id = a->>'p_target'), a->>'p_target') || ' · ' || coalesce(a->>'p_action','') into r;
    when 'resolve_report' then
      select initcap(rp.kind) || ' report' || coalesce(' about ' || coalesce(v.name, ac.name), '') || ' · ' || coalesce(a->>'p_status','') into r
        from public.reports rp left join public.venues v on v.id = rp.target_id left join public.acts ac on ac.id = rp.target_id where rp.id = xid;
    when 'admin_act_decide' then
      select q.name || ' · ' || case a->>'p_action' when 'link' then 'linked to ' || coalesce((select name from public.acts where acts.id = a->>'p_act'), a->>'p_act')
        when 'new' then 'new act profile' else 'not an act' end into r from public.act_queue q where q.id = xid;
    when 'admin_send_message' then r := case a->>'p_audience' when 'one' then 'to ' || coalesce(a->>'p_username','') when 'owners' then 'to every owner' else 'to every member' end
        || ': ' || left(coalesce(a->>'p_body',''), 80);
    when 'admin_resolve' then select coalesce(username, 'a member') || ' · ' || coalesce(a->>'p_action','') into r from public.profiles where profiles.id = (a->>'p_user')::uuid;
    else r := null;
  end case;
  return r;
end $$;
revoke all on function public._admin_label(text, jsonb) from public, anon, authenticated;

create or replace function public._admin_log(p_action text, p_args jsonb default '{}'::jsonb, p_label text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.admin_log (admin_id, action, label, args)
    values (auth.uid(), p_action, coalesce(p_label, public._admin_label(p_action, coalesce(p_args, '{}'::jsonb))), p_args);
  perform set_config('cn.admin_logged', '1', true);
end $$;
revoke all on function public._admin_log(text, jsonb, text) from public, anon, authenticated;

-- Add a log line to every admin function that changes something (right after its admin check),
-- so a failed attempt leaves no trace and a successful one always does.
do $mig$
declare p record; f text; args text; chk text := 'if not public.is_admin() then raise exception ''not_admin''; end if;';
begin
  for p in select pr.oid, pr.proname, pr.proargnames, pr.pronargs from pg_proc pr
      where pr.pronamespace = 'public'::regnamespace and pr.provolatile = 'v'
        and (pr.proname like 'admin\_%' or pr.proname = 'resolve_report') loop
    f := pg_get_functiondef(p.oid);
    if position(chk in f) = 0 or position('_admin_log(' in f) > 0 then continue; end if;
    select coalesce('jsonb_build_object(' || string_agg(format('%L, %I', n, n), ', ') || ')', '''{}''::jsonb') into args
      from unnest(coalesce(p.proargnames[1:p.pronargs], '{}'::text[])) n;
    f := replace(f, chk, chk || format(' perform public._admin_log(%L, %s);', p.proname, args));
    execute f;
  end loop;
end $mig$;

-- Admins changing a bar, act or show they don't own themselves (for example editing hours or cancelling a show).
create or replace function public._admin_edit_log() returns trigger
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); nm text; what text; cols text;
begin
  if uid is null or not public.is_admin() or current_setting('cn.admin_logged', true) = '1' then return null; end if;
  if TG_TABLE_NAME = 'venues' then
    if coalesce(NEW.claimed_by, OLD.claimed_by) = uid then return null; end if;
    nm := coalesce(NEW.name, OLD.name); what := 'bar';
  elsif TG_TABLE_NAME = 'acts' then
    if coalesce(NEW.claimed_by, OLD.claimed_by) = uid then return null; end if;
    nm := coalesce(NEW.name, OLD.name); what := 'act';
  else
    if public.owns_venue(coalesce(NEW.venue_id, OLD.venue_id)) then return null; end if;
    nm := coalesce(NEW.title, OLD.title) || ' at ' || coalesce((select name from public.venues where id = coalesce(NEW.venue_id, OLD.venue_id)), '?')
      || ', ' || trim(to_char(coalesce(NEW.event_date, OLD.event_date), 'Dy FMDD Mon'));
    what := 'show';
  end if;
  if TG_OP = 'UPDATE' then
    select string_agg(n.key, ', ') into cols from jsonb_each(to_jsonb(NEW)) n where n.value is distinct from to_jsonb(OLD)->n.key;
    if cols is null then return null; end if;
    if what = 'show' and to_jsonb(NEW)->>'cancelled_at' is not null and to_jsonb(OLD)->>'cancelled_at' is null then
      insert into public.admin_log (admin_id, action, label) values (uid, 'cancel_show', nm);
    else
      insert into public.admin_log (admin_id, action, label, args) values (uid, 'edit_' || what, nm, jsonb_build_object('changed', cols));
    end if;
  elsif TG_OP = 'INSERT' then insert into public.admin_log (admin_id, action, label) values (uid, 'add_' || what, nm);
  else insert into public.admin_log (admin_id, action, label) values (uid, 'delete_' || what, nm);
  end if;
  return null;
end $$;
drop trigger if exists admin_edit_log on public.venues;
create trigger admin_edit_log after insert or update or delete on public.venues for each row execute function public._admin_edit_log();
drop trigger if exists admin_edit_log on public.acts;
create trigger admin_edit_log after insert or update or delete on public.acts for each row execute function public._admin_edit_log();
drop trigger if exists admin_edit_log on public.events;
create trigger admin_edit_log after insert or update or delete on public.events for each row execute function public._admin_edit_log();

create or replace function public.admin_activity(p_before bigint default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'who', coalesce(p.username, p.display_name, 'An admin'),
      'action', l.action, 'label', l.label, 'args', l.args) order by l.id desc)
    from (select * from public.admin_log where p_before is null or id < p_before order by id desc limit 60) l
    left join public.profiles p on p.id = l.admin_id), '[]'::jsonb);
end $$;
revoke all on function public.admin_activity(bigint) from public, anon;
grant execute on function public.admin_activity(bigint) to authenticated;
