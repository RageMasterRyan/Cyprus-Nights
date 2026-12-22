-- 230: NOT APPLIED YET. Apply it as soon as the app version that uses deals_teaser() is live (the commit "Guests get the number of
-- deals, not what they are"), then change this line to the date it was applied.
-- Guests read the number of deals from deals_teaser() (migration 228), so the deals themselves are only for people with an account.
-- The table stays open to guests in name, so a page someone still has open from before just finds no deals instead of an error.
-- Rehearsed on 22 Dec 2026: guests 0 deals, deals_teaser() still 12 rows, Muse's export and members all 12.
alter policy "current deals are public" on public.deals to authenticated;
alter policy "current deals are public" on public.deals rename to "members see current deals";
