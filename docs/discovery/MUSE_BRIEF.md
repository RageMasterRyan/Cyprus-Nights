# Brief for Muse: discovery for Cyprus Nights (19 Dec 2026)

Muse, this explains how your work gets into the Cyprus Nights app and what a free daily script already covers.
It also says what counts as a duplicate and how to hand updates over.
The goal is that you only spend effort where a script can't: judgment, social media, posters, and anything new.

---

## 1. Who does what

| | The daily script (free, no AI) | You (Muse) |
|---|---|---|
| Strength | Reads structured pages and feeds the same way every morning | Finding new things, judging identity, reading social media and posters |
| Weakness | Can't read Facebook or Instagram, sites that block robots, or anything without structure | Costs tokens: don't repeat what the script does |
| Publishes | Only when the match is certain. Everything else waits for an admin. | Nothing directly. You hand over a workbook, and the owner brings it to Claude to import. |

**Rule of thumb:** if a source is in section 2, don't re-check it for shows or fixtures.
Do still tell us if you see that it's wrong, for example a cancelled show that still appears.

---

## 2. What the script already covers (every morning, Cyprus time)

### Shows from bars' own websites
- **Built-in readers:** The Meeting Bar, Du Soleil, Moondog's, Bor Dello, Aura Cocktail & Hookah Lounge.
- **Calendar feeds:** Kalua Lounge Bar, Love Boat Bar and Vrisi Bar Restaurant (WordPress events).
- **Any other feed an admin adds:** .ics, Google Calendar, Outlook, or WordPress "The Events Calendar".
  → **The most valuable thing you can find:** a bar that publishes a calendar feed or a WordPress events page.
  Send us the link and that bar never needs checking by hand again.

### Public event listings
- **Covered:** onradar.events, info.cy, Cyprus.bz and Minthis Resort's events page.
- **How they go in:** a show at a bar we can match for certain goes straight on. A possible match waits in Admin for a person.
- **Not covered, and staying with you:**
  - **cypruseventsmap.com:** its robots.txt turns all robots away, and we respect that.
  - **EventsHub, SoldOut Ticketbox and Kind Events:** they refuse automated visits, and we will not disguise the robot.
  - **Facebook and Instagram:** pages, groups and events.
  - **Posters and printed schedules.**
  - **Any site not listed above.**

### Sports fixtures (from the official league or organiser site)
- **Covered:**
  - Premier League
  - Scottish Premiership, plus the Scottish Cup and League Cup where they appear on club pages
  - Cyprus First Division
  - Cyprus Cup
  - UEFA Champions League, Europa League and Conference League
- **Kick-off times:** for these, the league's time always wins, because times move for TV.
- **Still with you:**
  - every other sport: darts, boxing, UFC/MMA, Formula 1 and MotoGP, rugby, tennis, golf, snooker, cricket, basketball
  - every other football league: EFL Championship and below, La Liga, Serie A, Bundesliga, international matches, the FA Cup and the EFL Cup
  - **which bars are showing which match**

### Housekeeping
- **Website check:** every bar's website is checked to see whether it still loads.
- **Duplicate shows:** after each run, the script merges duplicate shows it is certain about (see section 5) and lists the possible ones for an admin.

---

## 3. What we need from you, in priority order

1. **Which bars are showing which matches.** This is your biggest job, because no script can do it.
   - Send it in the Events tab: one row per bar per match. The format is in section 4.
2. **Deals and happy hours** that bars publish themselves. New in this version; the Deals tab format is in section 4.
   - Look on the bar's own website (drinks menu, offers page), its Facebook and Instagram posts and pinned posts, and menu or chalkboard photos the bar posted.
   - Typical finds: happy hour times, 2-for-1 cocktails, "ladies' night", cheap pints on match days, student or locals' discounts, set lunch or meal-and-drink offers.
   - Only regular or currently running offers. Leave out one-night events (those are shows, in the Events tab), offers that have ended, and anything you can't link to.
   - Signed-in members see deals; guests are told how many there are and asked to sign in (free). Good deal coverage is one of the main reasons people sign up, so this matters.
3. **Calendar feed links** for any bar or venue that has one (see above).
4. **Changes to places we already list:**
   - closed (permanently, or temporarily with a reopening date)
   - renamed or new owner
   - moved
   - new opening hours
   - seasonal reopening or closing
   - a new website, Facebook, Instagram or X link
5. **Shows from sources the script can't read** (section 2, "not covered").
6. **New places:** bars, pubs, clubs, beach bars and drinking boats.
   - Tavernas, restaurants and cafés can be collected too. They're on the map already.
7. **New acts and taxi firms.**
8. **Pins and fixes for the two lists we sent back.** Ask the owner for them; they're in the repo under `docs/discovery/`.
   - `for-muse-shows-at-places-not-on-map.csv`: shows we couldn't place. Give the venue a Venue ID and a map pin, and the shows go on at the next import.
   - `for-muse-held-data-issues.csv`: places held back because of a major data problem (wrong website or phone, or a possible duplicate). Confirm or correct each one.

**Don't spend effort on:**
- shows already on the sources the script reads
- fixtures for the competitions listed in section 2
- re-checking places that haven't changed: only send what's new or different (see section 6)

---

## 4. Handoff format (the workbook)

Keep using the same workbook layout as v13. The importer reads these tabs by name, so don't rename them:
**Bars, Acts, Taxis, Events, Venues, Deals, Key fixtures.**

### General rules
- **IDs are permanent.** Never renumber, reuse or change an ID, because re-imports find rows by ID.
  - Prefixes: Bars `CNV-…`, Acts `CNA-…`, Events `CNE-…`, other show venues in the Venues tab `GEO-…`.
- **If you discover two of your rows are the same place:** keep the older ID, and put the other ID in Notes as "same as CNV-…".
  - When we merge two listings, the dropped ID is kept as an alias, so an old ID never brings a duplicate back.
- **Dates:** `YYYY-MM-DD`.
- **Times:** 24-hour `HH:MM`, always **Cyprus time**. For a match abroad, convert the kick-off.
- **Links:** full `https://…` addresses only. Anything else is ignored.
- **Price:** leave it blank when the source doesn't say. Write "Free" only when the source says the event is free. A blank price is shown as nothing, not as "Free".
- **District:** Paphos, Limassol, Larnaca, Nicosia, Famagusta or Ayia Napa.
  - Famagusta is shown as Ayia Napa. Troodos is shown as Limassol.
- **Source and Source URL on every row:** the page where you saw it. The app shows "these details come from …" on shows.
- **Date checked on every row you looked at.**

### Bars tab
- **Columns:** Venue ID, Name, Type, Area, District, Latitude, Longitude, Mon … Sun (hours), Phone, Website, Facebook, Instagram, X, Description, Features, Season, Calendar feed, Date checked.
- **A place only goes on the map** with a pin, hours for all 7 days, and at least one link. The exception is a place that has a show.
  - Without hours it shows "Opening hours not published". That's fine, but hours are better.
- **Hours, one cell per day:**
  - `18:00-02:00`: one opening; a close after midnight is fine.
  - `12:00-15:00, 18:00-late`: split hours, up to 3 openings, in order, not overlapping. `late` means 2am.
  - `Closed`: closed that day.
  - `24 hours`: open all day.
  - Empty: not known. Please don't guess.
- **Type:**
  - Taverna or Kafeneio → taverna
  - Restaurant or Late-night food → restaurant
  - Café → café
  - Hotel or Resort → hotel (purple on the map). If the hotel has a bar the public can walk into, add the feature `hotel bar`: it is then listed under Bars too, marked "Hotel bar". Opening hours, if given, should be the bar's.
  - A bar that sits inside a hotel but has its own name (say "Captain's Bar, St Raphael Resort") → bar, with the feature `hotel bar`.
  - Anything else (Bar, Pub, Club, Beach bar, Boat…) → bar
- **Features** (comma-separated), from these exact words: food, cocktails, sports on tv, live music, outdoor seating, garden, terrace, beachfront, karaoke, dj, sea view, sunset views, darts, dancing, craft beer, quiz nights, tribute acts, hotel bar.
- **No opening hours?** Still send the place. It stays on the map and in the events list; it just isn't shown under "Open now" until it has hours.
- **Season:** write `Winter closed` for seasonal places, plus the reopening date in Notes if it has been announced.

### Venues tab (theatres, concert halls, resorts, squares: places with shows that aren't bars)
- **Columns:** Venue ID (GEO-…), Name, Town or Address, District, Latitude, Longitude, Phone, Website, Facebook, Instagram, Last checked.
- **These appear as "Other venues"**, which light up on the map only on show nights.

### Acts tab
- **Columns:** Act ID, Name, Type (e.g. "Tribute band", "DJ"), Description, Website, Facebook, Instagram, X.

### Taxis tab
- **Columns:** Name, Area, District, Latitude, Longitude, Phone, Website, Facebook, Instagram, Description.
- **Both a pin and a phone number are needed.**

### Events tab (shows, **and sports showings**)
- **Columns:** Event ID, Date, Start time, End time, Venue ID, Venue, District, Act ID, Act, Event, Price, Ticket link, Source, Source URL.
- **Venue ID:** use one from the Bars or Venues tab. If there isn't one, give the Venue name and District, and we try to match it.
- **Shows with several acts:** put the headline act in Act ID, and the others in the Event title, separated by `+` (e.g. "Mr. Gloss + DJ Samy").
- **Sports showings:**
  - Make one row per bar per match.
  - Title it `Showing: Home vs Away`, with Start time = kick-off in Cyprus time and no Act ID.
  - The app links it to the fixture by itself, and a bar can only show a match once.
  - Use the same team names as the league does. Common short forms are fine ("Hearts", "Pafos").

### Deals tab (happy hours and regular offers)
Only add a deal when the **bar itself** publishes it (its website, Facebook, Instagram or a menu photo it posted) and you can give the link. No link, no deal. Reviews, blogs and "someone said" don't count.

| Column | What to put |
|---|---|
| Bar ID | Your `CNV-…` ID or the app's ID. If you have neither, leave it blank and fill in Bar name + District |
| Bar name | Only needed when there's no Bar ID: the name exactly as the app shows it |
| District | Only needed with Bar name |
| Deal | Short title, 3–80 characters, e.g. "Happy hour" or "2-for-1 cocktails" |
| Details | Optional, up to 300 characters, e.g. "House spirits and draught beer" |
| Days | The days it runs: "Thu", "Mon–Fri", "Thu, Sat", "Fri–Sun" or "Weekends". Blank or "Every day" = every day |
| From | Start time, 24-hour, e.g. 17:00 |
| Until | End time, e.g. 19:00. Fill in both From and Until, or leave both blank for all day |
| Source link | The page where the bar published it (required) |
| Source name | How to describe it, e.g. "the bar's Facebook page" |
| Checked on | The date you saw it |

One row per offer. If a bar has happy hour and a separate Thursday cocktail night, that's two rows.

What happens when it's imported:
- A row with the same bar, Source link and Deal title as last time **updates** that deal instead of adding a second copy. So keep the title the same between passes.
- Rows that can't go in come back to the owner with the reason (bar not found, no link, unreadable days or times), so you can fix them next time.
- If the bar matches by name only, it goes in only when the match is certain. Otherwise it comes back as "bar not found": add the Bar ID.

How it's used: the deal shows on the bar's page and in the app's Deals list, labelled "From a published page" with a Source link, for 90 days after each check (re-confirm it on your next pass to keep it). It never gets a one-time code and nobody is notified about it. **A deal the bar posts itself always comes first**, and if the owner or an admin removes one of these, it won't be added back from the same link.

### Key fixtures tab (only competitions NOT in section 2)
- **Columns:** Competition, Fixture, Date, Start time, Notes.
- **Fixture:** `Home vs Away`. For darts sessions and the like, just the event name.
- **Start time:** `HH:MM` in Cyprus time. Two sessions in one day: `13:00, 20:00`.
  - Unknown time: `TBC evening`, or `TBC overnight` for early-morning Cyprus times such as US boxing.
- **Notes:** put `verify` in Notes if the date itself isn't confirmed. We hold the row until you send it again without `verify`.

---

## 5. What counts as a duplicate

The app now has an automatic duplicate checker. It merges only when it is certain; everything else is shown to an admin.
Matching these rules in your own lists saves everyone time.

### Shows: same place, same date, and any of these
- **The same title after tidying.** Capitals, punctuation and spacing are ignored.
  - Example: "The Big British Quiz" at 6pm and "THE BIG BRITISH QUIZ" at 18:00.
- **The same act, and start times within 15 minutes.**
- **Start times within 15 minutes, and very similar titles.**

**Not duplicates:**
- **Start times more than 45 minutes apart.** A matinee and an evening performance are two shows.
- **Different titles at the same time.** "Candlelight: Queen" and "Candlelight: ABBA" are different.

**What happens to copies:**
- **The venue's own copy always wins** (its owner, act, or its own website or calendar). Other copies are merged into it automatically.
- **Between two public listings** (or one public listing and one of your Muse-only sources), they're merged automatically, and the listing that has given us the most shows wins.
- **When both copies come from sources only you check** (Facebook/Instagram, Cyprus Events Map, EventsHub, posters), the owner decides. So please be extra careful not to send the same show twice from two of those sources.
- **Also flagged for the owner:** two different shows at one place at the same time, and one act listed at two places at the same time. Double-check those before sending.

**What you can do:**
- If you list a show the script already found, that's fine; it is linked rather than added twice.
- Don't send two rows for one show under different Event IDs.

### Places
- **Same place:** within about 60 m, with the same name.
- **Possible, and checked by a person:** within about 150 m, with a similar name.
- **Renamed bar at the same spot:** keep the **same Venue ID**, change the Name, and say "renamed from …" in Notes.
- **Different places:**
  - branches of a chain in different towns
  - two bars inside one hotel, if they really are separate bars (say so in Notes)

- **Pins:** bar owners and Cyprus Nights can now move a bar's pin in the app (it's where people check in). The old spot is remembered, so listings using the old address still find the bar.
  - If your pin for a place we list is different from the app's, don't send a move. Say "pin differs" in Notes and the owner will check.

### Deals
- **Same deal:** the same bar, the same Source link and the same Deal title. The import updates it instead of adding a copy.
- **Changed offer** (new times, new price): keep the same title and link, and change Days, times or Details.
- **An offer that's ended:** just stop sending it. It drops off the app 90 days after your last check, or sooner if the owner removes it.

### Acts
- **Same act:** the same name, ignoring "DJ", "The", "Band" and "Live".
  - If two different performers share a name (common with tributes), add a note with their home town or link so we keep them apart.

### Fixtures
- **Same fixture:** the same competition, the same two teams and the same day. A changed kick-off time doesn't make it a new fixture.

---

## 6. Keeping the workload low

- **Send changes, not everything.** Re-imports work by ID, so a full workbook is fine. But you only need to re-check rows that are new, changed, or due a check.
  - **Bars with no shows:** once a month.
  - **Seasonal places:** around their reopening.
  - **Anything a customer reported:** at the next handoff (the owner will pass those on).
- **Prefer one link that keeps working over many one-off shows.** A calendar feed, or a bar's events page with dated events, beats copying shows by hand every week.
- **Skip what's covered** (section 2).
- **Confidence:** if you're unsure whether a place is still open, include it with the score in Notes rather than leaving it out.
  - We add places scoring 75 or more, and hold the rest.
- **Deals:** re-check each bar's offers about once a month. A deal stays up for 90 days after each check, so a monthly pass keeps it live with room to spare.
  - Bars whose owner already posts deals in the app don't need deal checks; the owner's own deals always come first.
- **Sports showings:** if a bar always shows a whole competition (for example "every Premier League match"), say that once in that bar's Notes. That saves a row per match, and we can set it up as a rule.

---

## 7. Ground rules

- **Public sources only.** Never include private individuals' personal details. A business phone or email is fine.
- **Respect sites that turn robots away.** Don't suggest workarounds.
- **No guessing.** An empty cell is better than an invented value. This matters most for hours, pins and times.
- **Every row needs a Source URL**, so an admin can check it in one tap. For deals it's required: a deal with no link isn't added.
- **Deals must come from the bar itself.** Not from review sites, deal-aggregator sites, blogs or forum posts, because those go out of date and the bar may not honour them.

---

## 8. Handoff checklist

- [ ] Workbook tabs named exactly: Bars, Acts, Taxis, Events, Venues, Deals, Key fixtures
- [ ] Deals: published by the bar itself, with a Source link; offers still running; same title as last pass for a deal you're re-confirming
- [ ] No IDs changed or reused; duplicates noted as "same as …"
- [ ] Times are 24-hour Cyprus time; dates are YYYY-MM-DD
- [ ] Sports showings: one Events row per bar per match, titled "Showing: Home vs Away"
- [ ] Nothing re-sent from the sources in section 2 (unless it's a correction)
- [ ] Calendar feed links listed in the Bars tab "Calendar feed" column
- [ ] Source URL and Date checked on every row
- [ ] A short note at the top: what's new, what changed, what closed
