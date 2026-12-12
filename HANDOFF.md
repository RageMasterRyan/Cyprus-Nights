# Handoff

Short version. The full per-feature notes (how each thing works, and the owner's decisions about it) are in **`docs/FEATURES.md`**: read the section for any feature you touch. The previous long HANDOFF is kept in `archive/HANDOFF-full-2026-12-12.md`.

## Product, in brief
A nightlife app for Cyprus: bars, acts (performers), shows and events, taxis, a map with open/closed lights and ratings, a heat map, verified-stay reviews, points, achievements, leaderboards, a points shop, Bar of the Month, owner dashboards with stats, and a beta Android app. Live at https://cyprusnights.com (GitHub Pages). Closed beta with invite codes since Dec 2026.

### Decisions already made (do not reopen)
- Bars, acts and taxis only. Food was tried and **removed at the owner's request**; adding it (or other industries) later needs its own light colour, map filter buttons, a leaderboard and a discovery round (see the note at the end of docs/FEATURES.md).
- No Facebook scraping. Facebook tools exist but are hidden (`FB_TOOLS = false`) until the Meta setup is done.
- The most recently posted information wins. A verified owner's input overrides every other source, including cancelling a show.
- A show has an act tagged; anything without an act is an "event".
- Reviews only from verified stays (check in, then confirm 30+ minutes later, or automatic tracking in the app), within 7 days, editable for 7 days. You can't review what you own.
- Usernames only in public: we never read or store names or pictures from Google, Facebook or X.
- Members can't follow members; friends need an accepted request. Members follow bars and acts.
- Every suggested bar or act needs admin approval (Review page: red = needed for the map, yellow = helpful).
- Cancellation figures are owner-only. Paid Bar of the Month boosts are gone for good: 3 level-weighted votes per district per month.
- The Hall of Fame is earned, never bought.
- Test profiles (TEST bars and acts) stay labelled as tests and never count in public awards.

## How to work on it
- **Source:** `src/app_head.html` (head, CSS, start of the script) + `src/js/NN_*.js` (all app code, one script split by theme and joined in number order; banner comments mark sections; search with `grep -n ... src/js/*`). `./build.sh` joins them into `public/index.html` (never edit that by hand) and must print `SYNTAX OK`.
- **Checks:** `node tests/smoke.js` runs about 50 journeys against the real database with every write stubbed (FAKE_RPC / READ_RPC lists in the file; a new write must be added there or the run fails). `ONLY=word node tests/smoke.js` runs just the checks whose name contains that word. `node tests/walkthrough.js` screenshots the main pages as a guest, member and owner and lists tiny buttons, overflow and errors (output in `tests/out/`, not committed).
- **Upload:** the owner says "Upload". Push to `main`; `.github/workflows/pages.yml` rebuilds, runs the checks and only then publishes. Uploads that only change pictures, `*.md`, `docs/`, `archive/` or the privacy/terms/testers pages skip the checks (owner approved, 12 Dec 2026). Commit locally between uploads.
- **Database:** Supabase project `wisabofypanacfgxlcmf` (free plan, eu-central-1). Changes are applied as migrations and also saved in `supabase/migrations/NNN_name.sql` (next free number after the highest there). Edge functions in `supabase/functions/`.
- **Current structure of the database:** run the "Database structure snapshot" workflow (`.github/workflows/schema.yml`, also every Monday) and download its `schema` artifact; it is a schema-only `pg_dump` of `public`. Quicker than reading 120+ migration files.
- **Backups:** nightly encrypted backup with an automatic restore test (`.github/workflows/backup.yml`, see BACKUPS.md).
- **Android app:** `mobile/` (Capacitor, loads the live site). Permanent signing key is gitignored and kept by the owner. Newest APK is `public/app/cyprus-nights.apk` with `public/app/latest.json`. See "Android app" in docs/FEATURES.md.
- **Old material:** `archive/` (discovery CSVs and scripts, the original seed, the fake-sign-in era tests). Not used by the app.

## Rules that matter
- Row-level security is the access-control layer; new powers go in security-definer functions with explicit checks. Never call is_admin() in a public read policy (signed-out visitors can't run it).
- No secrets in the repo (service-role key, keystore, Firebase service account, database and backup passwords). The publishable key in the client is fine.
- The owner is not a developer: plain, friendly English, say when they must do something.

## Waiting on the owner
- Google Play developer account ($25) for internal testing; Apple later.
- Facebook and X sign-in apps (steps were given in chat; buttons appear by themselves once switched on in Supabase).
- Zoho email for hello@cyprusnights.com.
- Supabase Pro when monthly data sent passes about 70% of 5 GB.
