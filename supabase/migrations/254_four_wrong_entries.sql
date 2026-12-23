-- 254 (23 Dec 2026): four entries that were wrong, put right with the owner's OK.
--  * Filos by Halepi is a restaurant in London. The place and its show go to Admin -> Removed, where they can be put back.
--  * "Legends Alive ... in Limassol" on 24 December is at Asmation in Nicosia after all: it's the organiser's extra date, because the first
--    night sold out (same address and booking numbers as on the 23rd). Only the town in the title was wrong, so the show stays.
--  * City of Dreams was pinned in the middle of Limassol, 5 km from the resort. That pin isn't kept as an old address: it's the point many
--    listings use for "Limassol", so other people's shows would end up at the casino.
--  * Notes & Spirits had crossed-out letters in its name, which can't be searched for and are read out wrongly by screen readers.
do $$
declare e record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);

  for e in select id from public.events where venue_id = 'filos-by-halepi' and event_date >= '2026-12-23' loop
    perform public.admin_show_remove(e.id, 'other', 'At a restaurant in London, not in Cyprus');
  end loop;
  if exists (select 1 from public.venues where id = 'filos-by-halepi' and claimed_by is null and not hidden) then
    perform public.admin_remove_profile('venue', 'filos-by-halepi', 'A restaurant in London, not in Cyprus');
  end if;

  update public.events set title = 'Legends Alive: Christmas Edition (extra date)'
   where venue_id = 'asmation' and event_date = '2026-12-24' and title = 'Legends Alive: Christmas Edition in Limassol';

  update public.venues set lat = 34.6471, lng = 32.9939, area = 'Zakaki', source = 'public listings, corrected by the Cyprus Nights team 23 Dec 2026'
   where id = 'city-of-dreams-mediterranean' and claimed_by is null;

  update public.venues set name = 'Notes & Spirits', source = 'public listings, corrected by the Cyprus Nights team 23 Dec 2026'
   where id = 'notes-and-spirits' and claimed_by is null;

  perform set_config('request.jwt.claims', '', true);
end $$;
