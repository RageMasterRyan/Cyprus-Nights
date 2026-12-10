-- 070: Remove venues that aren't open bars (applied directly on 10 Dec 2026).
-- Bull N' Gold (Larnaca): permanently closed per Google. L'Chateau (Tala): a private wedding venue.
delete from public.events where venue_id in ('v1144','lchateau-tala');
delete from public.venues where id in ('v1144','lchateau-tala');
