-- Remove database functions that nothing calls any more (checked 20 Dec 2026): not the app, the timed jobs,
-- triggers, policies, edge functions, tools, nor any other database function.
-- follow_member is from before "friends only"; the listing ones were replaced by the listing places review;
-- the rest were replaced or never wired up. Their old definitions are in earlier migration files if ever needed.
-- No CASCADE: if anything did depend on one, this fails instead of removing more.
drop function if exists public._biz_repeatable(text);
drop function if exists public._listing_rematch();
drop function if exists public._short_name(text);
drop function if exists public._viewer_is_admin();
drop function if exists public.admin_add_listing_deal(text,text,text,smallint[],text,text,text,text,date,date);
drop function if exists public.admin_listing_decide(uuid,text,text);
drop function if exists public.admin_listing_finds();
drop function if exists public.follow_member(text,boolean);
drop function if exists public.reject_venue_submission(uuid);
drop function if exists public.review_badges();
