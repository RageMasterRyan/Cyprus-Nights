-- 015: Taxi firms (Transport tab). Each one has its own website and phone number,
-- and its position matches a taxi place on OpenStreetMap. Taxi profiles can be claimed,
-- verified, disputed and edited the same way as bar profiles.

create table if not exists public.taxis (
  id text primary key,
  name text not null,
  area text,
  district text,
  lat double precision not null,
  lng double precision not null,
  phone text,
  website text,
  bio text,
  hours jsonb,
  hours_lines text[],
  hours_note text,
  level text,
  links jsonb,
  pic_url text,
  banner_url text,
  osm_ref text,
  source text,
  claimed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.taxis enable row level security;
drop policy if exists "taxis public read" on public.taxis;
create policy "taxis public read" on public.taxis for select to anon, authenticated using (true);
-- No write policies: changes only go through the functions below.
revoke insert, update, delete on public.taxis from anon, authenticated;

create or replace function public.owns_taxi(t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.taxis where id = t and claimed_by = (select auth.uid())) $$;
create or replace function public.can_manage_taxi(t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.owns_taxi(t) or (public.is_admin() and exists (select 1 from public.taxis where id = t)) $$;
revoke all on function public.owns_taxi(text) from public, anon;
revoke all on function public.can_manage_taxi(text) from public, anon;
grant execute on function public.owns_taxi(text) to authenticated;
grant execute on function public.can_manage_taxi(text) to authenticated;

-- Claims and disputes may now be for a taxi
alter table public.claims drop constraint if exists claims_kind_check;
alter table public.claims add constraint claims_kind_check check (kind in ('venue','act','taxi'));
alter table public.claim_disputes drop constraint if exists claim_disputes_kind_check;
alter table public.claim_disputes add constraint claim_disputes_kind_check check (kind in ('venue','act','taxi'));

-- Name and owner of any claimable profile
create or replace function public._profile_owner(p_kind text, p_target text, out nm text, out owner uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if p_kind = 'venue' then select v.name, v.claimed_by into nm, owner from public.venues v where v.id = p_target;
  elsif p_kind = 'act' then select a.name, a.claimed_by into nm, owner from public.acts a where a.id = p_target;
  elsif p_kind = 'taxi' then select t.name, t.claimed_by into nm, owner from public.taxis t where t.id = p_target;
  end if;
end $$;
revoke all on function public._profile_owner(text,text) from public, anon, authenticated;

create or replace function public.claim_profile(p_kind text, p_target text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act','taxi') then raise exception 'bad_kind'; end if;
  if (select nm from public._profile_owner(p_kind, p_target)) is null then raise exception 'unknown_profile'; end if;
  if exists (select 1 from public.claims where kind = p_kind and target_id = p_target and status = 'verified' and user_id <> uid) then raise exception 'claimed_by_other'; end if;
  if public.count_my_reviews_for(p_kind, p_target) > 0 then raise exception 'delete_reviews_first'; end if;
  insert into public.claims (user_id, kind, target_id) values (uid, p_kind, p_target)
  on conflict (user_id, kind, target_id) do update set status = 'pending', created_at = now() where public.claims.status = 'rejected';
  return 'pending';
end $$;

create or replace function public.admin_approve_claim(p_id uuid) returns void
language plpgsql security definer set search_path = 'public' as $$
declare c public.claims; nm text; owner uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.claims where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  if c.kind = 'venue' then select name, claimed_by into nm, owner from public.venues where id = c.target_id for update;
  elsif c.kind = 'act' then select name, claimed_by into nm, owner from public.acts where id = c.target_id for update;
  else select name, claimed_by into nm, owner from public.taxis where id = c.target_id for update; end if;
  if nm is null then raise exception 'unknown_profile'; end if;
  if owner is not null and owner <> c.user_id then raise exception 'claimed_by_other'; end if;
  update public.claims set status = 'verified' where id = p_id;
  if c.kind = 'venue' then update public.venues set claimed_by = c.user_id where id = c.target_id;
  elsif c.kind = 'act' then update public.acts set claimed_by = c.user_id where id = c.target_id;
  else update public.taxis set claimed_by = c.user_id where id = c.target_id; end if;
  insert into public.notifications (user_id, body, kind, venue_id)
  values (c.user_id, 'You’re now verified as ' || case when c.kind in ('venue','taxi') then 'the owner of ' else '' end || nm || '.', 'claim_verified',
          case when c.kind = 'venue' then c.target_id end);
  insert into public.notifications (user_id, body, kind)
  select o.user_id, 'Your claim for ' || nm || ' wasn’t approved, because someone else has been verified for it.', 'claim_declined'
  from public.claims o where o.kind = c.kind and o.target_id = c.target_id and o.status = 'pending' and o.id <> p_id;
  update public.claims set status = 'rejected' where kind = c.kind and target_id = c.target_id and status = 'pending' and id <> p_id;
end $$;

create or replace function public.admin_decline_claim(p_id uuid) returns void
language plpgsql security definer set search_path = 'public' as $$
declare c public.claims; nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.claims where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  nm := coalesce((select x.nm from public._profile_owner(c.kind, c.target_id) x), 'this profile');
  update public.claims set status = 'rejected' where id = p_id;
  insert into public.notifications (user_id, body, kind)
  values (c.user_id, 'Your claim for ' || nm || ' wasn’t approved. If you think that’s a mistake, you can claim it again from its page.', 'claim_declined');
end $$;

drop function if exists public.admin_pending_claims();
create function public.admin_pending_claims()
returns table(id uuid, kind text, target_id text, target_name text, target_area text, target_website text, target_phone text, claimant_name text, claimant_email text, created_at timestamptz, already_owned boolean)
language plpgsql stable security definer set search_path = 'public' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select c.id, c.kind, c.target_id,
           coalesce(v.name, a.name, t.name, c.target_id),
           case when c.kind = 'venue' then coalesce(v.area, v.district) when c.kind = 'taxi' then coalesce(t.area, t.district) else a.descr end,
           coalesce(v.website, t.website), coalesce(v.phone, t.phone),
           coalesce(p.display_name, 'Visitor'), u.email::text, c.created_at,
           coalesce(v.claimed_by, a.claimed_by, t.claimed_by) is not null
    from public.claims c
    left join public.venues v on c.kind = 'venue' and v.id = c.target_id
    left join public.acts a on c.kind = 'act' and a.id = c.target_id
    left join public.taxis t on c.kind = 'taxi' and t.id = c.target_id
    left join public.profiles p on p.id = c.user_id
    left join auth.users u on u.id = c.user_id
    where c.status = 'pending'
    order by c.created_at;
end $$;
revoke all on function public.admin_pending_claims() from public, anon;
grant execute on function public.admin_pending_claims() to authenticated;

create or replace function public.dispute_claim(p_kind text, p_target text, p_reason text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); owner uuid; did uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act','taxi') then raise exception 'bad_kind'; end if;
  if coalesce(btrim(p_reason), '') = '' or length(p_reason) > 1000 then raise exception 'bad_reason'; end if;
  select x.owner into owner from public._profile_owner(p_kind, p_target) x;
  if owner is null then raise exception 'not_claimed'; end if;
  if owner = uid then raise exception 'own_profile'; end if;
  if exists (select 1 from public.claim_disputes where disputed_by = uid and kind = p_kind and target_id = p_target and status = 'pending') then raise exception 'already_sent'; end if;
  if (select count(*) from public.claim_disputes where disputed_by = uid and created_at > now() - interval '1 day') >= 5 then raise exception 'too_many'; end if;
  insert into public.claim_disputes (kind, target_id, disputed_by, claimed_by, reason)
  values (p_kind, p_target, uid, owner, btrim(p_reason)) returning id into did;
  return did;
end $$;

drop function if exists public.admin_pending_disputes();
create function public.admin_pending_disputes()
returns table(id uuid, kind text, target_id text, target_name text, reason text, created_at timestamptz, disputer_name text, disputer_email text, owner_name text, owner_email text, owner_changed boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select d.id, d.kind, d.target_id, coalesce(v.name, a.name, t.name, d.target_id), d.reason, d.created_at,
           coalesce(pd.display_name, 'Visitor'), ud.email::text,
           coalesce(po.display_name, 'Visitor'), uo.email::text,
           coalesce(v.claimed_by, a.claimed_by, t.claimed_by) is distinct from d.claimed_by
    from public.claim_disputes d
    left join public.venues v on d.kind = 'venue' and v.id = d.target_id
    left join public.acts a on d.kind = 'act' and a.id = d.target_id
    left join public.taxis t on d.kind = 'taxi' and t.id = d.target_id
    left join public.profiles pd on pd.id = d.disputed_by
    left join auth.users ud on ud.id = d.disputed_by
    left join public.profiles po on po.id = coalesce(v.claimed_by, a.claimed_by, t.claimed_by)
    left join auth.users uo on uo.id = coalesce(v.claimed_by, a.claimed_by, t.claimed_by)
    where d.status = 'pending' order by d.created_at;
end $$;
revoke all on function public.admin_pending_disputes() from public, anon;
grant execute on function public.admin_pending_disputes() to authenticated;

create or replace function public.admin_uphold_dispute(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.claim_disputes; owner uuid; nm text; vid text; aid text; r record;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into d from public.claim_disputes where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  if d.kind = 'venue' then
    select claimed_by, name into owner, nm from public.venues where id = d.target_id for update;
    update public.venues set claimed_by = null where id = d.target_id; vid := d.target_id;
  elsif d.kind = 'act' then
    select claimed_by, name into owner, nm from public.acts where id = d.target_id for update;
    update public.acts set claimed_by = null where id = d.target_id; aid := d.target_id;
  else
    select claimed_by, name into owner, nm from public.taxis where id = d.target_id for update;
    update public.taxis set claimed_by = null where id = d.target_id;
  end if;
  update public.claims set status = 'rejected' where kind = d.kind and target_id = d.target_id and status = 'verified';
  update public.claim_disputes set status = 'upheld' where id = p_id;
  perform public._notify(owner, 'Your verification for ' || coalesce(nm, 'a profile') || ' was removed after its claim was disputed. To manage it again, claim the profile and go through verification again.', 'claim_removed', vid, aid);
  perform public._notify(d.disputed_by, 'Your dispute about ' || coalesce(nm, 'a profile') || ' was upheld. The claim has been removed, so the profile can be claimed again.', 'dispute_upheld', vid, aid);
  for r in select * from public.claim_disputes where kind = d.kind and target_id = d.target_id and status = 'pending' loop
    update public.claim_disputes set status = 'closed' where id = r.id;
    perform public._notify(r.disputed_by, 'Your dispute about ' || coalesce(nm, 'a profile') || ' was dealt with: the claim has been removed, so the profile can be claimed again.', 'dispute_upheld', vid, aid);
  end loop;
end $$;

create or replace function public.admin_decline_dispute(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare d public.claim_disputes; nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into d from public.claim_disputes where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  update public.claim_disputes set status = 'declined' where id = p_id;
  select x.nm into nm from public._profile_owner(d.kind, d.target_id) x;
  perform public._notify(d.disputed_by, 'Your dispute about ' || coalesce(nm, 'a profile') || ' was reviewed and the claim stays as it is.', 'dispute_declined',
    case when d.kind = 'venue' then d.target_id end, case when d.kind = 'act' then d.target_id end);
end $$;

-- Verified taxi owners (and admins) edit their profile here
create or replace function public.save_taxi_profile(p_id text, p_name text, p_area text, p_phone text, p_bio text,
  p_publish_hours boolean, p_hours jsonb, p_hours_lines text[], p_pic_url text, p_banner_url text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare i int; x jsonb;
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public.can_manage_taxi(p_id) then raise exception 'not_owner'; end if;
  if coalesce(btrim(p_name), '') = '' or length(p_name) > 60 then raise exception 'bad_name'; end if;
  if length(coalesce(p_area,'')) > 80 or length(coalesce(p_phone,'')) > 30 or length(coalesce(p_bio,'')) > 500 then raise exception 'too_long'; end if;
  if not public._pic_ok(p_pic_url, 'taxi/' || p_id)
     and p_pic_url is distinct from (select pic_url from public.taxis where id = p_id) then raise exception 'bad_picture'; end if;
  if p_banner_url is not null and not public._pic_ok(p_banner_url, 'taxi/' || p_id)
     and p_banner_url is distinct from (select banner_url from public.taxis where id = p_id) then raise exception 'bad_picture'; end if;
  if p_publish_hours then
    if jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then raise exception 'bad_hours'; end if;
    for i in 0..6 loop
      x := p_hours -> i;
      if jsonb_typeof(x) = 'null' then continue; end if;
      if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) <> 2
         or (x->>0)::int < 0 or (x->>1)::int > 1800 or (x->>1)::int <= (x->>0)::int then raise exception 'bad_hours'; end if;
    end loop;
  end if;
  update public.taxis set
    name = btrim(p_name),
    area = coalesce(nullif(btrim(p_area), ''), area),
    phone = nullif(btrim(p_phone), ''),
    bio = nullif(btrim(p_bio), ''),
    pic_url = nullif(p_pic_url, ''),
    banner_url = case when p_banner_url is null then banner_url else nullif(p_banner_url, '') end,
    hours = case when p_publish_hours then p_hours else null end,
    hours_lines = case when p_publish_hours then p_hours_lines[1:7] else null end,
    hours_note = case when p_publish_hours then 'Hours set by the verified owner.' else null end,
    level = case when p_publish_hours then 'Opening hours published by the owner' else 'Opening hours not published' end
  where id = p_id;
end $$;
revoke all on function public.save_taxi_profile(text,text,text,text,text,boolean,jsonb,text[],text,text) from public, anon;
grant execute on function public.save_taxi_profile(text,text,text,text,text,boolean,jsonb,text[],text,text) to authenticated;

create or replace function public.save_profile_links(p_kind text, p_id text, p_links jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then raise exception 'sign_in_required'; end if;
  if not public._links_ok(p_links) then raise exception 'bad_link'; end if;
  if p_kind = 'venue' then
    if not public.can_manage_venue(p_id) then raise exception 'not_owner'; end if;
    update public.venues set links = case when jsonb_array_length(p_links) = 0 then null else p_links end where id = p_id;
  elsif p_kind = 'act' then
    if not public.can_manage_act(p_id) then raise exception 'not_owner'; end if;
    update public.acts set links = case when jsonb_array_length(p_links) = 0 then null else p_links end where id = p_id;
  elsif p_kind = 'taxi' then
    if not public.can_manage_taxi(p_id) then raise exception 'not_owner'; end if;
    update public.taxis set links = case when jsonb_array_length(p_links) = 0 then null else p_links end where id = p_id;
  else raise exception 'bad_kind'; end if;
end $$;

create or replace function public.may_upload_pic(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select case (storage.foldername(p_name))[1]
    when 'venue' then public.can_manage_venue((storage.foldername(p_name))[2])
    when 'act' then public.can_manage_act((storage.foldername(p_name))[2])
    when 'taxi' then public.can_manage_taxi((storage.foldername(p_name))[2])
    when 'show' then (storage.foldername(p_name))[2] ~ '^[0-9a-f-]{36}$' and public._may_manage_show(((storage.foldername(p_name))[2])::uuid)
    when 'actsub' then (select auth.uid()) is not null and (storage.foldername(p_name))[2] = (select auth.uid())::text
    else false end
$$;
