-- 089: One video (up to 20 seconds) on each review, unlocked in the points shop for 2,500 points ('video').
-- Videos live in their own public bucket, review-video, under <your id>/..., 50 MB at most.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('review-video', 'review-video', true, 52428800, array['video/mp4','video/quicktime','video/webm'])
on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "review video upload" on storage.objects;
create policy "review video upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'review-video' and (storage.foldername(name))[1] = (select auth.uid())::text
              and exists (select 1 from public.owned_items where user_id = (select auth.uid()) and item = 'video'));
drop policy if exists "review video delete" on storage.objects;
create policy "review video delete" on storage.objects for delete to authenticated
  using (bucket_id = 'review-video' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));

create table if not exists public.review_videos (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null unique references public.reviews(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  path text not null unique,
  seconds numeric(4,1) not null check (seconds > 0 and seconds <= 20.5),
  created_at timestamptz not null default now()
);
create index if not exists review_videos_user on public.review_videos (user_id);
alter table public.review_videos enable row level security;
drop policy if exists "review videos public read" on public.review_videos;
create policy "review videos public read" on public.review_videos for select to anon, authenticated using (public._review_visible(review_id));
grant select on public.review_videos to anon, authenticated;

do $mig$
declare f text;
begin
  f := pg_get_functiondef('public._shop_price(text)'::regprocedure);
  f := replace(f, $a$when 'photos:4' then 1000$a$, $a$when 'photos:4' then 1000 when 'video' then 2500$a$);
  if position('''video''' in f) = 0 then raise exception '_shop_price edit did not apply'; end if;
  execute f;
end $mig$;

create or replace function public.add_review_video(p_review uuid, p_path text, p_seconds numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); exp timestamptz; nid uuid;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select v.expires_at into exp from public.review_authors a join public.visits v on v.id = a.visit_id
   where a.review_id = p_review and a.user_id = uid;
  if not found then raise exception 'not_your_review'; end if;
  if exp <= now() then raise exception 'visit_expired'; end if;
  if not exists (select 1 from public.owned_items where user_id = uid and item = 'video') then raise exception 'video_locked'; end if;
  if p_seconds is null or p_seconds <= 0 or p_seconds > 20.5 then raise exception 'too_long'; end if;
  if exists (select 1 from public.review_videos where review_id = p_review) then raise exception 'already_has_video'; end if;
  if p_path !~ ('^' || uid::text || '/[a-z0-9]+\.(mp4|mov|webm)$')
     or not exists (select 1 from storage.objects where bucket_id = 'review-video' and name = p_path) then raise exception 'bad_video'; end if;
  insert into public.review_videos (review_id, user_id, path, seconds) values (p_review, uid, p_path, round(p_seconds, 1)) returning id into nid;
  return nid;
end $$;
revoke all on function public.add_review_video(uuid, text, numeric) from public, anon;
grant execute on function public.add_review_video(uuid, text, numeric) to authenticated;

create or replace function public.remove_review_video(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); vd public.review_videos;
begin
  if uid is null then raise exception 'sign_in_required'; end if;
  select * into vd from public.review_videos where id = p_id;
  if not found then return null; end if;
  if vd.user_id <> uid and not public.is_admin() then raise exception 'not_allowed'; end if;
  delete from public.review_videos where id = p_id;
  return vd.path;
end $$;
revoke all on function public.remove_review_video(uuid) from public, anon;
grant execute on function public.remove_review_video(uuid) to authenticated;

-- Paused for the beta (applied as review_video_paused): buy_item refuses 'video' with not_available,
-- because the beta's storage is too small for videos. Remove that line from buy_item to open it.
