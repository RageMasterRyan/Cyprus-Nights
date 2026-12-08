-- Reviews and claims, wired to the app (8 Dec 2026).
-- Reviews keep the visit's start time and length so the app can rate venues by time of day.
alter table public.reviews
  add column if not exists visit_minute smallint check (visit_minute between 0 and 1439),
  add column if not exists visit_minutes smallint check (visit_minutes between 1 and 720);

drop function if exists public.submit_review(text,text,text,numeric,jsonb,text,text,date);
create or replace function public.submit_review(p_kind text, p_target text, p_venue text, p_rating numeric, p_aspects jsonb, p_body text,
  p_shown_as text, p_visit date, p_visit_minute int, p_visit_minutes int)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); rid uuid; nm text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if p_rating is null or p_rating < 1 or p_rating > 5 then raise exception 'bad_rating'; end if;
  if p_venue is null or not exists (select 1 from public.venues where id = p_venue) then raise exception 'unknown_venue'; end if;
  if p_kind = 'venue' and p_target <> p_venue then raise exception 'bad_target'; end if;
  if p_kind = 'act' and not exists (select 1 from public.acts where id = p_target) then raise exception 'unknown_act'; end if;
  if p_visit is null or p_visit > current_date + 1 or p_visit < current_date - 2 then raise exception 'bad_visit_date'; end if;
  -- you can't review a profile you own or have claimed
  if exists (select 1 from public.claims where user_id = uid and kind = p_kind and target_id = p_target and status in ('pending','verified')) then
    raise exception 'own_profile'; end if;
  if (p_kind = 'venue' and exists (select 1 from public.venues where id = p_target and claimed_by = uid))
     or (p_kind = 'act' and exists (select 1 from public.acts where id = p_target and claimed_by = uid)) then raise exception 'own_profile'; end if;
  -- one review per person, per profile, per visit day
  if exists (select 1 from public.reviews r join public.review_authors a on a.review_id = r.id
             where a.user_id = uid and r.kind = p_kind and r.target_id = p_target and r.visit_date = p_visit) then
    raise exception 'already_reviewed'; end if;
  if p_shown_as = 'name' then select display_name into nm from public.profiles where id = uid; end if;
  insert into public.reviews (kind, target_id, venue_id, rating, aspects, body, shown_as, author_name, visit_date, visit_minute, visit_minutes)
  values (p_kind, p_target, p_venue, round(p_rating, 1), p_aspects, nullif(left(trim(coalesce(p_body,'')), 2000), ''),
          case when p_shown_as = 'name' then 'name' else 'anonymous' end,
          case when p_shown_as = 'name' then regexp_replace(trim(coalesce(nm,'Visitor')), '^(\S+)\s+.*?(\S)\S*$', '\1 \2.') end,
          p_visit, greatest(0, least(1439, p_visit_minute)), greatest(1, least(720, p_visit_minutes)))
  returning id into rid;
  insert into public.review_authors (review_id, user_id) values (rid, uid);
  return rid;
end $$;

-- claims: the profile must exist
create or replace function public.claim_profile(p_kind text, p_target text) returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if (p_kind = 'venue' and not exists (select 1 from public.venues where id = p_target))
     or (p_kind = 'act' and not exists (select 1 from public.acts where id = p_target)) then raise exception 'unknown_profile'; end if;
  if exists (select 1 from public.claims where kind = p_kind and target_id = p_target and status = 'verified' and user_id <> uid) then raise exception 'claimed_by_other'; end if;
  if public.count_my_reviews_for(p_kind, p_target) > 0 then raise exception 'delete_reviews_first'; end if;
  insert into public.claims (user_id, kind, target_id) values (uid, p_kind, p_target) on conflict (user_id, kind, target_id) do nothing;
  return 'pending';
end $$;

revoke execute on function public.submit_review(text,text,text,numeric,jsonb,text,text,date,int,int), public.claim_profile(text,text) from public, anon;
grant execute on function public.submit_review(text,text,text,numeric,jsonb,text,text,date,int,int), public.claim_profile(text,text) to authenticated;
