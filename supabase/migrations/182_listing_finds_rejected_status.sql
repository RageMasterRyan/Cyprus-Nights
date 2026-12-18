-- Allow the new 'rejected' status (applied before 183).
alter table public.listing_finds drop constraint if exists listing_finds_status_check;
alter table public.listing_finds add constraint listing_finds_status_check check (status in ('waiting', 'added', 'dismissed', 'duplicate', 'rejected'));
