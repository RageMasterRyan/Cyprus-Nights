-- 013: disputing a claim.
-- Anyone signed in (except the verified account itself) can dispute a claimed bar or act, with a reason.
-- Admins decline the dispute, or uphold it: the profile's claim is removed completely, the verified
-- account loses access (its claim is marked rejected) and must claim again to be re-verified.

create table if not exists public.claim_disputes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('venue','act')),
  target_id text not null,
  disputed_by uuid not null references auth.users(id) on delete cascade,
  claimed_by uuid,                      -- the verified account when the dispute was sent
  reason text not null check (length(btrim(reason)) between 1 and 1000),
  status text not null default 'pending' check (status in ('pending','upheld','declined','closed')),
  created_at timestamptz not null default now()
);
alter table public.claim_disputes enable row level security;
drop policy if exists "disputes own read" on public.claim_disputes;
create policy "disputes own read" on public.claim_disputes for select to authenticated using (disputed_by = (select auth.uid()));
revoke all on public.claim_disputes from anon;
revoke insert, update, delete on public.claim_disputes from authenticated;
grant select on public.claim_disputes to authenticated;
create index if not exists claim_disputes_pending on public.claim_disputes (created_at) where status = 'pending';
create index if not exists claim_disputes_by on public.claim_disputes (disputed_by);

create or replace function public.dispute_claim(p_kind text, p_target text, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); owner uuid; did uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if coalesce(btrim(p_reason), '') = '' or length(p_reason) > 1000 then raise exception 'bad_reason'; end if;
  if p_kind = 'venue' then select claimed_by into owner from public.venues where id = p_target;
  else select claimed_by into owner from public.acts where id = p_target; end if;
  if owner is null then raise exception 'not_claimed'; end if;
  if owner = uid then raise exception 'own_profile'; end if;
  if exists (select 1 from public.claim_disputes where disputed_by = uid and kind = p_kind and target_id = p_target and status = 'pending') then raise exception 'already_sent'; end if;
  if (select count(*) from public.claim_disputes where disputed_by = uid and created_at > now() - interval '1 day') >= 5 then raise exception 'too_many'; end if;
  insert into public.claim_disputes (kind, target_id, disputed_by, claimed_by, reason)
  values (p_kind, p_target, uid, owner, btrim(p_reason)) returning id into did;
  return did;
end $$;

create or replace function public.admin_pending_disputes()
returns table (id uuid, kind text, target_id text, target_name text, reason text, created_at timestamptz,
               disputer_name text, disputer_email text, owner_name text, owner_email text, owner_changed boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  return query
    select d.id, d.kind, d.target_id, coalesce(v.name, a.name, d.target_id), d.reason, d.created_at,
           coalesce(pd.display_name, 'Visitor'), ud.email::text,
           coalesce(po.display_name, 'Visitor'), uo.email::text,
           coalesce(v.claimed_by, a.claimed_by) is distinct from d.claimed_by
    from public.claim_disputes d
    left join public.venues v on d.kind = 'venue' and v.id = d.target_id
    left join public.acts a on d.kind = 'act' and a.id = d.target_id
    left join public.profiles pd on pd.id = d.disputed_by
    left join auth.users ud on ud.id = d.disputed_by
    left join public.profiles po on po.id = coalesce(v.claimed_by, a.claimed_by)
    left join auth.users uo on uo.id = coalesce(v.claimed_by, a.claimed_by)
    where d.status = 'pending' order by d.created_at;
end $$;

-- Uphold: remove the claim completely and tell everyone involved.
create or replace function public.admin_uphold_dispute(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.claim_disputes; owner uuid; nm text; vid text; aid text; r record;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into d from public.claim_disputes where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  if d.kind = 'venue' then
    select claimed_by, name into owner, nm from public.venues where id = d.target_id for update;
    update public.venues set claimed_by = null where id = d.target_id; vid := d.target_id;
  else
    select claimed_by, name into owner, nm from public.acts where id = d.target_id for update;
    update public.acts set claimed_by = null where id = d.target_id; aid := d.target_id;
  end if;
  update public.claims set status = 'rejected' where kind = d.kind and target_id = d.target_id and status = 'verified';
  update public.claim_disputes set status = 'upheld' where id = p_id;
  perform public._notify(owner, 'Your verification for ' || coalesce(nm, 'a profile') || ' was removed after its claim was disputed. To manage it again, claim the profile and go through verification again.', 'claim_removed', vid, aid);
  perform public._notify(d.disputed_by, 'Your dispute about ' || coalesce(nm, 'a profile') || ' was upheld. The claim has been removed, so the profile can be claimed again.', 'dispute_upheld', vid, aid);
  -- Other open disputes about the same profile are closed, and their senders told.
  for r in select * from public.claim_disputes where kind = d.kind and target_id = d.target_id and status = 'pending' loop
    update public.claim_disputes set status = 'closed' where id = r.id;
    perform public._notify(r.disputed_by, 'Your dispute about ' || coalesce(nm, 'a profile') || ' was dealt with: the claim has been removed, so the profile can be claimed again.', 'dispute_upheld', vid, aid);
  end loop;
end $$;

create or replace function public.admin_decline_dispute(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare d public.claim_disputes; nm text;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  select * into d from public.claim_disputes where id = p_id and status = 'pending' for update;
  if not found then raise exception 'not_pending'; end if;
  update public.claim_disputes set status = 'declined' where id = p_id;
  if d.kind = 'venue' then select name into nm from public.venues where id = d.target_id; else select name into nm from public.acts where id = d.target_id; end if;
  perform public._notify(d.disputed_by, 'Your dispute about ' || coalesce(nm, 'a profile') || ' was reviewed and the claim stays as it is.', 'dispute_declined',
    case when d.kind = 'venue' then d.target_id end, case when d.kind = 'act' then d.target_id end);
end $$;

revoke all on function public.dispute_claim(text,text,text) from public, anon;
revoke all on function public.admin_pending_disputes() from public, anon;
revoke all on function public.admin_uphold_dispute(uuid) from public, anon;
revoke all on function public.admin_decline_dispute(uuid) from public, anon;
grant execute on function public.dispute_claim(text,text,text) to authenticated;
grant execute on function public.admin_pending_disputes() to authenticated;
grant execute on function public.admin_uphold_dispute(uuid) to authenticated;
grant execute on function public.admin_decline_dispute(uuid) to authenticated;
