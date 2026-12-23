-- 243: six coming shows that name an act we have in their title, but weren't on that act's page.
-- Limassol Jazz Syndicate and Hey Jo had been put away for never having a show; they come back with these (242).
-- Checked: HEYJO at Palaia Pineza is Hey Jo, JoJo Kali's blues and stoner rock duo (jojokalimusic.com/about, onradar.events).
-- Done by hand on purpose: matching names inside titles by script would put "Old Play" on every Coldplay concert.
do $do$
declare r record; n int;
begin
  for r in select * from (values
      ('plefsis-hall-old-port', date '2026-12-27', 'Limassol Jazz Syndicate', 'act-limassol-jazz-syndicate'),
      ('palaia-pineza-bar', date '2026-12-23', 'HEYJO Live at Palaia Pineza in Nicosia', 'act-hey-jo'),
      ('meeting', date '2027-02-20', 'Teddy Swims & Rag & Bone Man Tribute', 'teddy'),
      ('monara', date '2026-12-23', 'Tony H live', 'tony'),
      ('lofty-s', date '2026-12-24', 'Una Pettiford – Christmas Eve afternoon', 'act-una-pettiford'),
      ('lofty-s', date '2026-12-31', 'Una Pettiford – Thursday afternoon', 'act-una-pettiford')) x(venue, d, title, act)
  loop
    update public.events e set act_ids = array[r.act]
      where e.venue_id = r.venue and e.event_date = r.d and e.title = r.title and cardinality(e.act_ids) = 0
        and exists (select 1 from public.acts a where a.id = r.act);
    get diagnostics n = row_count;
    if n <> 1 then raise exception '% % (%): % rows', r.venue, r.title, r.d, n; end if;
  end loop;
end $do$;
