-- 185: hand the places the owner rejected with the old "Not a place we list" button
-- (answers with no venue and no reason) back to the automatic rules. Their shows go
-- back to 'rejected' so they count toward the 20-rejection review, and re-matching runs.
delete from public.listing_place_answers where venue_id is null and reason is null;
update public.listing_finds set status = 'rejected' where status = 'dismissed';
select public._listing_rematch();
