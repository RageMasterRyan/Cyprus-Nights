-- 247: seven more entries the owner doesn't want in the app (their decision, 23 Dec 2026), after the eleven in 246.
-- They go to Admin → Removed the same way: off the map, lists and search, kept for reference, and the owner can put any of them back.
-- The Castle Club Boat Party keeps its show on 7 May 2027: that one is listed at Castle Club itself.
do $$
declare r record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);
  for r in select * from (values
    ('cava-protasis', 'Owner''s decision: not a place for a night out'),
    ('wine-and-deli', 'Owner''s decision: not a place for a night out'),
    ('lovesea-kiosk', 'Owner''s decision: a kiosk, not a place for a night out'),
    ('cosmic-world-kids-entertainment', 'Owner''s decision: a play area for children with bowling and a café'),
    ('casino-ayia-napa-poker-club', 'Owner''s decision: a poker club'),
    ('ape-nera-caf', 'Owner''s decision: mobile catering with a daytime café'),
    ('castle-club-boat-party', 'Owner''s decision: a party, not a place. Its shows are listed at Castle Club')) t(id, why)
  loop
    if exists (select 1 from public.venues where id = r.id and not hidden) then
      perform public.admin_remove_profile('venue', r.id, r.why);
    end if;
  end loop;
end $$;
