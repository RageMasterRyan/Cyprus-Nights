-- 008: admins review owner and act claims ("verifications") until automatic
-- verification by one-time code exists. Every function checks is_admin().

-- Claims waiting for a decision, with what the admin needs to check them
create or replace function public.admin_pending_claims()
returns table (id uuid, kind text, target_id text, target_name text, target_area text, target_website text, target_phone text,
               claimant_name text, claimant_email text, created_at timestamptz, already_owned boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select c.id, c.kind, c.target_id,
           coalesce(v.name, a.name, c.target_id),
           case when c.kind = 'venue' then coalesce(v.area, v.district) else a.descr end,
           v.website, v.phone,
           coalesce(p.display_name, 'Visitor'), u.email::text, c.created_at,
           coalesce(v.claimed_by, a.claimed_by) is not null
    from public.claims c
    left join public.venues v on c.kind = 'venue' and v.id = c.target_id
    left join public.acts a on c.kind = 'act' and a.id = c.target_id
    left join public.profiles p on p.id = c.user_id
    left join auth.users u on u.id = c.user_id
    where c.status = 'pending'
    order by c.created_at;
end $$;
revoke all on function public.admin_pending_claims() from public, anon;
grant execute on function public.admin_pending_claims() to authenticated;

-- Approve: the person becomes the verified owner (or act), other pending claims on
-- the same profile are declined, and everyone involved is told.
create or replace function public.admin_approve_claim(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.claims; nm text; owner uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.claims where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  if c.kind = 'venue' then
    select name, claimed_by into nm, owner from public.venues where id = c.target_id for update;
  else
    select name, claimed_by into nm, owner from public.acts where id = c.target_id for update;
  end if;
  if nm is null then raise exception 'unknown_profile'; end if;
  if owner is not null and owner <> c.user_id then raise exception 'claimed_by_other'; end if;
  update public.claims set status = 'verified' where id = p_id;
  if c.kind = 'venue' then update public.venues set claimed_by = c.user_id where id = c.target_id;
  else update public.acts set claimed_by = c.user_id where id = c.target_id; end if;
  insert into public.notifications (user_id, body, kind, venue_id)
  values (c.user_id, 'You’re now verified as ' || case when c.kind = 'venue' then 'the owner of ' else '' end || nm || '.', 'claim_verified',
          case when c.kind = 'venue' then c.target_id end);
  insert into public.notifications (user_id, body, kind)
  select o.user_id, 'Your claim for ' || nm || ' wasn’t approved, because someone else has been verified for it.', 'claim_declined'
  from public.claims o where o.kind = c.kind and o.target_id = c.target_id and o.status = 'pending' and o.id <> p_id;
  update public.claims set status = 'rejected' where kind = c.kind and target_id = c.target_id and status = 'pending' and id <> p_id;
end $$;
revoke all on function public.admin_approve_claim(uuid) from public, anon;
grant execute on function public.admin_approve_claim(uuid) to authenticated;

-- Decline: the claim leaves the queue and the person is told
create or replace function public.admin_decline_claim(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare c public.claims; nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into c from public.claims where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  nm := coalesce((select name from public.venues where c.kind = 'venue' and id = c.target_id),
                 (select name from public.acts where c.kind = 'act' and id = c.target_id), 'this profile');
  update public.claims set status = 'rejected' where id = p_id;
  insert into public.notifications (user_id, body, kind)
  values (c.user_id, 'Your claim for ' || nm || ' wasn’t approved. If you think that’s a mistake, you can claim it again from its page.', 'claim_declined');
end $$;
revoke all on function public.admin_decline_claim(uuid) from public, anon;
grant execute on function public.admin_decline_claim(uuid) to authenticated;

-- A declined claim can be sent again (it goes back to pending instead of being ignored)
create or replace function public.claim_profile(p_kind text, p_target text)
returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if (p_kind = 'venue' and not exists (select 1 from public.venues where id = p_target))
     or (p_kind = 'act' and not exists (select 1 from public.acts where id = p_target)) then raise exception 'unknown_profile'; end if;
  if exists (select 1 from public.claims where kind = p_kind and target_id = p_target and status = 'verified' and user_id <> uid) then raise exception 'claimed_by_other'; end if;
  if public.count_my_reviews_for(p_kind, p_target) > 0 then raise exception 'delete_reviews_first'; end if;
  insert into public.claims (user_id, kind, target_id) values (uid, p_kind, p_target)
  on conflict (user_id, kind, target_id) do update set status = 'pending', created_at = now() where public.claims.status = 'rejected';
  return 'pending';
end $$;
