-- 026: A test bar and a test act that only admins can see, for trying features on the live site.
-- Applied as migrations "admin_test_profiles" and "admin_test_profiles_fix".
-- The fix: is_admin() can't be run by signed-out visitors, so the read policies use _viewer_is_admin() (false when signed out).
alter table public.venues add column if not exists test_only boolean not null default false;
alter table public.acts add column if not exists test_only boolean not null default false;

-- Checked without row-level security, so the events policy can hide shows at a test bar from everyone else
create or replace function public._test_venue(p_id text) returns boolean
language sql stable security definer set search_path = '' as $$ select coalesce((select test_only from public.venues where id = p_id), false) $$;
revoke all on function public._test_venue(text) from public;
grant execute on function public._test_venue(text) to anon, authenticated;

create or replace function public._viewer_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$ select exists (select 1 from public.admins where user_id = (select auth.uid())) $$;
revoke all on function public._viewer_is_admin() from public;
grant execute on function public._viewer_is_admin() to anon, authenticated;

drop policy if exists "venues public read" on public.venues;
create policy "venues public read" on public.venues for select to anon, authenticated using (not test_only or (select public._viewer_is_admin()));
drop policy if exists "acts public read" on public.acts;
create policy "acts public read" on public.acts for select to anon, authenticated using (not test_only or (select public._viewer_is_admin()));
drop policy if exists "events public read" on public.events;
create policy "events public read" on public.events for select to anon, authenticated using (cancelled_at is null and (not public._test_venue(venue_id) or (select public._viewer_is_admin())));

-- The test profiles, owned (verified) by the first admin, plus a test show every night for two weeks
do $$
declare adm uuid := (select user_id from public.admins limit 1); d int;
begin
  insert into public.venues (id, name, area, district, lat, lng, phone, website, bio, source, level, hours, hours_lines, seed, claimed_by, test_only, tags)
  values ('test-bar', 'TEST Bar (admins only)', 'Kato Paphos (test)', 'Paphos', 34.7585, 32.4185, '+357 00 000000', null,
    'A pretend bar for testing. Only admin accounts can see it, its shows and its deals.', 'Test data', 'Opening hours published',
    '[[1080,1560],[1080,1560],[1080,1560],[1080,1560],[1080,1560],[1080,1560],[1080,1560]]'::jsonb, array['Every day 18:00 to 02:00 (test)'], false, adm, true, array['karaoke','live_music'])
  on conflict (id) do nothing;
  insert into public.acts (id, name, descr, bio, home_venue, claimed_by, test_only, tags)
  values ('test-act', 'TEST Act (admins only)', 'Pretend act for testing', 'Only admin accounts can see this act.', 'test-bar', adm, true, array['rock','acoustic'])
  on conflict (id) do nothing;
  insert into public.claims (user_id, kind, target_id, status) select adm, k, t, 'verified' from (values ('venue','test-bar'),('act','test-act')) x(k,t)
    where not exists (select 1 from public.claims c where c.user_id = adm and c.kind = x.k and c.target_id = x.t);
  for d in 0..13 loop
    insert into public.events (venue_id, act_ids, title, event_date, time_text, source, posted_by)
    values ('test-bar', array['test-act'], 'TEST live music (admins only)', (now() at time zone 'Asia/Nicosia')::date + d, '9pm', 'owner', adm);
  end loop;
end $$;

-- Later the same day (migration "test_profiles_public"): the owner wants the test profiles visible to everyone, to see how
-- ordinary accounts experience them. test_only now only labels them (the app shows a "Test profile" note); policies are back to the originals.
drop policy if exists "venues public read" on public.venues;
create policy "venues public read" on public.venues for select to anon, authenticated using (true);
drop policy if exists "acts public read" on public.acts;
create policy "acts public read" on public.acts for select to anon, authenticated using (true);
drop policy if exists "events public read" on public.events;
create policy "events public read" on public.events for select to anon, authenticated using (cancelled_at is null);
update public.venues set name = 'TEST Bar (not a real bar)', bio = 'A pretend bar the Cyprus Nights team uses to try out the app. It isn''t a real bar: please don''t go looking for it.' where id = 'test-bar';
update public.acts set name = 'TEST Act (not a real act)', descr = 'Pretend act for testing', bio = 'A pretend act the Cyprus Nights team uses to try out the app.' where id = 'test-act';
update public.events set title = 'TEST live music (not a real show)' where venue_id = 'test-bar' and title = 'TEST live music (admins only)';
