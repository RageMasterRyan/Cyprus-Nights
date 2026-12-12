-- 035: Dislikes (ranked lower in "For you" and suggested plans) and refuses (places with them are hidden and never suggested).
-- Same rules as prefs and needs: known tags only, at most 30, and a tag can only be in one of the four lists.
alter table public.profiles add column if not exists dislikes text[] not null default '{}';
alter table public.profiles add column if not exists refuses text[] not null default '{}';
alter table public.profiles drop constraint if exists profiles_dislikes_known;
alter table public.profiles add constraint profiles_dislikes_known check (
  cardinality(dislikes) <= 30 and not (dislikes && prefs) and not (dislikes && needs) and dislikes <@ array['live_music','dj','karaoke','quiz','sports','comedy','dancing',
    'rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute',
    'sea_view','outdoor','happy_hour','cocktails','craft_beer','food','pool_darts','lgbtq','wheelchair']::text[]);
alter table public.profiles drop constraint if exists profiles_refuses_known;
alter table public.profiles add constraint profiles_refuses_known check (
  cardinality(refuses) <= 30 and not (refuses && prefs) and not (refuses && needs) and not (refuses && dislikes) and refuses <@ array['live_music','dj','karaoke','quiz','sports','comedy','dancing',
    'rock','pop','party_covers','acoustic','jazz_blues','soul_funk','country','greek','latin','electronic','tribute',
    'sea_view','outdoor','happy_hour','cocktails','craft_beer','food','pool_darts','lgbtq','wheelchair']::text[]);
