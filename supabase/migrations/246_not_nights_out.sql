-- 246: entries that aren't nights out (the owner's decision, 23 Dec 2026). Data only, through the same functions as the Admin buttons.
-- * Eleven entries go to Admin → Removed: off the map, lists and search, kept for reference, and the owner can put any of them back.
--   Six are shops and makers, one is a hotel's children's disco, three are several places in one entry and one is a village's streets.
-- * Two kinds of "show" that aren't shows are removed with the reason "other", so they count as cancelled for nobody, and
--   removed_shows keeps the checks and Muse from adding them again: the police cadets' graduation and the children's Christmas
--   School. Its two dates that are over stay in the history.
do $$
declare r record;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where username = 'CyprusNights'), 'role', 'authenticated')::text, true);
  for r in select * from (values
    ('cava-off-licence-beer-wine-and-spirits', 'An off-licence, not a place for a night out'),
    ('cosmic-bowling-pro-shop', 'A shop for bowling gear, not a place for a night out'),
    ('zenon-winery-retail-shop', 'A winery''s shop, not a place for a night out'),
    ('aristides-distilling', 'A distillery that sells online, not a place for a night out'),
    ('korakas-bbq-foukou-cyprus-made-original-', 'A company that makes barbecues, not a restaurant'),
    ('jamaica-coffee-cyprus', 'A coffee supplier, not a café'),
    ('olympic-lagoon-resort-kids-disco', 'A hotel''s disco for children'),
    ('gazebo-barleys-bar-lounge-rio-bravo-salo', 'Six bars in one entry (stops of a tour that is over)'),
    ('kaliva-castle-club-bar-igloo-etc', 'Several bars in one entry'),
    ('seven-monkeys-and-zena-palace', 'Two places in one entry'),
    ('lofou-village-lanes', 'Village streets, not a venue')) t(id, why)
  loop
    if exists (select 1 from public.venues where id = r.id and not hidden) then
      perform public.admin_remove_profile('venue', r.id, r.why);
    end if;
  end loop;
  for r in select id, case when venue_id = 'strovolos-municipal-theatre' then 'A ceremony, not a night out' else 'A holiday school for children, not a night out' end why
    from public.events
    where event_date >= date '2026-12-23' and cancelled_at is null
      and ((venue_id = 'strovolos-municipal-theatre' and event_date = date '2026-12-29' and title ilike 'police cadets graduation%')
        or (venue_id = 'limassol-theatre-arts-school' and title ilike '%christmas school%'))
  loop
    perform public.admin_show_remove(r.id, 'other', r.why);
  end loop;
end $$;
