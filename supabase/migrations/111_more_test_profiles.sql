-- 111: four more pretend bars around Paphos (for spoof/cheat testing) and four more pretend acts (for testers to run).
-- Like test-bar / test-act: test_only, clearly labelled, never in leaderboards, Bar of the Month or crowning.
-- Bars are owned by the admin so their owner stats and safety flags can be watched; acts are left unclaimed so testers
-- can take one over with an owner verification code from Admin.
insert into public.venues (id, name, bio, area, district, lat, lng, phone, tags, hours, hours_lines, level, source, seed, test_only, claimed_by)
select x.id, x.name, 'A pretend bar the Cyprus Nights team uses to try out the app. It isn''t a real bar: please don''t go looking for it.',
  x.area, 'Paphos', x.lat, x.lng, '+357 00 000000', x.tags, x.hours::jsonb, array[x.line], 'Opening hours published', 'Test data', false, true,
  'f270d794-f130-45be-b9cf-688e7d9b4889'
from (values
  ('test-bar-2', 'TEST Old Town Bar (not a real bar)', 'Old Town, Paphos (test)', 34.7755, 32.4235, array['live_music','cocktails'],
   '[[600,1560],[600,1560],[600,1560],[600,1560],[600,1560],[600,1560],[600,1560]]', 'Every day 10:00 to 02:00 (test)'),
  ('test-bar-3', 'TEST Chloraka Bar (not a real bar)', 'Chloraka, Paphos (test)', 34.7990, 32.4085, array['sports','pool_darts','quiz'],
   '[[960,1680],[960,1680],[960,1680],[960,1680],[960,1680],[960,1680],[960,1680]]', 'Every day 16:00 to 04:00 (test)'),
  ('test-bar-4', 'TEST Geroskipou Bar (not a real bar)', 'Geroskipou, Paphos district (test)', 34.7615, 32.4520, array['karaoke','dj','dancing'],
   '[[720,1620],[720,1620],[720,1620],[720,1620],[720,1620],[720,1620],[720,1620]]', 'Every day 12:00 to 03:00 (test)'),
  ('test-bar-5', 'TEST Coral Bay Bar (not a real bar)', 'Coral Bay, Peyia (test)', 34.8545, 32.3685, array['sea_view','outdoor','craft_beer'],
   '[[480,1560],[480,1560],[480,1560],[480,1560],[480,1560],[480,1560],[480,1560]]', 'Every day 08:00 to 02:00 (test)')
) x(id, name, area, lat, lng, tags, hours, line)
on conflict (id) do nothing;

insert into public.claims (user_id, kind, target_id, status)
select 'f270d794-f130-45be-b9cf-688e7d9b4889', 'venue', tid, 'verified' from unnest(array['test-bar-2','test-bar-3','test-bar-4','test-bar-5']) tid
where not exists (select 1 from public.claims c where c.kind = 'venue' and c.target_id = tid and c.status = 'verified');

insert into public.acts (id, name, descr, bio, tags, test_only, home_venue)
select x.id, x.name, 'Pretend act for testing', 'A pretend act the Cyprus Nights team uses to try out the app.', x.tags, true, x.home
from (values
  ('test-act-2', 'TEST Party Covers Band (not a real act)', array['party_covers','pop'], 'test-bar-2'),
  ('test-act-3', 'TEST Greek Night Duo (not a real act)', array['greek','acoustic'], 'test-bar-3'),
  ('test-act-4', 'TEST DJ (not a real act)', array['electronic','latin'], 'test-bar-4'),
  ('test-act-5', 'TEST Jazz Trio (not a real act)', array['jazz_blues','soul_funk'], 'test-bar-5')
) x(id, name, tags, home)
on conflict (id) do nothing;
