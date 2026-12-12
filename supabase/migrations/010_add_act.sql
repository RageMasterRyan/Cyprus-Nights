-- 010: anyone signed in can apply to add an act that isn't listed yet.
-- Applications wait in act_submissions until an admin approves (creates the act) or declines them.
-- If the applicant says it's their own act, they are asked to claim it once it's approved (normal verification).
-- The picture is uploaded before approval into pics/actsub/<their user id>/.

create table if not exists public.act_submissions (
  id uuid primary key default gen_random_uuid(),
  submitted_by uuid not null references auth.users(id) on delete cascade,
  name text not null check (length(btrim(name)) between 1 and 60),
  descr text check (length(descr) <= 80),
  bio text check (length(bio) <= 500),
  slot text check (length(slot) <= 80),
  home_venue text references public.venues(id) on delete set null,
  pic_url text,
  is_own boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  act_id text references public.acts(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.act_submissions enable row level security;
-- People can see their own applications; everything else goes through the functions below.
drop policy if exists "act submissions own read" on public.act_submissions;
create policy "act submissions own read" on public.act_submissions for select to authenticated
  using (submitted_by = (select auth.uid()));
revoke all on public.act_submissions from anon;
revoke insert, update, delete on public.act_submissions from authenticated;
grant select on public.act_submissions to authenticated;
create index if not exists act_submissions_pending on public.act_submissions (created_at) where status = 'pending';
create index if not exists act_submissions_by on public.act_submissions (submitted_by);

create or replace function public.submit_act(p_name text, p_descr text, p_bio text, p_slot text, p_home_venue text, p_pic_url text, p_is_own boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); sid uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_descr,'')) > 80 or length(coalesce(p_bio,'')) > 500 or length(coalesce(p_slot,'')) > 80 then raise exception 'too_long'; end if;
  if p_home_venue is not null and p_home_venue <> '' and not exists (select 1 from public.venues where id = p_home_venue) then raise exception 'unknown_venue'; end if;
  if not public._pic_ok(p_pic_url, 'actsub/' || uid) then raise exception 'bad_picture'; end if;
  if (select count(*) from public.act_submissions where submitted_by = uid and status = 'pending') >= 5 then raise exception 'too_many'; end if;
  if exists (select 1 from public.act_submissions where submitted_by = uid and status = 'pending' and lower(btrim(name)) = lower(btrim(p_name))) then raise exception 'already_sent'; end if;
  insert into public.act_submissions (submitted_by, name, descr, bio, slot, home_venue, pic_url, is_own)
  values (uid, btrim(p_name), nullif(btrim(p_descr), ''), nullif(btrim(p_bio), ''), nullif(btrim(p_slot), ''), nullif(p_home_venue, ''), nullif(p_pic_url, ''), coalesce(p_is_own, false))
  returning id into sid;
  return sid;
end $$;

create or replace function public.admin_pending_acts()
returns table (id uuid, name text, descr text, bio text, slot text, home_venue text, home_venue_name text, pic_url text, is_own boolean,
               submitted_by_name text, submitted_by_email text, created_at timestamptz, similar_act text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select s.id, s.name, s.descr, s.bio, s.slot, s.home_venue, v.name, s.pic_url, s.is_own,
           coalesce(p.display_name, 'Visitor'), u.email::text, s.created_at,
           (select a.name from public.acts a where lower(a.name) = lower(s.name) limit 1)
    from public.act_submissions s
    left join public.venues v on v.id = s.home_venue
    left join public.profiles p on p.id = s.submitted_by
    left join auth.users u on u.id = s.submitted_by
    where s.status = 'pending' order by s.created_at;
end $$;

-- Approve: creates the act (id "act-<name>") with the uploaded picture, and tells the applicant.
-- Saying "it's my act" does not verify anyone: the applicant is asked to claim the profile
-- and goes through the normal verification (Admin > Verifications > Acts).
create or replace function public.admin_approve_act(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.act_submissions; base text; aid text; n int := 1;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into r from public.act_submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  base := 'act-' || coalesce(nullif(btrim(regexp_replace(lower(r.name), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'new');
  base := left(base, 40); aid := base;
  while exists (select 1 from public.acts where id = aid) loop n := n + 1; aid := base || '-' || n; end loop;
  insert into public.acts (id, name, descr, bio, slot, home_venue, pic_url)
  values (aid, r.name, r.descr, r.bio, r.slot, r.home_venue, r.pic_url);
  update public.act_submissions set status = 'approved', act_id = aid where id = p_id;
  if r.is_own then
    perform public._notify(r.submitted_by, r.name || ' has been approved and is now listed under Acts. If it’s your act, claim the profile to get verified and manage it.', 'act_added_own', null, aid);
  else
    perform public._notify(r.submitted_by, r.name || ' has been approved and is now listed under Acts.', 'act_added', null, aid);
  end if;
  return aid;
end $$;

create or replace function public.admin_decline_act(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.act_submissions;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into r from public.act_submissions where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  update public.act_submissions set status = 'rejected' where id = p_id;
  perform public._notify(r.submitted_by, 'Your application to add ' || r.name || ' wasn’t approved.', 'act_declined', null, null);
end $$;

revoke all on function public.submit_act(text,text,text,text,text,text,boolean) from public, anon;
revoke all on function public.admin_pending_acts() from public, anon;
revoke all on function public.admin_approve_act(uuid) from public, anon;
revoke all on function public.admin_decline_act(uuid) from public, anon;
grant execute on function public.submit_act(text,text,text,text,text,text,boolean) to authenticated;
grant execute on function public.admin_pending_acts() to authenticated;
grant execute on function public.admin_approve_act(uuid) to authenticated;
grant execute on function public.admin_decline_act(uuid) to authenticated;

-- Pictures: anyone signed in may upload into their own actsub/<user id>/ folder.
create or replace function public.may_upload_pic(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case (storage.foldername(p_name))[1]
    when 'venue' then public.owns_venue((storage.foldername(p_name))[2])
    when 'act' then public.owns_act((storage.foldername(p_name))[2])
    when 'show' then (storage.foldername(p_name))[2] ~ '^[0-9a-f-]{36}$' and public._may_manage_show(((storage.foldername(p_name))[2])::uuid)
    when 'actsub' then (select auth.uid()) is not null and (storage.foldername(p_name))[2] = (select auth.uid())::text
    else false end
$$;

-- An approved act keeps its application picture until the owner changes it.
create or replace function public.save_act_profile(p_id text, p_name text, p_descr text, p_bio text, p_pic_url text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.owns_act(p_id) then raise exception 'not_owner'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_descr,'')) > 80 or length(coalesce(p_bio,'')) > 500 then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'act/' || p_id)
     and p_pic_url is distinct from (select pic_url from public.acts where id = p_id) then raise exception 'bad_picture'; end if;
  update public.acts set name = btrim(p_name), descr = coalesce(nullif(btrim(p_descr), ''), descr),
    bio = nullif(btrim(p_bio), ''), pic_url = nullif(p_pic_url, '')
  where id = p_id;
end $$;
