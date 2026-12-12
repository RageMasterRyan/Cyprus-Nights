-- 096: Verify a bar or act claim through its official Facebook page.
-- The fb-verify edge function asks Facebook which Pages the person manages and, if one is the
-- page saved for that bar or act, calls _fb_verify_claim. These functions are for the server only.
alter table public.claims add column if not exists method text;

-- Facebook links saved for a profile (links list, and the website if it is a Facebook page)
create or replace function public._fb_urls(p_kind text, p_target text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct u), '{}') from (
    select jsonb_array_elements_text(case when jsonb_typeof(v.links) = 'array' then v.links else '[]'::jsonb end) u from public.venues v where p_kind = 'venue' and v.id = p_target
    union all select v.website from public.venues v where p_kind = 'venue' and v.id = p_target
    union all select jsonb_array_elements_text(case when jsonb_typeof(a.links) = 'array' then a.links else '[]'::jsonb end) from public.acts a where p_kind = 'act' and a.id = p_target
  ) x where u ilike '%facebook.com/%' or u ilike '%fb.com/%' or u ilike '%fb.me/%';
$$;

-- Is this Facebook account (its Facebook user id) connected to this Cyprus Nights account?
create or replace function public._has_fb_identity(p_user uuid, p_fb text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from auth.identities i where i.user_id = p_user and i.provider = 'facebook' and (i.provider_id = p_fb or i.identity_data->>'sub' = p_fb or i.identity_data->>'provider_id' = p_fb));
$$;

create or replace function public._fb_verify_claim(p_user uuid, p_kind text, p_target text, p_page text) returns text
language plpgsql security definer set search_path = '' as $$
declare nm text; owner uuid; cid uuid;
begin
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  select x.nm, x.owner into nm, owner from public._profile_owner(p_kind, p_target) x;
  if nm is null then raise exception 'unknown_profile'; end if;
  if owner is not null and owner <> p_user then raise exception 'claimed_by_other'; end if;
  if owner = p_user then return 'already'; end if;
  if exists (select 1 from public.reviews r join public.review_authors a on a.review_id = r.id where a.user_id = p_user and r.kind = p_kind and r.target_id = p_target) then raise exception 'delete_reviews_first'; end if;
  insert into public.claims (user_id, kind, target_id, status, method) values (p_user, p_kind, p_target, 'verified', 'facebook')
  on conflict (user_id, kind, target_id) do update set status = 'verified', method = 'facebook'
  returning id into cid;
  if p_kind = 'venue' then update public.venues set claimed_by = p_user where id = p_target;
  else update public.acts set claimed_by = p_user where id = p_target; end if;
  insert into public.notifications (user_id, body, kind, venue_id)
  values (p_user, 'You’re now verified as ' || case when p_kind = 'venue' then 'the owner of ' else '' end || nm || ', through its Facebook page.', 'claim_verified', case when p_kind = 'venue' then p_target end);
  insert into public.notifications (user_id, body, kind)
  select o.user_id, 'Your claim for ' || nm || ' wasn’t approved, because someone else has been verified for it.', 'claim_declined'
  from public.claims o where o.kind = p_kind and o.target_id = p_target and o.status = 'pending' and o.user_id <> p_user;
  update public.claims set status = 'rejected' where kind = p_kind and target_id = p_target and status = 'pending' and user_id <> p_user;
  -- Let the admins know, so they can keep an eye on it
  insert into public.notifications (user_id, body, kind)
  select ad.user_id, coalesce((select username from public.profiles where id = p_user), 'A member') || ' was verified for ' || nm || ' automatically, because they manage its Facebook page (' || left(coalesce(p_page,''), 80) || ').', 'fb_verified'
  from public.admins ad;
  return 'verified';
end $$;

revoke all on function public._fb_urls(text,text) from public, anon, authenticated;
revoke all on function public._has_fb_identity(uuid,text) from public, anon, authenticated;
revoke all on function public._fb_verify_claim(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public._fb_urls(text,text) to service_role;
grant execute on function public._has_fb_identity(uuid,text) to service_role;
grant execute on function public._fb_verify_claim(uuid,text,text,text) to service_role;
