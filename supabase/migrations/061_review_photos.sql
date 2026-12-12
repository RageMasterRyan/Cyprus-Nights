-- 061: Photos on reviews, unlocked with points: 250 for one photo per review, 1,000 (after that) for up to 4.
create table if not exists public.review_photos (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.reviews(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null unique,
  position smallint not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists review_photos_review on public.review_photos (review_id);
create index if not exists review_photos_user on public.review_photos (user_id);
alter table public.review_photos enable row level security;
drop policy if exists "review photos public read" on public.review_photos;
create policy "review photos public read" on public.review_photos for select to anon, authenticated using (true);
grant select on public.review_photos to anon, authenticated;

-- how many photos this account may put on one review: 0, 1 or 4
create or replace function public._photo_limit(p_uid uuid) returns int
language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.owned_items where user_id = p_uid and item = 'photos:4') then 4
              when exists (select 1 from public.owned_items where user_id = p_uid and item = 'photos:1') then 1 else 0 end
$$;
revoke all on function public._photo_limit(uuid) from public, anon, authenticated;

do $mig$
declare f text;
begin
  -- prices
  f := pg_get_functiondef('public._shop_price(text)'::regprocedure);
  f := replace(f, $a$when 'freeze' then 15$a$, $a$when 'freeze' then 15 when 'photos:1' then 250 when 'photos:4' then 1000$a$);
  if position('photos:4' in f) = 0 then raise exception '_shop_price edit did not apply'; end if;
  execute f;
  -- multiple photos needs the single-photo unlock first
  f := pg_get_functiondef('public.buy_item(text)'::regprocedure);
  f := replace(f, $a$  select needs_ach into need$a$, $a$  if p_item = 'photos:4' and not exists (select 1 from public.owned_items where user_id = uid and item = 'photos:1') then raise exception 'needs_photos_1'; end if;
  select needs_ach into need$a$);
  if position('needs_photos_1' in f) = 0 then raise exception 'buy_item edit did not apply'; end if;
  execute f;
  -- uploads go to review/<your id>/..., only once photos are unlocked; admins may delete them
  f := pg_get_functiondef('public.may_upload_pic(text)'::regprocedure);
  f := replace(f, $a$    else false end$a$, $a$    when 'review' then ((storage.foldername(p_name))[2] = (select auth.uid())::text and public._photo_limit((select auth.uid())) > 0) or public.is_admin()
    else false end$a$);
  if position('''review''' in f) = 0 then raise exception 'may_upload_pic edit did not apply'; end if;
  execute f;
end $mig$;

-- attach uploaded photos to your own review, while that visit can still be reviewed
create or replace function public.add_review_photos(p_review uuid, p_paths text[]) returns int
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); lim int; have int; p text; i int := 0; exp timestamptz;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select v.expires_at into exp from public.review_authors a join public.visits v on v.id = a.visit_id
   where a.review_id = p_review and a.user_id = uid;
  if not found then raise exception 'not_your_review'; end if;
  if exp <= now() then raise exception 'visit_expired'; end if;
  lim := public._photo_limit(uid);
  if lim = 0 then raise exception 'photos_locked'; end if;
  select count(*) into have from public.review_photos where review_id = p_review;
  if have + coalesce(cardinality(p_paths), 0) > lim then raise exception 'too_many_photos'; end if;
  foreach p in array coalesce(p_paths, '{}') loop
    if p !~ ('^review/' || uid::text || '/[a-z0-9]+\.jpg$')
       or not exists (select 1 from storage.objects where bucket_id = 'pics' and name = p) then raise exception 'bad_photo'; end if;
    insert into public.review_photos (review_id, user_id, path, position) values (p_review, uid, p, have + i);
    i := i + 1;
  end loop;
  return i;
end $$;
revoke all on function public.add_review_photos(uuid, text[]) from public, anon;
grant execute on function public.add_review_photos(uuid, text[]) to authenticated;

-- the review's author or an admin can take a photo down; returns its path so the app can delete the file too
create or replace function public.remove_review_photo(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); ph public.review_photos;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into ph from public.review_photos where id = p_id;
  if not found then return null; end if;
  if ph.user_id <> uid and not public.is_admin() then raise exception 'not_allowed'; end if;
  delete from public.review_photos where id = p_id;
  return ph.path;
end $$;
revoke all on function public.remove_review_photo(uuid) from public, anon;
grant execute on function public.remove_review_photo(uuid) to authenticated;
