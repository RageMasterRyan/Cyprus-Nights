-- 033: A person's preferred "kind of night" tags, shown on their account page and used as their starting filters.
-- Saved through the existing "own profile update" policy; the check keeps it to known tags.
alter table public.profiles add column if not exists prefs text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_prefs_known;
alter table public.profiles add constraint profiles_prefs_known check (
  cardinality(prefs) <= 30 and prefs <@ array['live_music','dj','karaoke','quiz','sports','comedy','dancing',
    'rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute',
    'sea_view','outdoor','happy_hour','cocktails','craft_beer','food','pool_darts','lgbtq','wheelchair']::text[]);

-- (applied as migration "needs") Needs: tags a person must have, not just likes. Kept apart from prefs.
alter table public.profiles add column if not exists needs text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_needs_known;
alter table public.profiles add constraint profiles_needs_known check (
  cardinality(needs) <= 30 and not (needs && prefs) and needs <@ array['live_music','dj','karaoke','quiz','sports','comedy','dancing',
    'rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute',
    'sea_view','outdoor','happy_hour','cocktails','craft_beer','food','pool_darts','lgbtq','wheelchair']::text[]);
