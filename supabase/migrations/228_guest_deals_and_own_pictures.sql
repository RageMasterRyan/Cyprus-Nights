-- 228 (22 Dec 2026): what guests are told about deals, what Muse is told about them, and really deleting your own pictures.
--
-- Deals: someone who isn't signed in is told how many deals there are, where and when, but not what they are (the owner's
-- decision: lock the deals for guests, but say how many are hidden). The app hid the text; now it isn't sent to a guest at all:
--   * deals_teaser()      place, days and times of every current deal, without its text. The app counts from it.
--   * bar_perks()         a guest gets the number of Regulars-only deals, without their text.
--   * muse_known_deals()  for tools/muse_export.py. Deals found on public web pages in full (that's where they came from, and
--                         Muse's file is public anyway). Deals a bar posted in the app only as "there is one, on these days".
-- The table itself is closed to guests in the next migration, once the app version that uses deals_teaser() is live.
--
-- Pictures: Postgres only deletes rows a person may also see, and nobody could see their own files, so every picture or video
-- deleted in the app stayed in storage without a word. Now you can see and delete your own files (the folder with your id), even
-- after the shop item that let you add them is gone. my_account_files() also lists pictures sent with a suggested act, except one
-- that an act in the app is using.

create or replace function public.deals_teaser()
returns table (venue_id text, from_date date, to_date date, start_time text, end_time text, weekdays smallint[])
language sql stable security definer set search_path = '' as $$
  select d.venue_id, d.from_date, d.to_date, d.start_time, d.end_time, d.weekdays
  from public.deals d join public.venues v on v.id = d.venue_id and not coalesce(v.hidden, false)
  where not d.regulars_only and d.to_date >= public.cy_night()
  order by d.venue_id, d.from_date, d.id;
$$;
revoke all on function public.deals_teaser() from public;
grant execute on function public.deals_teaser() to anon, authenticated;

create or replace function public.muse_known_deals()
returns table (id uuid, venue_id text, title text, weekdays smallint[], start_time text, end_time text, from_date date, to_date date, source text, source_url text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.venue_id, case when d.source = 'listing' then d.title end, d.weekdays, d.start_time, d.end_time, d.from_date, d.to_date,
    d.source, case when d.source = 'listing' then d.source_url end
  from public.deals d
  where not d.regulars_only and d.to_date >= public.cy_today()
  order by d.venue_id, d.id;
$$;
revoke all on function public.muse_known_deals() from public;
grant execute on function public.muse_known_deals() to anon, authenticated;

do $mig$
declare d text := pg_get_functiondef('public.bar_perks(text)'::regprocedure); a text := '''id'', d.id, ''title'', d.title, ''details'', d.details, ''from''';
begin
  if position('case when uid is not null then d.title end' in d) = 0 then
    if (length(d) - length(replace(d, a, ''))) / length(a) <> 1 then raise exception 'bar_perks changed shape'; end if;
    execute replace(d, a, '''id'', d.id, ''title'', case when uid is not null then d.title end, ''details'', case when uid is not null then d.details end, ''from''');
  end if;
end $mig$;

create or replace function public.my_account_files() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'pics', coalesce((select jsonb_agg(o.name) from storage.objects o where o.bucket_id = 'pics'
        and (o.name like 'review/' || auth.uid()::text || '/%'
          or (o.name like 'actsub/' || auth.uid()::text || '/%' and not exists (select 1 from public.acts a where right(a.pic_url, length(o.name) + 1) = '/' || o.name)))), '[]'),
    'videos', coalesce((select jsonb_agg(o.name) from storage.objects o where o.bucket_id = 'review-video' and o.name like auth.uid()::text || '/%'), '[]'))
  where auth.uid() is not null;
$$;

-- Whoever may add a picture to a folder may delete from it, and your own folders are always yours to empty.
create or replace function public.may_delete_pic(p_name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.may_upload_pic(p_name)
    or ((select auth.uid()) is not null and (storage.foldername(p_name))[1] in ('review', 'actsub')
        and (storage.foldername(p_name))[2] = (select auth.uid())::text);
$$;
revoke all on function public.may_delete_pic(text) from public, anon;
grant execute on function public.may_delete_pic(text) to authenticated;

alter policy "pics owner delete" on storage.objects using (bucket_id = 'pics' and public.may_delete_pic(name));
do $pol$
begin
  if not exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'pics owner see') then
    create policy "pics owner see" on storage.objects for select to authenticated using (bucket_id = 'pics' and public.may_delete_pic(name));
  end if;
  if not exists (select 1 from pg_policy where polrelid = 'storage.objects'::regclass and polname = 'review video see') then
    create policy "review video see" on storage.objects for select to authenticated
      using (bucket_id = 'review-video' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));
  end if;
end $pol$;
