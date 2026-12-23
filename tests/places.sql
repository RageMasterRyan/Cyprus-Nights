-- Real place names from public listings, with the place of ours each one means (null: not certain, so nothing is added by itself).
-- Reads only. No rows back = all good. Run it on the live database after changing _venue_for_listing or a _place_… function
-- (a place that has been merged, renamed or removed since shows up here too: then update the line).
with t(place, lat, lng, town, want) as (values
  -- the same name in another alphabet, spelling or word order
  ('Δημοτικό Θέατρο Λευκωσίας', null::float8, null::float8, 'Nicosia', 'nicosia-municipal-theatre'),
  ('Παττίχειο Δημοτικό Θέατρο Λεμεσού', null, null, 'Limassol', 'pattihio-municipal-theatre'),
  ('Patticheio Municipal Theatre, Agias Zonis 4, Lemesos 3027', 34.6813, 33.0441, null, 'pattihio-municipal-theatre'),
  ('Παλλαία Ελιά, Λευκωσία', null, null, 'Nicosia', 'palea-elia'),
  ('Palia Elia', null, null, null, 'palea-elia'),
  ('Μουσική Σκηνή Κύκλος, Λεμεσός', null, null, 'Limassol', 'kiklos-mousiki'),
  ('Πλατεία Ελευθερίας, Λευκωσία', null, null, 'Nicosia', 'eleftheria-square'),
  ('Σατιρικό Θέατρο, Λευκωσία', null, null, 'Nicosia', 'satiriko-theatro'),
  ('Κοσμικό Κέντρο Αντωνάκης, Λευκωσία', null, null, 'Nicosia', 'antonakis-music-hall'),
  ('Kafeneio Prozac, 3A Medondos Str., Nicosia, Cyprus', null, null, 'Nicosia', 'common-room-prozak'),
  ('Markideion Theatre', 34.7782, 32.4236, 'paphos', 'markideio-theatre'),
  ('Rockstar Climbing, Andrea Avraamidi 26, Strovolos, Lefkosia 2024', 35.1398, 33.35, null, 'rock-star-climbing'),
  ('The Grand Resort, Limassol', null, null, 'Limassol', 'the-grandresort'),
  ('Κτήμα Camelot', 35.07869, 33.19365, 'nicosia', 'ktima-camelot'), ('Ktima Camelot - Stone Warehouse', null, null, 'nicosia', 'ktima-camelot-stone-warehouse'),
  -- short names, with the town
  ('Kesh', null, null, 'limassol', 'kesh'), ('POLY', null, null, 'limassol', 'poly'), ('Tzar Nightclub, Limassol', null, null, 'Limassol', 'v1067'),
  ('Kesh', null, null, null, null), ('Sousami', null, null, 'nicosia', null),
  -- words a site adds or leaves out
  ('Savino Live', 34.91208, 33.63751, 'nicosia', 'savino-live'), ('Savino live, 9 Watkins street, Larnaca, Cyprus', null, null, 'Larnaca', 'savino-live'),
  ('Savino Rock Bar, Watkins 9 Larnaca, Larnaka 6022', 34.9120, 33.6360, null, 'savino-rock-bar'),
  ('Spyros Kyprianou Athletic Center, PX7X+VC4, Limassol 3112', 34.7146, 33.0483, null, 'spyros-kyprianou-arena'),
  ('Colosseum Restaurant Paphos Live Shows & Weddings, Λεωφόρος Δανάης, 8042', null, null, 'Paphos', 'colosseum-restaurant-paphos-weddings'),
  ('Juego All Day Bar', null, null, 'limassol', 'v461'), ('Galini by Island', null, null, 'larnaca', 'island-restaurant-galini-by-island-all-d'),
  ('Novél, The Agora Hotel, Pano Lefkara', null, null, 'larnaca', 'nov-l-the-agora'), ('ETHERS Rooftop, NYX Hotel Limassol', null, null, 'limassol', 'v1138'),
  ('Minthis Resort', null, null, null, 'minthis-resort'), ('Minthis Resort, AMARACUS RESTAURANT, RGF2+P6, Tsada 8540, Cyprus', null, null, null, 'amaracus-minthis-resort'),
  -- the pin is on it, the name a word longer or shorter
  ('Hangar, Nikou Rousou 18, Lemesos 3010', 34.66126, 33.02095, null, 'hangar'), ('Pavilion, Avraam Antoniou 2, Lakatameia, Nicosia 2330', 35.1278, 33.3208, null, 'v502'),
  ('Columbia Beach', 34.68923, 33.07221, 'limassol', 'columbia-beach-bar'),
  -- the site's pin is a guess from the address, kilometres off, but there's only one place with this name
  ('Lexeko Estate, Lythrodontas, Nicosia district', 34.951352, 33.298047, 'Nicosia', 'lexeko-estate'), ('Annabelle Hotel, Poseidonos Avenue, Paphos', 34.741614, 32.433078, 'Paphos', 'annabelle-hotel'),
  ('Vinylio Wine Etc, Limassol, Angyras 34 Limassol', 34.65565, 33.00324, null, 'vinylio-wine-etc'), ('The Meeting Bar, Kato Paphos, 13 Konstandias Street, Paphos', 34.74992, 32.46602, null, 'meeting'),
  ('Central Night Club, Evagorou Avenue 40, Nicosia', 35.089943, 33.399003, 'Nicosia', 'central-night-club'), ('Palaia Pineza, Mani 14', 35.175497, 33.358781, 'Nicosia', 'palaia-pineza-bar'),
  ('Faces Night Club, Paphos', null, null, null, 'faces-club'), ('Arabica Coffee House - Engomi', 35.1600, 33.3300, 'nicosia', null),
  ('Pente Efkaliptoi Mezedopoleio, Limassol, 5 Eucalyptus, Limassol 3071', 34.6850377, 33.0261425, null, '5-eucalyptus'), ('Megaro Xylofagou', null, null, 'ayia napa', 'megaro-xylofagou'),
  ('Filos by Halepi', 51.51138, -0.18323, 'limassol', null), ('Mousio Cafe Bar Resto, Vasa Koilaniou', null, null, 'limassol', null), ('Asmation', null, null, 'limassol', null),
  -- every municipal theatre has the same pin on one site
  ('Strovolos Municipal Theatre', 35.1726, 33.3554, 'nicosia', 'strovolos-municipal-theatre'), ('Sotira Municipal Theatre', 35.1726, 33.3554, 'nicosia', null),
  ('Ypsonas Municipal Theatre, Limassol', null, null, 'Limassol', null), ('Dimotiko Theatro Sotiras', 35.0261, 33.95, null, 'sotira-municipal-theatre'),
  -- a hotel or centre we have, around a place we don't
  ('Aura, City of Dreams Mediterranean', null, null, 'limassol', 'city-of-dreams-mediterranean'),
  -- names a site uses for a place of ours, stored once by hand (listing_place_answers, migration 256)
  ('Cyprus Theatre Organisation, Grigori Afxentiou 9 1096, Nicosia, Lefkosia 1096', 35.16816, 33.35533, null, 'thoc-theatre-evis-gavrilides-hall'),
  ('THOC New Stage “Nikos Charalambous”, Nicosia', null, null, 'nicosia', 'thoc-theatre-evis-gavrilides-hall'), ('THOC Theatre — Evis Gavrilides Hall, Nicosia', null, null, 'nicosia', 'thoc-theatre-evis-gavrilides-hall'),
  ('THOC Theatre', null, null, 'nicosia', 'thoc-theatre-evis-gavrilides-hall'), ('G. Lykourgos Municipal Theatre', null, null, 'Larnaca', 'georghios-lykourgos-municipal-theatre'),
  ('Synergatismou 27, 3010 Limassol, Cyprus', 34.66275, 33.02586, 'limassol', 'psi-foundation'), ('Kanari 22, 3041 Limassol', 34.67632, 33.04277, null, 'maze-venue'),
  ('Phinikoudes', 34.9140, 33.6378, 'larnaca', 'finikoudes-promenade'), ('Polis Square', 35.03503, 32.42392, 'paphos', 'central-square'),
  ('Polis Town Square, 2CMF+PJP, Demetraki Papamiltiadous, Poli Chrysochou', 35.03434, 32.42406, null, 'central-square'), ('Kaouras Square, Agros, Kaouras Square', null, null, null, 'agros-village'),
  ('Agros Christmas Village, Kaoura Square, Agros, Limassol 4860', 34.91774, 33.01809, null, 'agros-village'), ('City of Dreams (Grand Ballroom)', null, null, 'Limassol', 'city-of-dreams-mediterranean'),
  ('Grand Ballroom, Hilton Nicosia', null, null, 'Nicosia', 'hilton-nicosia'), ('Grand Ballroom', null, null, 'Limassol', null), ('Kaouras Square', null, null, 'nicosia', 'agros-village'),
  -- villages, areas, streets and squares are no place by themselves
  ('Alona', null, null, null, null), ('Mesa Geitonia, Limassol', 34.6983, 33.0433, null, null), ('Finikoudes', 34.9140, 33.6378, 'larnaca', null),
  ('Platres Square', null, null, null, null), ('Central square, Pano Platres', null, null, null, null), ('Spyridakis Square, Makariou Avenue', null, null, 'nicosia', null),
  ('Salamiou village square', null, null, 'Paphos', 'salamiou-village-square'), ('Limassol, Nicosia', null, null, 'Limassol', null),
  -- another place or branch with nearly the same name
  ('Caffè Nero, Fig Tree Bay', null, null, null, null), ('Folia, Agiou Andreou 228, Limassol, Cyprus', 34.6740, 33.0410, 'Limassol', null),
  ('Vinegar Factory, M2FV+7CW, Genethliou Mitellla, Lemesos 3036', 34.6732, 33.0437, null, null), ('Cap St Georges Hotel & Resort', null, null, 'Paphos', null),
  ('Karanti Bar, Georgiou Griva Digeni 11, Dali, Lefkosia 2540', 35.0207, 33.4193, null, null), ('Draught Bar & Grill', null, null, 'limassol', null),
  ('Θέατρο Μελίνα Μερκούρη, Λευκωσία', null, null, 'Nicosia', null), ('N. Dimitriou Square', null, null, 'Larnaca', null))
select t.place, t.town, t.want, m.venue as got, m.sure
  from t cross join lateral public._venue_for_listing(t.place, t.lat, t.lng, t.town) m
 where coalesce(case when m.sure then m.venue end, '-') <> coalesce(t.want, '-');
