# Handoff

## Product, in brief
Discovery of bars and entertainers in Cyprus, starting with Paphos. Schedules come only from venues' own public websites or from verified owners and performers who post them in the app. Reviews come only from verified visits. Performers are rated separately from bars.

### Decisions already made (do not reopen)
- Bars and entertainers only. Restaurants are parked.
- No Facebook scraping. The Meta API route was abandoned (too heavy for public information). Owners with only a Facebook presence upload schedules to the app themselves.
- The most recently posted information wins. A verified account's direct input overrides every other data source, including for cancelling any show.
- No location data is stored. The "You" marker on the map is a draggable test position.
- Test data is clearly labelled invented. Live version needs a proper maps service and a real backend (Supabase chosen).
- Login: Google first, then Facebook and X later. Logging in only proves identity. Being an owner or a performer is a separate verified claim; one account can hold several roles.
- Reviews: anonymous or "First L." per review, chosen at submit time. Reviewers must be signed in. You cannot review a profile you own. Claiming a profile requires first deleting your own reviews of it, behind a warning and a slide-to-confirm (this is built in the prototype and in the SQL function `claim_profile`).
- Business model notes are in the project docs (public-info listings, donate button, planner boosts).

## Prototype architecture (`src/`)
Single page, vanilla JS. One state object `s`; `render(keep)` rebuilds `#app` from template strings; delegated click, input and change handlers on `#app` read `data-*` attributes. `keep=true` preserves scroll.
Sections of `src/module.js` (search for the banner comments): map drawing on canvas from Overture data, hours model, data loader (`loadData()` reads venues, acts and events from Supabase), district filter plus Custom drawn area (`vis()`), venue lists, profile calendars, owner and act tools (tabs, edit profile, dropdown times), cancelling with a 5 second delay and slide, show profile pages, test accounts, check-in and review flow.

### Data model in the prototype
- Hours: `HRS[k]` = 7 entries, index 0=Sunday, each `[openMin, closeMin]` (close above 1440 means after midnight) or null. `openState(k, iso, min)` returns open, closed or unknown.
- Events: `{date, bar, act (string or array), title, time, owner?, oid?}`. `actsOf(e)` normalises acts. `addShows` expands weekly slots into 56 dated events and removes auto-generated weekly events for that weekday. Events get a stable `_k` key lazily (`evKey`) for show pages.
- Show pages: `SHOWINFO[key] = {pic, desc, notes[]}`; a show's picture becomes the background of its listing rows (`evBg`).
- Accounts: `ACCTS` holds three fake people (Google, Facebook, X). `setAcct` swaps `s.owner` / `s.aown` to that account's claim maps. `isBarClaimed` / `isActClaimed` check across all accounts for the bypass rules.
- Requests: `s.reqs` implement two-way confirmation (act to bar, bar to act) with automatic bypass when the counterparty profile is unclaimed.
- Reviews: `reviews[]` entries carry `uid`; `purgeOwnReviews` / `ownRevCount` support the claim warning.

### What is real and what is not yet
Real (Supabase): sign-in with Google, reviews (`submit_review`, migration `003_reviews_claims.sql` adds visit time, one review per person per profile per day, visit within 2 days), claims (`claim_profile`, start pending), bars, acts and shows (`loadData` reads the `venues`, `acts` and `events` tables; the app has no built-in copies left; migration `004_bar_details.sql` moved bar descriptions to `venues.bio`, added `venues.booking_url` and the Meeting Bar hours note). Add business (migration `005_add_business.sql`, edge function `supabase/functions/add-venue`): signed-in people search OpenStreetMap places (Photon) and pick one; the edge function re-reads the place from OpenStreetMap (Nominatim), records it in `venue_submissions`, and approves `amenity=bar|pub|nightclub|biergarten` straight away via `approve_venue_submission`, which creates the venue (`osm-<ref>`, `venues.osm_ref`) and a `venue_added` notification offering “I’m the owner” (starts a claim) or “Not my business”. Anything else stays pending and is approved or declined on the in-app Admin tab (migration `007_admin.sql`: `admins` table with no API access, `is_admin()`, `admin_pending_submissions`, `admin_approve_submission`, `admin_decline_submission`; each checks `is_admin()`). Claims are reviewed on the Admin tab under Verifications (Locations / Acts) until one-time-code verification exists (migration `008_admin_claims.sql`: `admin_pending_claims` shows the claimant's name and email plus the venue's published phone and website, `admin_approve_claim` sets `claimed_by`, declines competing claims and notifies everyone, `admin_decline_claim` notifies; `claim_profile` now lets a declined claim be sent again). Add an admin in the SQL editor: `insert into admins (user_id) select id from auth.users where lower(email) = '<email>';`. Places not on OpenStreetMap can be added with a dropped pin (migration `006_pin_drop.sql`; `venue_submissions.osm_ref` is null, category `pin=<kind>`, venue id `pin-<submission id>`); pins always wait for review whatever type was chosen. Owner and act tools are real (migration `009_owner_tools.sql`): profile edits (`save_venue_profile`, `save_act_profile`), posting shows (`owner_post_show`, `act_post_show`; a weekly slot creates 8 weeks of `events` sharing a `series_id` and cancels automatic “every week” listings for that weekday), booking requests (`booking_requests`, answered with `respond_booking`), cancelling (`cancel_shows`), show details and comments (`save_show_details`, `post_show_comment`) and notifications to the other side (`booking_request`, `booking_reply`, `show_cancelled`). Rules: a verified bar posts directly unless a listed act has claimed its profile (then the act confirms); a verified act posting at an unclaimed bar goes public, at a claimed bar the owner confirms, at an unlisted bar the request is kept as `unlisted`. Pictures go to the public Storage bucket `pics` under `venue/<id>/`, `act/<id>/` or `show/<event id>/`; only that profile's verified owner (or the show's bar or act) can upload (`may_upload_pic`), and the functions only accept picture links inside that folder. Text from the database is escaped when it is loaded (`venueEntry`, `actEntry`, `setEvents`); `esc` is safe to apply twice. Check-in is confirmed only on the device, so the server cannot prove a review came from a visit. `public/data/venues.json` was removed (the app no longer reads it).

Removed: the fake Google/Facebook/X test accounts and every "FOR TESTING ONLY" bypass (skip verification, stop being the owner, skip the 30-minute wait, start over). Sign-in now uses real Supabase Auth with Google (`googleSignIn` in `src/module.js`); it shows "isn't switched on yet" until the Google provider is enabled in Supabase. Check in now uses the device's location, compared with the venue's map position (150 m plus accuracy) and never stored. `public/vendor/` holds a copy of supabase-js 2.120.0. Tests t14, t18, t20 relied on the fake accounts and bypasses and are now out of date.

## Backend (already created)
Supabase project `cyprus-nights`, ref `wisabofypanacfgxlcmf`, region eu-central-1, URL `https://wisabofypanacfgxlcmf.supabase.co`. Schema, functions and seed were applied from `supabase/001_schema.sql`, `002_functions.sql` and the seed (106 venues, 17 acts, 87 events; `seed.sql` here is the regenerated, cleaned version).
Key points are in `supabase/001_schema.sql` comments and below:
- Public tables have no author ids for reviews. `review_authors` is private and only reachable through security-definer functions (`submit_review`, `my_reviews`, `count_my_reviews_for`, `delete_my_reviews_for`, `claim_profile`).
- Claims start `pending`. **Verification is not implemented**, so nobody can become a verified owner yet. Build an edge function that sets `claims.status='verified'` and `venues/acts.claimed_by` after a one-time code check. No dev bypass exists; add one only in a development branch, never in production.
- Booking requests: tables and policies exist; the function that creates events when a counterparty confirms still needs writing (security definer, checks counterparty ownership).
- Pictures need a Storage bucket and policies (not created).
- Supabase advisors report only expected INFO/WARN items: definer functions callable by signed-in users (each checks `auth.uid()`), and `review_authors` with no policies (intentional).
- Database access from the old Claude artifact page is probably blocked by its sandbox, so the app needs its own HTTPS host.

## Known data problems
- `public/data/venues.json` (and so the prototype list) still includes non-bars that the SQL seed already excludes: Cyprus Bar Association, Larnaca Bar Association, Sistema Cyprus, Cyprus Symphony Orchestra, Palio Cinema, Showbiz Cyprus, ETKO Cyprus, Paradise Jazz Festival, Theron, both Lexeko Estate entries. Fix in `data/build_venues.py` and regenerate.
- Baracas Lounge, The Rose Pub and O'Neill's (core Paphos bars) have no hours; the owner's rule was "remove bars with neither known hours nor known shows", applied only to discovered venues so far. Ask the owner before removing core bars.
- `website` is empty for all venues (the old field held a status string). Real URLs live in the discovery database CSVs / project docs.
- Some `hours_lines` from scraping are junk text (for example a copyright footer for Amathus Beach Hotel); structured `hours` is null for those venues.
- "Sean Lynch" appeared on a poster the discovery work examined but is not in any data. Owner to supply the poster line or venue.

## Credit and licence notes
Map data: (c) Overture Maps Foundation including (c) OpenStreetMap contributors, ODbL. Keep the attribution in the app. Background photo was supplied by the owner.

## Tests
`tests/` are Playwright scripts written during the session: `t14` owner tools, `t16` show pages, `t17` pictures on listings, `t18` accounts, `t19` review author choice, `t20` claim warning and own-review block, `t21` and `t22` custom area. `t14` predates mandatory sign-in and stops at the claim step. They are checks, not a maintained suite; replace them with a proper test setup.
