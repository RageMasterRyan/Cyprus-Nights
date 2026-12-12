-- 105: Owner verification codes. An admin makes a one-time code for one bar, act or taxi firm and delivers it
-- through a contact only the real owner has (the phone or email on the business's own website, in person...).
-- Entering it makes that member the verified owner straight away.
create table if not exists public.owner_codes (
  code text primary key,
  kind text not null check (kind in ('venue','act','taxi')),
  target_id text not null,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz,
  cancelled boolean not null default false
);
create index if not exists owner_codes_target on public.owner_codes(kind, target_id);
alter table public.owner_codes enable row level security;
revoke all on public.owner_codes from public, anon, authenticated;
create table if not exists public.owner_code_tries (user_id uuid not null references auth.users(id) on delete cascade, at timestamptz not null default now());
create index if not exists owner_code_tries_user on public.owner_code_tries(user_id, at);
alter table public.owner_code_tries enable row level security;
revoke all on public.owner_code_tries from public, anon, authenticated;

create or replace function public.admin_owner_code(p_kind text, p_target text, p_note text, p_replace boolean default false) returns text
language plpgsql security definer set search_path = '' as $$
declare c text; abc text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; i int; tries int := 0; nm text; owner uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_kind not in ('venue','act','taxi') then raise exception 'bad_kind'; end if;
  select x.nm, x.owner into nm, owner from public._profile_owner(p_kind, p_target) x;
  if nm is null then raise exception 'unknown_profile'; end if;
  if owner is not null and not coalesce(p_replace, false) then raise exception 'has_owner'; end if;
  -- one live code per business: making a new one cancels the old one
  update public.owner_codes set cancelled = true where kind = p_kind and target_id = p_target and used_at is null and not cancelled;
  loop
    c := 'OWNER-';
    for i in 1..6 loop c := c || substr(abc, 1 + floor(random() * length(abc))::int, 1); end loop;
    exit when not exists (select 1 from public.owner_codes where code = c);
    tries := tries + 1; if tries > 20 then raise exception 'try_again'; end if;
  end loop;
  insert into public.owner_codes (code, kind, target_id, note, created_by) values (c, p_kind, p_target, nullif(left(trim(coalesce(p_note,'')), 120), ''), auth.uid());
  perform public._admin_log('admin_owner_code', jsonb_build_object('kind', p_kind, 'target', p_target, 'replace', coalesce(p_replace,false)), nm);
  return c;
end $$;

create or replace function public.admin_owner_codes() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', o.code, 'kind', o.kind, 'id', o.target_id,
      'name', (select x.nm from public._profile_owner(o.kind, o.target_id) x), 'note', o.note, 'at', o.created_at, 'expires', o.expires_at,
      'used_by', (select username from public.profiles where id = o.used_by), 'used_at', o.used_at, 'cancelled', o.cancelled,
      'state', case when o.used_at is not null then 'used' when o.cancelled then 'cancelled' when o.expires_at < now() then 'expired' else 'live' end)
    order by (o.used_at is null and not o.cancelled and o.expires_at >= now()) desc, o.created_at desc)
    from (select * from public.owner_codes order by created_at desc limit 100) o), '[]');
end $$;

create or replace function public.admin_owner_code_cancel(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  update public.owner_codes set cancelled = true where code = p_code and used_at is null;
  if not found then raise exception 'not_live'; end if;
  perform public._admin_log('admin_owner_code_cancel', jsonb_build_object('code', p_code), p_code);
end $$;
revoke all on function public.admin_owner_code(text,text,text,boolean), public.admin_owner_codes(), public.admin_owner_code_cancel(text) from public, anon;
grant execute on function public.admin_owner_code(text,text,text,boolean), public.admin_owner_codes(), public.admin_owner_code_cancel(text) to authenticated;

-- The member enters the code on the business's page
create or replace function public.use_owner_code(p_kind text, p_target text, p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
        oc public.owner_codes; nm text; owner uuid; old uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  perform public._beta_check();
  if (select count(*) from public.owner_code_tries where user_id = uid and at > now() - interval '1 hour') >= 8 then return 'too_many_tries'; end if;
  insert into public.owner_code_tries (user_id) values (uid);
  select * into oc from public.owner_codes where regexp_replace(code, '[^A-Z0-9]', '', 'g') = c for update;
  if oc.code is null or oc.cancelled then return 'bad_code'; end if;
  if oc.kind <> p_kind or oc.target_id <> p_target then return 'wrong_business'; end if;
  if oc.used_at is not null then return 'already_used'; end if;
  if oc.expires_at < now() then return 'expired'; end if;
  select x.nm, x.owner into nm, owner from public._profile_owner(p_kind, p_target) x;
  if owner = uid then update public.owner_codes set used_by = uid, used_at = now() where code = oc.code; return 'already'; end if;
  if exists (select 1 from public.reviews r join public.review_authors a on a.review_id = r.id where a.user_id = uid and r.kind = p_kind and r.target_id = p_target) then return 'delete_reviews_first'; end if;
  old := owner;
  update public.owner_codes set used_by = uid, used_at = now() where code = oc.code;
  if old is not null then update public.claims set status = 'rejected' where kind = p_kind and target_id = p_target and user_id = old; end if;
  insert into public.claims (user_id, kind, target_id, status, method) values (uid, p_kind, p_target, 'verified', 'code')
    on conflict (user_id, kind, target_id) do update set status = 'verified', method = 'code';
  if p_kind = 'venue' then update public.venues set claimed_by = uid where id = p_target;
  elsif p_kind = 'act' then update public.acts set claimed_by = uid where id = p_target;
  else update public.taxis set claimed_by = uid where id = p_target; end if;
  insert into public.notifications (user_id, body, kind, venue_id)
    values (uid, 'You’re now verified as ' || case when p_kind = 'act' then '' else 'the owner of ' end || nm || '. Your owner tools are unlocked: open My business to get started.', 'claim_verified', case when p_kind = 'venue' then p_target end);
  insert into public.notifications (user_id, body, kind)
    select o.user_id, 'Your claim for ' || nm || ' wasn’t approved, because someone else has been verified for it.', 'claim_declined'
    from public.claims o where o.kind = p_kind and o.target_id = p_target and o.status = 'pending' and o.user_id <> uid;
  update public.claims set status = 'rejected' where kind = p_kind and target_id = p_target and status = 'pending' and user_id <> uid;
  if old is not null and old <> uid then
    insert into public.notifications (user_id, body, kind) values (old, 'You’re no longer the verified owner of ' || nm || '. If you think this is a mistake, please use Report a problem.', 'claim_declined');
  end if;
  insert into public.notifications (user_id, body, kind)
    select ad.user_id, coalesce((select username from public.profiles where id = uid), 'A member') || ' was verified for ' || nm || ' with the verification code ' || oc.code || '.', 'fb_verified'
    from public.admins ad;
  return 'verified';
end $$;
revoke all on function public.use_owner_code(text,text,text) from public, anon;
grant execute on function public.use_owner_code(text,text,text) to authenticated;
