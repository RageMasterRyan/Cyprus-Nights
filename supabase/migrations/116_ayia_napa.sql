-- 116: the "Famagusta" district is called "Ayia Napa" in the app (its bars are in Ayia Napa, Protaras and Paralimni;
-- Famagusta town itself is in the north). Every stored district name is renamed.
alter table public.profiles drop constraint if exists profiles_districts_known;
alter table public.demographics drop constraint if exists demographics_lives_check;
update public.venues set district = 'Ayia Napa' where district = 'Famagusta';
update public.taxis set district = 'Ayia Napa' where district = 'Famagusta';
update public.food set district = 'Ayia Napa' where district = 'Famagusta';
update public.venue_submissions set district = 'Ayia Napa' where district = 'Famagusta';
update public.bom_votes set district = 'Ayia Napa' where district = 'Famagusta';
update public.bom_winners set district = 'Ayia Napa' where district = 'Famagusta';
update public.boy_winners set district = 'Ayia Napa' where district = 'Famagusta';
update public.collections set scope = 'Ayia Napa' where scope = 'Famagusta';
update public.collectibles set scope = 'Ayia Napa' where scope = 'Famagusta';
update public.profiles set like_districts = array_replace(like_districts, 'Famagusta', 'Ayia Napa'), dislike_districts = array_replace(dislike_districts, 'Famagusta', 'Ayia Napa')
  where 'Famagusta' = any(like_districts) or 'Famagusta' = any(dislike_districts);
update public.demographics set lives = 'Ayia Napa' where lives = 'Famagusta';
alter table public.profiles add constraint profiles_districts_known check (like_districts <@ array['Paphos','Limassol','Larnaca','Nicosia','Ayia Napa'] and dislike_districts <@ array['Paphos','Limassol','Larnaca','Nicosia','Ayia Napa'] and not (like_districts && dislike_districts));
alter table public.demographics add constraint demographics_lives_check check (lives = any (array['Ayia Napa','Larnaca','Limassol','Nicosia','Paphos','visitor','na']));
