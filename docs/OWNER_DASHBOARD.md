# Owner dashboard: how it works and why

Written 17 December 2026 for dev note 26. Read this before you change the owner dashboard (`src/js/10_dashboard.js`), the stats code (`src/js/07_owner_stats.js`), or the database functions behind them (`owner_stats`, `owner_detail`, `my_insights`).

Every rule below says **why**. The reasons matter more than the code: most bad changes here look like improvements until you know what they break. If you need to break a rule, change it here too and write down the new reason.

## Checklist: before you finish any dashboard change

1. Every number is a button that opens a page explaining it (rule 2).
2. The number on a tile equals the big number at the top of its page, at 7, 30 and 90 days (rule 4). Run the SQL check under "Testing".
3. Nothing says **who**: no names, usernames, pictures, ages or member IDs on owner pages or in what `owner_detail` returns (rule 3).
4. Times are Cyprus time, and a night runs from 6am to 6am (rule 5).
5. Nothing shows "undefined", "NaN", "null" or "[object". Empty pages say what to do next, and failed lookups offer Try again (rule 6).
6. It works 390px wide with no sideways scrolling, and buttons are at least 44px tall (rule 8).
7. It works with a screen reader: real buttons, a heading on every page, tables behind charts, and nothing shown by colour alone (rule 7).
8. Test profiles say they're tests on every page (rule 9).
9. Tests are updated: the harness fake, the smoke check and the walkthrough pages. `public/privacy.html` is updated if owners can now see anything new about members.
10. `./build.sh` prints `SYNTAX OK`.

## What the owner asked for

Dev note 26 said: "When looking at the owners tools as the meeting bar that is an overwhelming wall of tools and info … the stats show basic stuff like check in in last 30 days but every one of them should be clickable buttons that open more info on that stat like when the check in where … as user friendly and as useful as possible … one of the most important parts to the whole app … more stats and info than any other platform offers."

**What was wrong before.** One long page held every tool (shows, booking requests, deals, profile editing, tags, taxis, posters, shop, awards, challenges) and every stat, all behind folds. Numbers were plain text you couldn't tap. On a busy night, an owner had to scroll past everything to find anything.

## Rule 1: three levels, each with one job

1. **Home** shows what's happening now and what needs doing, in this order:
   Tonight → Needs your attention → This week (4 numbers) → Your favourite stats → Your tools (one big button per area) → the tour.
   - **Why this order:** most urgent first. At 9pm an owner wants to know how tonight is going, then whether anything is waiting for them, then how the week went. Tools come last because owners who know what they want go straight to them. The tool buttons are big, and each one states its status in words ("2 waiting for your answer").
2. **An area** holds one kind of task.
   - Bars: Shows, Booking requests, Deals, Your stats, Regulars and rewards, Points and shop, Promote, Profile.
   - Acts: the same, without Deals or Regulars.
   - Taxis: Your stats and Profile only.
   - **Why:** a page that does one thing is easy to learn, and every tool is two taps from home.
3. **Stats** has the stats page (key numbers as tiles, then insights in five groups) and a page for every number and every insight.
   - **Why:** the owner asked for every number to open more detail. Putting the detail one level down keeps the stats page itself quick to scan.

**Where you are** is kept in four variables:
- `s.manage = "<view>:<id>"`: you are in this business's dashboard.
- `s.dp`: the area (`""` means home).
- `s.dst`: the stat page (`""` means the stats page itself).
- `s.stp`: the period, 7, 30 or 90 days.

**Rejected:**
- Tabs across the top: 8 tabs don't fit on a phone, and a scrolling tab bar hides some of them.
- Keeping one long page with folds: that was the problem.

## Rule 2: every number is a button, and every number's page follows one recipe

These are all real `<button>`s with `data-dst="<key>"`:
- tiles (`dTile`)
- tonight's numbers (`.dfact`)
- insight rows (`dRow`)
- favourite rows

Each opens `dashDetail()`, which uses `DETAIL[key]`, or the insight's own section if there is no builder.

**The recipe.** Keep this order, and copy it for any new page:
1. `dBig()`: the big number and what it counts. Below it, the trend against the same number of days before ("↑ 3 more than the 7 days before"), then up to 4 short facts.
2. `dayChart()`: one bar per day. Over 31 days it switches to one bar per week, so bars stay big enough to see. A sentence names the best day, and "Show as a table" opens the numbers as a table.
3. `busyGrid()`: night of the week × time of night, with the count written in every square.
4. `dRecs()`: the individual records, newest first, grouped by night, 30 at a time with "Show 30 more". Each line says when and what: the time, whether they stayed, for how long, a first visit, which show was on. It never says who.
5. `relRows()`: links to the insights that explain this number from another angle.
6. `dTip()` with `TIPS`: one thing the owner can do to improve this number, with a link to the area that does it.

**Why:**
- The owner asked to see the "when" and "where" behind each number.
- One recipe everywhere means owners learn it once.
- The tip turns a number into an action. That is what makes stats useful to a small business, not just interesting.

**Favourites.** The ☆ button on every stat page pins that stat to "Your favourite stats", on both the stats page and home.
- Favourites are saved on the account (`my_fav_stats` / `set_fav_stats`), so they follow the owner to another phone.
- They are shared across all of that owner's businesses, so a key may not exist for a given business. Skip it quietly, as `dFavHome` and `dashStats` do.
- Keys are saved on accounts, so **never rename a stat key**. If you must, map the old key to the new one in `DST_ALIAS`.

## Rule 3: when and what, never who

**What owners never see.** `owner_detail` returns no member IDs, usernames, names, pictures or ages. Rows carry only times, nights, show titles, deal titles and counts. The app never shows who either.
- **Never add:** a list of who is here, who checked in, who follows or who is going; a live "who's here" view; any way to contact a member from the dashboard.
- **Why:** members check in because they trust that the bar can't see who they are.

**Who can call it.** Only the owner, or an admin:
- `owner_detail` checks `can_manage_venue`, `can_manage_act` or `can_manage_taxi` first, and raises `not_owner` for anyone else.
- It is `security definer` because the rows behind it are protected by row-level security. Never loosen those policies instead (CLAUDE.md).

**Audience figures.** Age, gender and where people are from (the "Who your audience is" insight, from `audience_stats`) only appear for groups of at least 5 people who answered. Smaller groups are merged into "Smaller groups (fewer than 3 people each)". Don't lower these numbers.

**Visits that never count:**
- The owner's own visits: `_biz_give` skips the owner, except on test profiles.
- Held or banned accounts: their points go to `biz_points_held` instead.
- `owner_detail` counts from `biz_points`, so it gets both rules automatically. If you count from another table (`visits`, `follows`, `going`), apply them yourself.

**Cancellations.** Cancellation figures are owner-only. This is a HANDOFF decision; don't reopen it.

**Minute-level times.** Times are shown to the minute, because the owner asked for as much detail as possible. `privacy.html` says owners see "the time of each check-in, stay, follow and deal code used, but never who".
- **Trade-off:** in a quiet bar, a time to the minute can be matched to a face.
- If that ever becomes a concern, round the times to 15 minutes in the `recLi(cyParts(...).hm, ...)` calls in `10_dashboard.js`, and update `privacy.html`.
- Don't make that change unless the owner decides to.

## Rule 4: one number everywhere

A tile's number must equal the big number at the top of its page, and each of tonight's numbers must equal what its list shows. **Why:** owners stop trusting all the stats the moment two numbers disagree.

**How it's kept true:**
- `owner_detail` counts with the same tables and date rules as `owner_stats`:
  - `biz_points` with reason `checkin` for check-ins, `visit` for bars' verified stays, and `attend` for acts' verified stays, all by the `night` column.
  - The period starts at `cy_today() - days + 1`. The period before it starts `days` earlier still.
- Lists stop at 400 rows (plans and shows at 300), but totals are counted separately, so a long list never changes the big number. Pages say "Showing the latest 400" when there are more.
- Percentages are capped at 100% (`Math.min(stays, checkins)`). Stays and check-ins are separate records, so a few stays can have no counted check-in in the same period (for example, from before check-ins were counted). "110% of check-ins" would look broken.

**Mismatches already fixed.** Don't bring these back:
- **Plans:** the list had a 60-day limit and dropped taxi plans with no stops, while the tile counted every future plan (`owner_detail` v2). The plans page also now takes its big number from `total`, not from the length of the list (v3).
- **"Here now":** the Tonight number used every visit, while the "📍 Here now" tag in the check-ins list used app tracking only. An owner could see "2 people here now" and then find no tags (v3). There is now one rule, in both places: one of tonight's counted check-ins whose visit hasn't ended and either started in the last 2 hours or was seen by the phone app in the last 45 minutes.
- **Period starts:** follows, favourites, "going" and calendar adds compared their timestamps with the bare start date, which Postgres reads as midnight UTC (2am in Cyprus). So a follow at 1am on the first day showed on the chart but not in the total (migration 157). Compare timestamps with `(v_s0::timestamp at time zone 'Asia/Nicosia')`, never with the bare date.
- **Taxi "Recommended" tile:** it counts the same list its page shows (`TREC`).

**Run the SQL check under "Testing" before you finish.**

## Rule 5: Cyprus time, and a night runs 6am to 6am

- **Times are always Cyprus time** (`cyParts()`, Asia/Nicosia), whatever the phone's own time zone. **Why:** visiting owners and tourists keep their phones on home time, and the test browser runs in UTC.
- **A night runs from 6am to 6am,** so 1am on a Saturday is Friday night.
  - Database: `((now() at time zone 'Asia/Nicosia') - interval '6 hours')::date`.
  - App: `curNight()`.
  - Records are grouped by the night the database sends (`r.n`), never by the calendar date of their time.
- **Tonight uses the database's night.** The Tonight card uses the night that came back with the live numbers, so the numbers and the shows listed always describe the same night (`dTonight` passes `night` to `dShowRow`).
- **Headings** say "Tonight", "Last night" or the date (`nightTxt`).
- **Day boundaries:** "The last 7 days" means today and the 6 days before, in Cyprus. Any timestamp compared with a day boundary needs the Cyprus conversion (see rule 4).

## Rule 6: honest, clear numbers

- **"Busiest"** is only used when one slot beats every other slot (`busyGrid`'s `clear`). A tie isn't a winner.
- **Empty pages** say what's missing and, where possible, what to do. For example, "No shows in the next 7 nights" comes with an Add a show button.
- **Failed lookups** say "couldn't be loaded" and offer Try again. `data-dreload` clears that business's cached lookups and loads again.
- **Words owners might misread** are defined on the page where they appear: "Here now", "verified stay", "Regular", "kept their word".
- **Short history:** when a period starts before a number was first counted, the page says so ("Counted from 9 Dec", `STATS_FROM`).
- **Missing fields:** never show "undefined", "NaN" or "null". Guard every field that can be missing. For example, `bar_perks` gives owners fields that admins and the test harness don't get, and acts have no plans tile.

## Rule 7: accessible to everyone

- **Buttons and headings.** Every number and every area is a real `<button>`. Every page has a heading at the top, and moving between pages puts focus on it (`dashTo` focuses `#app h1`), so screen readers announce the new page.
- **Charts** are hidden from screen readers (`aria-hidden`) and repeated as a sentence ("Best day: …") and as a table ("Show as a table").
- **The busy grid** is a real table with row and column headers. Every square shows its number, and colour only helps spot the busy ones. Empty squares read as "0" to screen readers.
- **The 7/30/90 buttons** are a labelled group with `aria-pressed`.
- **The profile checklist** uses ✅ and ⬜ plus hidden "done" / "not done yet" text.
- **Areas that need attention** get a thicker border *and* say why in words.

## Rule 8: fits a phone

It's tested at 390px wide (an iPhone 13).
- **Tiles:** two per row, four from 560px wide.
- **Tonight's numbers:** a 2×2 grid.
- **The busy grid:** a fixed layout with wrapping headers, so it never scrolls sideways.
- **Period buttons:** "Last" followed by "7 days", "30 days" and "90 days", which fit on one line.
- **Button heights:** at least 44px everywhere. Tiles are 88px, area buttons 100px and file inputs 44px.

## Rule 9: who is looking

- **Test profiles** show "🧪 Test profile: everything here is test data." on every dashboard page (CLAUDE.md).
- **Admins** can open any dashboard.
  - They see "🛠 Admin tools" and "Needs the owner's attention".
  - Only the verified owner can spend the business's points (shop, challenges, thanking Regulars), and the page says so.
- **Only the owner** gets the tour and "Switch business".

## Rule 10: fast and calm

- **`cached()`** (`07_owner_stats.js`) handles every lookup:
  - Numbers already on screen stay there while they refresh in the background: every 2 minutes, or every minute for tonight's numbers.
  - A lookup that hangs is retried after 30 seconds.
  - An older answer can't overwrite a newer one (a token check).
  - **Why:** in testing, pages that flashed back to "Loading…" felt broken.
- **Home** asks for the key numbers only (`statModel(..., lite=true)`), not every insight.
- **One `owner_detail` call per page,** cached by business, page and period.
- **No chart library.** Our charts are simple bars, and a library would add weight on 4G and need its own accessibility work.
- **Counting happens in the database, not on the phone.** The phone can't see the rows (row-level security), and sending raw rows to phones would reveal who.

## Getting around

- **Opening and moving:**
  - `openBiz(kind, id, dp, dst)` opens a business's dashboard at an area or stat page, from anywhere in the app.
  - `dashTo(dp, dst)` moves within the dashboard.
  - `dashUp()` goes up one level (stat page → stats page → home). The Android back button calls it first (`09_extras.js`).
- **Button attributes:**
  - `data-dp`, `data-dst` and `data-days` move between pages.
  - `data-addopen` also opens the Add a show form.
  - `data-dmore` shows more records.
  - `data-dreload` is Try again.
- **Leaving the dashboard** (`data-go`, `data-back`, "See your public page") clears `s.manage`, `s.dp` and `s.dst`.
- **Scroll and refresh:** `pageKey()` includes `d/<area>/<stat>`, so every page keeps its own scroll position. Pull-to-refresh saves and restores your place (`01_map_data.js`).
- **Notifications open the right page** (`DASH_NOTE` in `04_admin.js`):
  - a new follower → the Followers page for the last 7 days
  - a business award → Points and shop
  - the weekly summary → home
- **Old tool names** (the tour, older buttons, notifications) go through `openTool(name)` and `TOOL_AREA`.

## Where each number comes from

| What | Lookup (cache) | Notes |
|---|---|---|
| Key numbers and most insights | `owner_stats(kind, target, days)` (`s.ost`) | Tiles, trends, when and what hour, sources, taps, deals, rank. No single file holds its current text (032, then patched by 081, 084 and 157): read the live function first. |
| Snapshot | `my_insights(kind, target)` (`s.ins`) | Next shows with going and calendar counts, plans count |
| Every stat page's records | `owner_detail(kind, id, what, days)` (`s.od`) | live, checkins, stays (acts), followers, going, deals, taps, plans. `156_owner_detail.sql` holds its current text |
| Audience | `audience_stats` (`s.aud`) | Groups of 5 or more only |
| Stay lengths | `stay_stats` (`s.stay`) | Automatic stays only |
| Where you sit in night plans | `biz_plan_stats` (`s.bps`) | First, middle or last stop |
| Extra insights | `owner_insights_plus` (`s.oip`) | Loyalty, flow, district comparison and more |
| Cancellations | `schedule_reliability` (`s.rel`) | Owner-only |
| Favourites | `my_fav_stats` / `set_fav_stats` | Saved on the account |
| Already in the app | `bizWeek`, `bizReqs`, `unreplied`, `HRS`, `DEALS`, `TREC`, reviews | No extra lookup |

## How to add a new number

1. **Database:** in a new migration, add it to `owner_stats`, with a `_prev` value for the trend. If its page needs individual records, add a `p_what` branch to `owner_detail`.
   - Count it exactly the same way in both (rule 4), and never return who (rule 3).
   - Save the migration file in `supabase/migrations/` with the next free number.
   - Update `156_owner_detail.sql` so it still holds the current text.
2. **Tile:** add `tile(key, …)` in `statModel` (`07_owner_stats.js`). For an insight instead, add `sec(key, …)` and put the key in `SEC_GROUP`.
3. **Page:** add `DETAIL[key]` in `10_dashboard.js`, following the recipe (rule 2).
   - Return `null` for kinds of business it doesn't apply to.
   - While the page's own lookup loads, show the tile's number, so the page doesn't start empty.
4. **Tip:** add one to `TIPS` that links to the area that improves the number.
5. **Home:** if it can show as a favourite on home without loading every insight, add its key to the list in `dFavHome`.
6. **Tests:**
   - Add a fake in `tests/harness.js`: in `ownerDetailFake` for `owner_detail`, or in `FAKE_RPC` for other lookups.
   - Extend the "Owner dashboard and stats" smoke check.
   - Add the page to the "owner stat" list in `tests/walkthrough.js`.
7. **Privacy:** if owners now see anything new about members, even just when and what, say so in `public/privacy.html` and update "Last updated".
8. Run the checklist at the top.

## How to add an area

1. In `dashAreas`, push `{k, icon, title, status, alert}`. The status must say something useful in words.
2. In `dashArea`, build its page. Reuse existing tools with `tab(key)` (the tools from `ownerCard`, `actOwnerCard` and `taxiOwnerCard`) or `foldCard`.
3. In `TOOL_AREA`, map any old tool names to it.
4. Tests: the smoke check asserts the order of areas (`shows,req,deals,stats,regs,points,promote,profile` for a bar). Add the area to the "owner area" pages in `tests/walkthrough.js`.

## Testing

**Smoke check.** `ONLY="Owner dashboard" node tests/smoke.js` covers:
- home and the tour
- areas and the stats page
- a stat page with its records
- favourites and the 30-day period
- going up a level
- that a visitor can't see any of it

The Facebook events check (`ONLY="Facebook"`) also opens the Profile area.

**Harness fakes.**
- `FAKE_RPC` entries in `tests/harness.js` can be functions of the request, so `owner_detail` can answer each page differently (`ownerDetailFake`).
- `cyDay()`, `hoursAgo()` and `perDay()` make fake times that follow the 6am rule in Cyprus time, even though the test browser runs in UTC.
- Keep the fakes consistent too. For example, `live.here` equals the number of rows tagged `here:true`.

**Walkthrough.** `node tests/walkthrough.js` screenshots every owner area and stat page, and lists small buttons and overflow.

**Walk every page.** For a bar, an act and a taxi, open home, every area, and every tile and insight key at 7 and 90 days. Fail on any of these:
- "undefined", "NaN", "null" or "[object"
- sideways scrolling
- console errors or blocked writes

The script used for dev note 26 was a scratch file. If you need it, rebuild it from `openPage` in `tests/harness.js`.

**Same-number check (rule 4).** In one `execute_sql` call:
1. Act as an admin: `select set_config('request.jwt.claims', '{"sub":"<an admin user id>","role":"authenticated"}', true);`
2. Compare `owner_stats` with `owner_detail` for every business with activity, at 7, 30 and 90 days. Every pair must match:

| owner_stats | owner_detail |
|---|---|
| `checkins` | checkins `total` |
| `stays` | checkins `stays` (bars) or stays `total` (acts) |
| `followers_new` | followers `new` |
| `followers_prev` | followers `prev` |
| `followers` | followers `total` |
| `favourites_new` | followers `fav_new` |
| `going` | going `total` |
| `going_prev` | going `prev` |
| `calendars` | going `cal` |
| `deal_used` | deals `used` |

Two more checks:
- `my_insights.plans` must equal plans `total`.
- The follower chart's daily counts must add up to `new`.

On 17 Dec 2026 all 51 combinations matched.

## Known limits and ideas

- **Stay length** is only known for automatic stays. A manual stay means "at least 30 minutes". See the stay-duration note in HANDOFF.
- **Followers "came"** counts any follower with a verified stay in the period, not only new followers. The page words it that way.
- **"Here now" for manual check-ins** is an estimate (the 2-hour rule). Only the phone app knows for sure when someone leaves.
- **Deal checkboxes** are 22px, but they sit inside full-width tappable labels, so they're easy to hit.
- **Ideas not built yet:**
  - comparing more numbers with similar bars in the same district (rank exists for views only)
  - a weekly "best and worst night" summary on home
  - exporting a month as a spreadsheet for the owner's accountant
