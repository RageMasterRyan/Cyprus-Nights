create or replace function public.submit_review(p_kind text, p_target text, p_venue text, p_rating numeric, p_aspects jsonb, p_body text, p_shown_as text, p_visit date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); rid uuid; nm text;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if exists (select 1 from public.claims where user_id = uid and kind = p_kind and target_id = p_target and status in ('pending','verified')) then
    raise exception 'own_profile'; end if;
  if p_shown_as = 'name' then select display_name into nm from public.profiles where id = uid; end if;
  insert into public.reviews (kind, target_id, venue_id, rating, aspects, body, shown_as, author_name, visit_date)
  values (p_kind, p_target, p_venue, p_rating, p_aspects, left(p_body, 2000), case when p_shown_as = 'name' then 'name' else 'anonymous' end,
          case when p_shown_as = 'name' then regexp_replace(coalesce(nm,'Visitor'), '^(\S+)\s+.*?(\S)\S*$', '\1 \2.') end, p_visit)
  returning id into rid;
  insert into public.review_authors (review_id, user_id) values (rid, uid);
  return rid;
end $$;
create or replace function public.my_reviews() returns setof public.reviews language sql stable security definer set search_path = '' as
$$ select r.* from public.reviews r join public.review_authors a on a.review_id = r.id where a.user_id = (select auth.uid()) $$;
create or replace function public.count_my_reviews_for(p_kind text, p_target text) returns int language sql stable security definer set search_path = '' as
$$ select count(*)::int from public.reviews r join public.review_authors a on a.review_id = r.id where a.user_id = (select auth.uid()) and r.kind = p_kind and r.target_id = p_target $$;
create or replace function public.delete_my_reviews_for(p_kind text, p_target text) returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  with d as (delete from public.reviews r using public.review_authors a where a.review_id = r.id and a.user_id = (select auth.uid()) and r.kind = p_kind and r.target_id = p_target returning 1)
  select count(*) into n from d;
  return n;
end $$;
-- claiming requires deleting your own reviews of that profile first
create or replace function public.claim_profile(p_kind text, p_target text) returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  if p_kind not in ('venue','act') then raise exception 'bad_kind'; end if;
  if exists (select 1 from public.claims where kind = p_kind and target_id = p_target and status = 'verified' and user_id <> uid) then raise exception 'claimed_by_other'; end if;
  if public.count_my_reviews_for(p_kind, p_target) > 0 then raise exception 'delete_reviews_first'; end if;
  insert into public.claims (user_id, kind, target_id) values (uid, p_kind, p_target) on conflict (user_id, kind, target_id) do nothing;
  return 'pending';
end $$;
revoke execute on function public.submit_review(text,text,text,numeric,jsonb,text,text,date), public.my_reviews(), public.count_my_reviews_for(text,text), public.delete_my_reviews_for(text,text), public.claim_profile(text,text) from public, anon;
grant execute on function public.submit_review(text,text,text,numeric,jsonb,text,text,date), public.my_reviews(), public.count_my_reviews_for(text,text), public.delete_my_reviews_for(text,text), public.claim_profile(text,text) to authenticated;
