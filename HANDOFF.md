# Handoff

Short version. The full per-feature notes (how each thing works, and the owner's decisions about it) are in **`docs/FEATURES.md`**: read the section for any feature you touch. The previous long HANDOFF is kept in `archive/HANDOFF-full-2026-12-12.md`.

## Product, in brief
A nightlife app for Cyprus: bars, acts (performers), shows and events, taxis, a map with open/closed lights and ratings, a heat map, verified-stay reviews, points, achievements, leaderboards, a points shop, Bar of the Month, owner dashboards with stats, and a beta Android app. Live at https://cyprusnights.com (GitHub Pages). Closed beta with invite codes since Dec 2026.

### Decisions already made (do not reopen)
- Places come in kinds (`KINDS` in src/js/01_map_data.js), each with its own light colour and an on/off chip on the map: bars; tavernas (blue, they count as bars, Bar of the Month included); restaurants and cafés (their own Restaurant of the Month); and other venues such as theatres and halls, which are there so shows can be linked to them (their light is on only on nights they have a show). Food was once removed, then brought back by the owner in Dec 2026 with Muse's discovery list. Any new kind needs its own light colour, map chip and a discovery round first.
- No Facebook scraping. Facebook tools exist but are hidden (`FB_TOOLS = false`) until the Meta setup is done.
- The most recently posted information wins. A verified owner's input overrides every other source, including cancelling a show.
- A show has an act tagged; anything without an act is an "event".
- Reviews only from verified stays (check in, then confirm 15+ minutes later, or automatic tracking in the app), within 7 days, editable for 7 days. You can't review what you own.
- Usernames only in public: we never read or store names or pictures from Google, Facebook or X.
- Members can't follow members; friends need an accepted request. Members follow bars and acts.
- Every suggested bar or act needs admin approval (Review page: red = needed for the map, yellow = helpful).
- Cancellation figures are owner-only. Paid Bar of the Month boosts are gone for good: 3 level-weighted votes per district per month. Bar and Restaurant of the Month and Year need votes from at least 3 different people. Leaderboard awards for places and acts count only what customers do and need at least 3 different customers that month (owner approved, 22 Dec 2026).
- The Hall of Fame is earned, never bought.
- Test profiles (TEST bars and acts) stay labelled as tests and never count in public awards.
- Sport is its own category: match showings live in the Sports tab (sorted by how many places show them), never in the Events list or calendar. See "Sports on TV" in docs/FEATURES.md.

## How to work on it
- **Source:** `src/app_head.html` (head, CSS, start of the script) + `src/js/NN_*.js` (all app code, one script split by theme and joined in number order; banner comments mark sections; search with `grep -n ... src/js/*`). `./build.sh` joins them into `public/index.html` (never edit that by hand) and must print `SYNTAX OK`. It also builds `public/night.html` (the shared night page) from `src/night.html`.
- **Checks:** `node tests/unit.mjs` takes a second and needs no browser or database (hours, time limits, website readers). `node tests/smoke.js` runs about 100 journeys against the real database with every write stubbed (FAKE_RPC / READ_RPC lists in `tests/harness.js`; a new write must be added there or the run fails). `ONLY=word node tests/smoke.js` runs just the checks whose name contains that word. `PART=1/4` runs a quarter of them, so four parts at the same time finish in about 2 minutes. In a test, press buttons with `tap(selector)` and wait for anything from the database with `until(...)`, not a fixed time: finding a button first and pressing it later can miss when the page redraws in between. GitHub's computers are far from the database, so before uploading new checks run them with `LAG=500` (slows every real answer down). The big public lists are read once and reused for ten minutes; `FRESH=1` reads them again. `node tests/walkthrough.js` screenshots the main pages as a guest, member and owner and lists tiny buttons, overflow and errors (output in `tests/out/`, not committed).
- **Upload:** the owner says "Upload". Push to `main`; `.github/workflows/pages.yml` rebuilds, runs the checks and only then publishes. Uploads that only change pictures, `*.md`, `docs/`, `archive/`, `muse/` or the privacy/terms/testers pages skip the checks (owner approved, 12 Dec 2026). What changed is measured against the version that's live, so code from a failed or stopped upload never goes live unchecked. Commit locally between uploads.
- **Database:** Supabase project `wisabofypanacfgxlcmf` (free plan, eu-central-1). Changes are applied as migrations and also saved in `supabase/migrations/NNN_name.sql` (next free number after the highest there; 245 as of 23 Dec 2026), in the same step: 145 to 155 were once applied without files and had to be recovered from `supabase_migrations.schema_migrations` (18 Dec 2026). Edge functions in `supabase/functions/`.
- **Owner dashboard and owner stats:** read `docs/OWNER_DASHBOARD.md` before changing them. It explains why each part is the way it is (every number is a button that opens its detail, the same number everywhere, Cyprus time with nights running 6am to 6am, owners never see who), with a checklist and a same-number check to run after any change.
- **Current structure of the database:** run the "Database structure snapshot" workflow (`.github/workflows/schema.yml`, also every Monday) and download its `schema` artifact; it is a schema-only `pg_dump` of `public`. Quicker than reading 120+ migration files.
- **Backups:** nightly encrypted backup with an automatic restore test (`.github/workflows/backup.yml`, see BACKUPS.md).
- **Android app:** `mobile/` (Capacitor, loads the live site). Permanent signing key is gitignored and kept by the owner. Newest APK is `public/app/cyprus-nights.apk` with `public/app/latest.json` (0.4 beta, 4.3 MB). Build: bump versionCode/versionName in `mobile/android/app/build.gradle`, `cd mobile/android && ./gradlew assembleRelease` (shrinking on), copy `app/build/outputs/apk/release/app-release.apk` there and update latest.json. `tools/release_apk.sh` would publish it as a GitHub Release instead (keeps the repo small), but cloud sessions are refused release creation (HTTP 403): the owner can run it from their own computer, or allow it. (`npx cap sync` needs Node 24+; skip it unless plugins changed.) See "Android app" in docs/FEATURES.md.
- **Old material:** `archive/` (discovery CSVs and scripts, the original seed, the fake-sign-in era tests). Not used by the app.

## Rules that matter
- Row-level security is the access-control layer; new powers go in security-definer functions with explicit checks. Never call is_admin() in a public read policy (signed-out visitors can't run it).
- **New tables start closed for writing** (migration 227). Owners and members change things through functions. If the app really must write straight into a table, add an explicit grant plus a row policy. A storage delete policy also needs a matching select policy, or it silently deletes nothing.
- No secrets in the repo (service-role key, keystore, Firebase service account, database and backup passwords). The publishable key in the client is fine.
- **Opening hours are stored Sunday first everywhere** (`venues.hours`, `taxis.hours`, `HRS` in the app: index 0 = Sunday). Muse's files run Monday to Sunday, so every tool converts them with `app_week()`. The trigger `hours_sunday_first` puts a week right if it disagrees with the written hours.
- **No code inside the page's HTML:** the page only runs its own script (a Content-Security-Policy in `src/app_head.html`; `build.sh` fills in the script's fingerprint). `onclick="…"` and similar never run, and the build stops if one is written. Use `data-…` buttons and the click handlers. Anything a person can type or send is printed through `esc()`, also inside `toolNote(title, text)`, which prints both as HTML.
- **A night runs until 6am Cyprus time.** `TODAY` in the app and `cy_night()` in the database are the night we're in; `nowIso()` and `cy_today()` are the calendar date. Deals, shows, plans, stamps and points all go by the night.
- **A start before 6am belongs to the evening before.** A party from 00:30 on 1 January is stored under 31 December. Print times with `timeTxt()` and sort with `evOrder`; the tools use `night(date, start)`.
- **Call every place what it is:** `kindWord()`, `kindLabel()` and `kindIcon()`, never just "bar". Never print a listing's raw `source` (use `srcTxt()`), and keep working notes out of `bio` and `descr`: visitors read them.
- **Two listings are only the same place if that's certain.** Branches of a chain, and places that share a phone, a building or a hotel, stay separate. Doubtful pairs go to Admin → Duplicates.
- **Signing out** is this device only and opens the app afresh. Anything new that's saved on the phone for one member goes in the `MINE` list (03_account.js). Never call `location.reload()` directly: `reloadApp()` stops the location watchers first.
- **Lists that can pass 1,000 rows** are read with `allRows()`, and anything a page has to fetch goes through `late()`, so it never says "Loading…" for ever.
- **Saving a profile:** the app sends `null` for what wasn't changed, and the database leaves it alone. Never fill a missing value with an empty one.
- The owner is not a developer: plain, friendly English, say when they must do something.

## Waiting on the owner
- Google Play developer account ($25) for internal testing; Apple later.
- Facebook and X sign-in apps (steps were given in chat; buttons appear by themselves once switched on in Supabase).
- Zoho email for hello@cyprusnights.com.
- Supabase Pro when monthly data sent passes about 70% of 5 GB.
