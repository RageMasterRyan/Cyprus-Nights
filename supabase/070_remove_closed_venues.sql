-- 070: Remove venues that aren't open bars (applied directly on 10 Dec 2026).
-- Bull N' Gold (Larnaca): permanently closed per Google. L'Chateau (Tala): a private wedding venue.
delete from public.events where venue_id in ('v1144','lchateau-tala');
delete from public.venues where id in ('v1144','lchateau-tala');

-- Also removed (no opening hours could be found, 10 Dec 2026): Aqua Club, Olympic Lagoon Resorts, Solsidan,
-- Vinaria @Kiti, Amathus Beach Hotel, Guaba, VIP Room Gold, The Bottle Club, To potopolio, Kohili.
delete from public.events where venue_id in ('v984','v1017','v624','v473','v491','osm-n5044361523','v614','v1468','v260','v766');
delete from public.venues where id in ('v984','v1017','v624','v473','v491','osm-n5044361523','v614','v1468','v260','v766');
