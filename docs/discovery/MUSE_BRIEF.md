# Brief for Muse: the two Cyprus Nights checks (version 4, 2 Jan 2027)

Muse, this replaces the earlier brief and the single big sweep you have been doing.
From now on there are **two separate checks**, each with its own file:

| | **Daily discovery** | **Weekly health check** |
|---|---|---|
| What it finds | New and changed **shows, sports showings, fixtures and deals**, and the **places we're missing** | Whether every place already on the map is **still right**: open or closed, hours, pin, type, tags, links |
| How often | Every day | Every venue once a week (in one run or split over the week) |
| Looks at | The next 60 days | The full venue list in `venues.json` |
| File | `daily-YYYY-MM-DD.json` | `health-YYYY-MM-DD.json` |

Both files are read by a **script, not an AI**. That is the point of this brief: everything you send must be in the exact format below,
so the app can use it on its own. Anything the script can't read is sent back to you with the reason, not guessed at.

---

## 0. Before every run: read these first

Everything you need is in the GitHub repository `RageMasterRyan/Cyprus-Nights`, on the `main` branch:

1. **`muse/README_FOR_MUSE.md`**: start here. Claude's feedback on your last files, notes, and anything to change. Read it at the start of **every** run, daily and weekly, and follow it.
2. **This brief** (`docs/discovery/MUSE_BRIEF.md`): the rules. When the rules change, this file is changed, so read it again whenever the README says it has been updated.
3. **The app files** in `muse/app/` (`venues.json`, `events.json`, `deals.json`, `fixtures.json`, `acts.json`): what the app already has, written again every evening and right after each of your files. `made` at the top says when (in UTC).
   You check against them so you never send something twice. Always use the latest copy, and copy its `made` value into your file's `app_files_made`.
   Two more files there are **lists of things to look for** in the daily check: `quiet_places.json` and `missing_places.json` (section 4). If one isn't there, skip that step.
4. **The examples** in `docs/discovery/examples/`: one daily and one health file that pass the checker. Copy their shape.
5. **Your last result file** in `muse/results/<run_id>.json`, when there is one: which of your rows went in, and which came back and why.
   Fix the rows that came back and resend them **with the same IDs**.

Read these files only. Don't change anything in the repository unless section 6 says you may.

## 1. Upload the file yourself

**Uploads are switched on (20 Dec 2026).** At the end of each run, upload your file to the `muse-data` branch, named as in section 6.
It is checked and imported automatically within minutes, with no Claude involved, and the answer appears in `muse/results/<run_id>.json` on `main`.
Read that answer and do its `next_action`. Claude still reads the results now and then and puts feedback in the README.

---

## 2. What the app's own script already covers (don't spend effort here)

Every morning at about 07:40 Cyprus time a free script reads these, and the listing sites again at about 16:30. **Don't send shows or fixtures from them.**
Do send a correction if you see one is wrong, for example a cancelled show that still appears.

- **Shows from bars' own websites:** The Meeting Bar (its programme for the whole year, so its 2027 dates too), Du Soleil, Moondog's, Bor Dello, Aura Cocktail & Hookah Lounge.
- **Calendar feeds:** Kalua Lounge Bar, Love Boat Bar, Vrisi Bar Restaurant, plus any feed an admin adds (.ics, Google Calendar, Outlook, WordPress "The Events Calendar").
  **The most valuable thing you can find is a bar's calendar feed.** Send it (health check, `calendar_feed`) and that bar never needs checking by hand again.
- **Public event listings:** onradar.events, info.cy, Cyprus.bz, Lima Events (lima.events), LetsGo Cyprus (events.letsgo.cy), Minthis Resort's events page.
- **Acts' own websites:** only the Cyprus Symphony Orchestra's (cyso.org.cy). The others are yours, once a week (section 4).
  A show it finds at a place we don't have is kept aside. It goes on by itself as soon as you tell us what the place is (`listing_places`, section 4), so **never send those shows yourself**.
- **Fixtures, from the official league sites:** Premier League, Scottish Premiership, Scottish Cup, Scottish League Cup, Cyprus First Division, Cyprus Cup,
  UEFA Champions League, Europa League and Conference League. The checker turns away fixtures for these.
- **Websites:** every bar's website is checked to see whether it still loads.

**Still yours, because no script can do it:** Facebook and Instagram; cypruseventsmap.com, EventsHub, SoldOut Ticketbox and Kind Events
(they turn robots away, and we respect that); posters and menu photos; every other sport and league; and above all **which bars are showing which match**.

**The Pear (thepearcyprus.com) and EventOr (eventor.com.cy) ask people not to copy their listings.** Use them only as a hint that something is on.
Then find it on the venue's, the performer's or the ticket seller's own page, take the details from there, and link that page.

---

## 3. Rules for both files

- **JSON only**, UTF-8, one file per run. A single JSON object exactly as in the examples (`docs/discovery/examples/`).
- **Leave a field out when you don't know it.** Don't guess, and don't write "unknown" or "TBC" into a field. An empty answer is better than an invented one, most of all for hours, pins and times.
- **IDs are permanent.** A new ID is the prefix plus 8 capital hex characters, made up at random once and never changed or reused:
  `CNV-` place, `CNA-` act, `CNE-` show or showing, `CND-` deal, `CNF-` fixture. Example: `CNE-4EF9DB3F`.
  - Anything already in the app is referred to by **the app's ID from the app files** (`venue_id`, `act_id`, `app_event_id`, `app_deal_id`, `fixture_id`), never by name.
  - Your older IDs (`CNV-…`, `CN-…`, `GEO-…`, `NOPIN-…`) still work wherever a `venue_id` is asked for, but the app's `venue_id` is preferred.
- **Dates** `YYYY-MM-DD`. **Times** 24-hour `HH:MM`, always **Cyprus time** (convert kick-offs abroad).
  - **A night runs until 6am.** A show that starts between midnight and 05:59 gets the date of **the evening before**: a party that opens at 00:30 on 1 January is `"date": "2026-12-31", "start": "00:30"`.
    The app then shows it on New Year's Eve as "00:30 (after midnight)". With 1 January as its date, people would look for it a night late.
- **Names, titles, descriptions and details are shown to visitors word for word.** No notes to us in them ("to be checked", "hours not confirmed", "per their Facebook", "Muse list"): leave the field out instead, or use `skipped`.
  A new line in a text is a real line break in the JSON, never a visible `\n`.
- **Links:** full `https://…` addresses.
- **Districts:** `Paphos`, `Limassol`, `Larnaca`, `Nicosia`, `Famagusta`, `Ayia Napa`. Troodos counts as Limassol. North Cyprus isn't covered: leave it out.
- **Every row has a source link and a `checked` date.** For shows and showings, say what kind of source it is in `source_kind`:
  `venue_site`, `venue_social`, `venue_feed`, `act_site`, `act_social`, `listing_site`, `ticket_site`, `poster`, `league_site`, `other`.
  This matters: when two copies of a show disagree, the venue's own copy always wins.
  Use `listing_site` for event listing sites (onradar, kids.cy, Kind Events and the like), `ticket_site` for ticket sellers,
  and `other` for posts by members of the public, such as Facebook group posts.
- **Public sources only.** No private individuals' details (a business phone or email is fine). Don't suggest ways round sites that turn robots away.
- **Owner-managed places** (`owner_managed: true` in `venues.json`): the owner keeps these up to date. Report their status in the health check, but don't send changes or deals for them. They'd only go to the owner as suggestions.

### Place types, tags and opening hours (used in both files)
- **`kind`:** `bar` (bars, pubs, clubs, beach bars, boats, hotel bars), `taverna` (tavernas, kafeneia),
  `restaurant` (also grill houses, kebab and souvlaki shops, takeaways with tables), `cafe` (also bakeries and snack bars with tables),
  `event_venue` (theatres, halls, squares, resorts: places with shows that aren't somewhere you'd go for a drink).
  - A hotel whose bar the public can walk into is a `bar` with the tag `hotel_bar`.
  - A winery people can visit is a `bar` with the tag `winery`. The app calls it a winery.
  - Not places to go out, so don't send them: shops and off-licences, kiosks, mobile catering, poker clubs, play areas and discos for children, company offices, factories, brands and products.
  - One entry is one place. Don't send "Bar A / Bar B / Bar C etc", a tour's list of stops or a party that moves around as a place: send the show at each real place instead.
  - The owner took 18 entries like these off the app on 23 December 2026. Don't send them again.
- **Tags**, only these words: `cocktails`, `craft_beer`, `dancing`, `dj`, `food`, `hotel_bar`, `karaoke`, `live_music`, `outdoor`, `pool_darts`, `quiz`, `sea_view`, `sports`, `winery`.
- **Hours** are an object with all seven days, `mon` to `sun`. Each day is one of:
  - `"18:00-02:00"`: one opening (closing after midnight is fine)
  - `"12:00-15:00, 18:00-23:00"`: split hours, up to 3 openings, in order, not overlapping
  - `"Closed"`, or `"24 hours"`
  - If you don't know every day, leave `hours` out completely.

---

## 4. The daily discovery file

**Goal:** everything new or changed in the next 60 days that the script in section 2 can't see. **Only what is new or different.**
Check what's already in `events.json`, `deals.json` and `fixtures.json` first, and don't resend it.

**Priority order:**
1. **Which bars are showing which match** (`showings`): your biggest job, because nothing else can do it.
2. **Deals and happy hours** published by the bar itself (`deals`).
3. **Shows from sources the script can't read** (`events`): Facebook, Instagram, posters, blocked listing sites. **Start with the places in `quiet_places.json`** (below).
4. **Places we're missing** (`listing_places`): the first 15 or so in `missing_places.json` (below). One answer often brings back several shows at once.
5. **Fixtures** for competitions not in section 2 (`fixtures`): darts, boxing, UFC/MMA, F1, MotoGP, rugby, tennis, golf, snooker, cricket, other football.
6. **Changes and cancellations** to shows and deals the app already has.
7. **New places and acts**, but only when a show, showing, deal or `listing_places` row needs them. Other new places wait for the health check (section 5).

### `quiet_places.json`: about 20 places to look at today
These usually have live music, a DJ, karaoke, a quiz or dancing, but the app has **nothing there for the next two weeks**. The list is new every day, and each place comes round every 4 to 12 days, so you only need to do today's.
- Open the pages in `look_at` and look for what's announced for the next two weeks. `usually` says what to expect, and `last_show` and `last_title` what we last knew.
- Found something? Send it in `events`. Nothing announced? There's nothing to send.
- **A weekly night** ("live music every Friday") counts when the place itself said so in the last 60 days, or its own page still says it now. Send one row for each date in the next 14 days. Never guess that an old night goes on.

### Once a week: acts' own websites (Monday's daily check)
No script reads these, because most acts put their dates in a poster. **Every Monday, open the own website of every act in `acts.json` that has one** (a link that isn't Facebook, Instagram, TikTok, YouTube, Spotify, SoundCloud, Bandcamp or X). About a dozen acts do today.
- Look at the front page and any page called Shows, Gigs, Dates, Tour, Events or Calendar. **Read the posters and pictures too.**
- **Cyprus dates only**, for the next 60 days. Check `events.json` first: most will be there already. Send a new one in `events` with `source_kind: "act_site"`, the act's ID in `act_ids`, and the page as `source_url`. If the act's page disagrees with the app about the day, time or place, send a `change`.
- **Look at the year.** If a page or poster doesn't give one, and nothing else shows it's current, leave it out.
- **Away on tour?** Don't send dates abroad. Add one `skipped` row: `{"what": "<act> is away <from> to <to>", "why": "tour dates abroad on their own website", "source_url": "…"}`. If you find a Cyprus show for that act in those weeks, check it on a second page before you send it.
- A website that no longer loads, or belongs to someone else now: one `skipped` row as well.
- If Monday's check didn't run, do this in the next daily check.

### Top of the file
```json
{
  "format": "cyprus-nights-daily",
  "version": 1,
  "run_id": "daily-2026-12-20",
  "run_date": "2026-12-20",
  "app_files_made": "<the made value from venues.json>",
  "window": {"from": "2026-12-20", "to": "2027-02-17"},
  "summary": "One line for the owner: what's new, what changed, what was cancelled.",
  "new_places": [], "new_acts": [], "fixtures": [], "events": [], "showings": [], "showing_rules": [], "deals": [],
  "listing_places": [], "skipped": []
}
```
Leave out any list you have nothing for. `skipped` is for the owner only, and the script ignores it: things you found but couldn't send (no pin, no source), each as `{"what", "why", "source_url"}`.

### `events`: shows (one row per show; not sports, which go in `showings`)
| Field | |
|---|---|
| `id` | New `CNE-` ID (for `add`); for `change`, your ID if you have one |
| `action` | `add` a new show, `change` one the app has, `cancel` one the app has |
| `app_event_id` | For `change` and `cancel`: the show's ID from `events.json` |
| `venue_id` | From `venues.json`, or a `CNV-` ID from this file's `new_places` |
| `date`, `start`, `end` | `start` required (HH:MM); `end` optional. After midnight: the date of the evening before (section 3) |
| `title` | 3–120 characters. Several acts: "Mr. Gloss + DJ Samy". Leave the date, the time and the place's name out: the app shows those next to it |
| `type` | `live_music`, `dj`, `quiz`, `karaoke`, `comedy`, `dancing`, `theatre`, `games`, `market`, `other` |
| `act_ids` | The performers, headline act first: from `acts.json` or this file's `new_acts`. **If the title names an act, its ID belongs here**: without it the show isn't on the act's page |
| `price` | `"€10"`, `"€5-10"`, `"Free"` only if the source says free; leave out if unknown |
| `ticket_url` | Optional |
| `source_url`, `source_kind`, `source_name`, `checked` | Required (`source_name` optional), e.g. "the bar's Facebook page" |

A `cancel` row needs only `action`, `app_event_id`, `source_url` and `checked`. A `change` row is the whole show as it is now.

**Not shows, so leave them out:** children's holiday schools and camps, courses and regular classes, conferences, ceremonies and other events the public can't just go to. A family show, a fair or a market is fine.

### `showings`: a bar showing a match (one row per bar per match)
| Field | |
|---|---|
| `id` | New `CNE-` ID |
| `action` | `add` or `cancel` |
| `venue_id` | The bar |
| `fixture_id` | From `fixtures.json`, or a `CNF-` ID from this file's `fixtures`. If the match isn't in either, add it to `fixtures` first (unless its competition is in section 2: then it will appear in `fixtures.json` within a day, so send the showing tomorrow) |
| `source_url`, `source_kind`, `checked` | The bar's post or page saying it's showing the match |

**Bars that show everything:** if a bar says it shows every match of a competition ("all Premier League games live"), send one `showing_rules` row
`{"venue_id", "competition", "source_url", "source_kind", "checked"}` instead of a row per match. Send it again in later runs only if it changes.
- `competition` must be written **exactly** as in `fixtures.json` (e.g. `Premier League`, `Cyprus First Division`), one row per competition.
  Use `"*"` only when the bar says it shows every live sport.
- `source_kind` must be `venue_site` or `venue_social`: only the bar itself can promise what it always shows. A directory or review site isn't enough.
- What the app does with a rule: every morning it lists the bar as showing each match of that competition in the next 14 days, but only when the bar is open at kick-off (or the time isn't known yet), isn't on a closure, and hasn't already got that match.
  If the bar or an admin takes one match off, it stays off.
- **To stop a rule** (the bar says it no longer shows that league), send the same row with `"active": false`. The app takes back the matches it added; people who said they're going see them as cancelled.
- **The bar's own choice wins.** Bars whose owner manages them in the app (`owner_managed: true` in `venues.json`) choose for themselves: leave them out, the check rejects those rows.
  If an owner or admin has already switched a rule on or off, your row for it is left alone (counted as `rules_owner_decided` in your results).

### `fixtures`: only competitions not in section 2
`id` (new `CNF-`), `sport` (`football`, `darts`, `boxing`, `mma`, `rugby`, `motorsport`, `basketball`, `tennis`, `golf`, `cricket`, `snooker`, `other`),
`competition`, `home` + `away` (team sports) **or** `title` (darts sessions, fight nights, races), `date`, `start` (Cyprus time; leave out if not announced),
`status` (`scheduled`, `postponed`, `cancelled`), `source_url` (the organiser's own page), `checked`.

### `deals`: happy hours and regular offers published by the bar itself
| Field | |
|---|---|
| `id` | New `CND-` ID (for `add`) |
| `action` | `add`, `change` (one in `deals.json`), `end` (an offer that has stopped) |
| `app_deal_id` | For `change` and `end`, from `deals.json`. Never for deals with `posted_by: owner` (those show their days and times but not their text) |
| `venue_id` | The bar |
| `title` | 3–80 characters, e.g. "Happy hour". Keep it the same between runs |
| `details` | Optional, up to 300 characters |
| `days` | `"daily"` or a list from `sun`, `mon`, `tue`, `wed`, `thu`, `fri`, `sat` |
| `from`, `until` | Both HH:MM, or both left out for all day |
| `source_url`, `source_kind`, `source_name`, `checked` | `source_kind` must be `venue_site` or `venue_social`. No reviews, blogs or deal sites |

One row per offer. Only regular or running offers; one-night events are shows. A deal stays up for 90 days after each check, so re-confirm it about monthly (as a `change` with the same values and a new `checked` date).

### `listing_places`: what the missing places are
`missing_places.json` holds the places our script met on listing sites and didn't know, so their shows were turned down. The likeliest venues come first.
Find out what each one is, and send **one row per place, with exactly one answer**:

| Field | |
|---|---|
| `place` | Copied exactly from `place` in `missing_places.json` |
| `venue_id` | **It's this place.** From `venues.json`, or the `CNV-` ID of a place you add in this file's `new_places` |
| `reason` | **It doesn't belong in the app**, and why, in 5–200 characters ("A private house, hired for one party"). The owner can read it |
| `cannot_tell` | `true` when you looked and couldn't find out. You won't be asked about it again for 30 days. You may add a `reason` |

- **What helps you in the file:** `also` (other ways listings write the same place), `town`, `lat` and `lng` (the listing's pin, which can be wrong), `titles` and `links` (what's on there), and
  `ours` (places on our map right at that pin, or with a name like it). Check `ours` first: it may simply be another name for one of them.
- **It isn't on our map and people can go there:** add it in `new_places` with a real pin, and use that ID here. Theatres, halls and squares where shows are held are `event_venue`.
- **`only_an_address: true`:** open the listing and find out who is at that address. If nobody is, give the `reason`.
- **What happens then:** the app brings back the shows it turned down there straight away, and remembers your answer for every listing from now on. Your result shows it as `shows_brought_back`. **Don't send those shows yourself.**
- **"The listing's pin is … km from …"** or another town, and the row comes back: that's probably not the same place. If you're sure it is and the listing is wrong, send the row again with `"pin_wrong": true`.
- Places where 20 or more shows were turned down are waiting for the owner. You can still say which place it is, but only the owner can refuse it; your `reason` is shown to them.

### `new_places` and `new_acts` (only when a row above needs them)
- **Place:** `id` (new `CNV-`), `name`, `kind`, `district`, `area`, `lat`, `lng` (required: a real pin), `hours` (optional, all 7 days),
  `phone`, `links` (`{"website", "facebook", "instagram", "x", "calendar_feed"}`), `tags`, `description`, `confidence` (75–100; don't send below 75), `sources`, `checked`.
  - **Look for it in `venues.json` first**, by name (also spelled a little differently, in Greek, or shorter: "MAZE" and "Maze Venue"), phone number, website, and Facebook or Instagram page. Most "new" places are there already.
  - `name` is what the place calls itself, never its address. If all you have is an address, find out who is there; if you can't, put the show in `skipped`.
  - `lat`, `lng` must be the place itself, not the middle of the town, the street or the hotel area.
  - The checker asks about anything that looks like a place on the map (section 7). If yours really is another place (another branch, or another business in the same building), add
    `"not_same_as": ["<that venue_id>", …]` and say in `description` what it is. The checker names every place it could be and gives the complete list: send that list whole.
- **Act:** `id` (new `CNA-`), `name`, `type` (e.g. "Tribute band"), `description`, `links`, `sources`.
  If an act in `acts.json` has the same name but is a different performer (common with tributes), add `"not_same_as": "<that act_id>"` and say how they differ in `description`.

---

## 5. The weekly health check file

**Goal:** every place in `venues.json` is checked once a week, so the map stays right.
**One row per venue.** For most venues, nothing has changed, and the row is just the status and a link.

**Which places:** bars, tavernas, restaurants and cafés. **Show-only places** (`kind: event_venue`: theatres, squares, churches, villages, malls)
don't need a weekly row: send one only if something about them changed or they seem to have closed. `coverage: "full"` means every venue except those.

**Doing it cheaply:**
- **Start with the cheapest signal that settles it:** the place's own site or a recent post (last 60 days) settles "open"; a closure notice or a map listing marked "permanently closed" settles "closed".
- **Only look deeper** (hours, tags, pin) when that first look shows something changed, or the venue has no hours yet.
- **Skip owner-managed places** beyond a status check.
- **Only take details from a page that is surely this place:** the name matches **and** it's at the app's pin (or the address matches). One word in common isn't a match.
  This went wrong before: "Red" got the Red Cross's phone number from 2 km away, a club the hours of a laser-tag centre 8 km away, and "Platia" those of a "Platia" 80 km away.
  If you can't tell, leave the field out, or send `cannot_verify`.
- **Show-only places that are really bars or restaurants:** `venues.json` has some places listed as `event_venue` whose names say they're a bar, pub, taverna, restaurant or café.
  When you meet one, send a `kind` change (with hours if you can find them), or `duplicate` if it's the same place as another venue. `muse/requests/` lists them.
- **Skip places already marked closed:** `closed` in `venues.json` (`{"from", "until", "note"}`) means the app already shows the place as shut until `until`.
  Don't send a row for it until 14 days before `until` (then check whether it really reopens), unless you see it has reopened early or closed for good. `coverage: "full"` doesn't need them.
- **Closing for the season, but with a show still to come?** Look in `events.json` before you send `seasonal_closed`. A dated party there means the place is open that night.
  Send `seasonal_closed` all the same if it closes after that: the app starts the closure after the last party. If the show is wrong and the place is shut that night, cancel the show in your next daily file.
- **Order:** venues with shows or deals coming up, then venues with no hours, then the rest.
- **You can split the week:** send `coverage: "part"` files on several days, as long as each venue is in exactly one file per week.
  A single file listing every venue is `coverage: "full"`.

### Top of the file
```json
{
  "format": "cyprus-nights-health",
  "version": 1,
  "run_id": "health-2026-12-21",
  "run_date": "2026-12-21",
  "app_files_made": "<the made value from venues.json>",
  "coverage": "full",
  "summary": "One line for the owner: how many closed, moved, changed hours.",
  "venues": []
}
```

### Each venue row
| Field | |
|---|---|
| `venue_id` | From `venues.json` (required). New places don't go here: send them in the daily file's `new_places` |
| `checked` | Date |
| `status` | `open`, `seasonal_closed`, `temporarily_closed`, `permanently_closed`, `duplicate`, `cannot_verify` |
| `confidence` | 0–100: **how sure you are that the status is right** |
| `evidence` | Links that show it (required, except for `cannot_verify`) |
| `reopens` | For seasonal or temporary closures, if announced: **the first day it is open again**, not the last closed day |
| `duplicate_of` | For `duplicate`: the `venue_id` of the listing it repeats |
| `changes` | Only fields you checked that are **different** from `venues.json`. Each is `{"value": …, "source_url": "…"}` |

**Setting `confidence`** (how sure you are the status is right). Pick by your best piece of evidence, don't give everything the same score:
| Evidence | `open` confidence |
|---|---|
| The place's own post, site update or listed event, dated in the last 30 days | 90–100 |
| The place's own page, active in the last 90 days; or a ticket or listing site showing a dated event there in the next 60 days | 80–89 |
| A dated post by someone else (a customer, a Facebook group) from the last 60 days | 70–79 |
| Only older posts, or reviews | 50–69 |
| Nothing recent at all | send `cannot_verify` |

**What counts as evidence:** the place's own website or social pages, ticket and listing sites, news, and dated posts in public groups.
**Link the exact page**: the event page or post that mentions this place, not a whole listing page ("all December events", a site's events home page, a filtered "shelf"). A person must be able to open the link and see the place.
**Forum and community threads** (e.g. a "live music this month" thread) are someone else's post: 70–79 at most, however recent.
**Not evidence:** general guides and blog round-ups ("best bars in Limassol"), which aren't dated and are often out of date, and
**posts on private people's personal profiles**. Don't link those: they carry personal details, even when they mention the place.

**What can go in `changes`:** `name` (renamed, same place), `kind`, `hours` (all 7 days), `location` (`{"lat", "lng"}`: only if it's 30 m or more from the app's pin),
`phone` (or `null` to remove), `website` (or `null`), `calendar_feed`, `add_links`, `remove_links`, `add_tags`, `remove_tags`.
A `source_url` is required for name, kind, hours, location, phone and website.

### What the app does with a health row (so you know what your confidence means)
| You send | The app |
|---|---|
| `open`, 75 or more | Marks it checked and applies the changes (below) |
| `open` below 75, or `cannot_verify` | Keeps it as it is; the admin is shown it. Three `cannot_verify` weeks in a row → the admin is asked whether to remove it |
| `permanently_closed`, 90 or more, with evidence | Takes it off the map automatically. It's kept in the removed list, so it can be brought back and never comes back as "new" |
| `permanently_closed` below 90 | Goes to the admin to decide |
| `seasonal_closed` / `temporarily_closed`, 75 or more | Kept on the map, marked closed up to the day before `reopens`. Never on a night with a show: the closure starts after the shows listed in the next three weeks, and ends before a later one. If that leaves less than two weeks, the admin decides. Closed days that the owner or the team set themselves stay as they are |
| `duplicate` | Merged by itself only when the app's own duplicate rules (section 7) agree; otherwise the admin decides |
| **Changes:** hours, phone, website, links, tags, calendar feed | Applied by themselves (not on owner-managed places) |
| **Changes:** `kind` of a show-only place (`event_venue`) to `bar`, `restaurant`, `cafe` or `taverna`, 75 or more | Applied by itself (not on owner-managed places) |
| **Changes:** name, location, any other kind change | Always go to the admin first. Pins are where people check in, so a person confirms every move |

---

## 6. Uploading to GitHub

- **Repository:** `RageMasterRyan/Cyprus-Nights`. You keep **reading** from `main` as in section 0.
- **You write only to the branch `muse-data`**, and only in its `muse/inbox/` folder. Never write to `main`: that's the app itself.
  - Daily files: `muse/inbox/daily/daily-YYYY-MM-DD.json`
  - Health files: `muse/inbox/health/health-YYYY-MM-DD.json`
- The app's answer to each file appears in `muse/results/<run_id>.json` on `main`: what went in, what was held for the admin, what came back and why.
- **Each run adds exactly one new file**, in one commit, with the message `muse: <run_id>` (e.g. `muse: daily-2026-12-20`).
  - Never change or delete a file that's already there, yours or anyone else's.
  - If a second run is needed on the same day, add `-b`, `-c`… to the run_id and the filename (`daily-2026-12-20-b`).
  - Don't upload a half-finished file. If a run fails part-way, upload nothing and run again.
- **Timing:** daily discovery starts at **05:30 in the morning, Cyprus time**, so what you find is in the app before people plan their evening. That's 03:30 UTC in winter and 02:30 UTC in summer. The weekly health check (or its parts) at any time, but finish the week by Sunday night.
- **What happens on upload:** the app checks the file within minutes, with the same checker Claude uses now.
  - If the file as a whole is unusable (bad JSON, wrong format, an ID used twice), **nothing in it is imported**.
  - Otherwise good rows go in and bad rows come back in the result file, with the reason. Read it before your next run.
  - The result file ends with **`next_action`**: what to do because of that file, or "No action needed".
  - Changes the table in section 5 sends to a person (name, type, pin, low confidence, merges the app's rule doesn't agree with, owner-managed places) wait for the owner. **Don't send them again**: the owner's decision appears in `muse/app/decisions.json` (with a note if they left one). Learn from those decisions.
  - **Safety limit:** a file that would make more than 30 merges, 10 removals, 40 closures, 100 hours changes, 30 show cancellations or 400 changes in all waits whole for the owner. Split very big health checks into parts.

---

## 7. What counts as a duplicate (the checker turns these away)

**Shows:** same place, same date, and any of these: the same title after tidying (capitals, punctuation and spacing ignored);
the same act with start times within 15 minutes; or start times within 15 minutes and one title containing the other.
- **At a bar, café, restaurant or taverna, two listings with the same start time on one night are the same show**, whatever each one calls it ("Live Music" and "Aimee J"). Send it once, with the most telling title.
- **Not duplicates:** start times more than 45 minutes apart (a matinee and an evening show), or, at a place with several rooms (a theatre, hall, hotel or mall), different titles at the same time ("Candlelight: Queen" and "Candlelight: ABBA").
- The app joins copies by itself as soon as your file is in, and adds a time, link or act that ours was missing. Your result counts them as `shows_merged_as_duplicates`.
- **The show is already in `events.json` and something changed?** Send it as `change` with its `app_event_id`, not as `add`.
- The app also flags two shows at one place at the same time, and one act at two places at the same time. Double-check those before sending.
- **One show, two dates.** When one site says Saturday and another says Sunday, it's nearly always one show with a wrong date, not two nights. Look on the place's or the performer's own page, or on the ticket page, and send only the right day.
  If you can't find out, send the day that most sites give and leave the other one out. It's two nights only when one page lists both.
  - Is it in `events.json` on the wrong day? Send a `change` with its `app_event_id` and the right date. Don't do that when its `source` is `venue website`: the place's own date wins.
  - The app asks the owner about every pair that's left. A date the owner calls wrong stays off, so don't send it again.

**Showings:** one per bar per fixture. **Fixtures:** same competition, same teams (or title), same day. A moved kick-off or a postponement isn't a new fixture: send the same fixture again with **the same `CNF-` ID** and the new `start` or `status`.

**Deals:** one row per offer at a bar, whatever page it was found on. The same offer often turns up twice, for instance as a Facebook post and as a Facebook event. Before you send `add`, look in `deals.json` for one at that bar with the same or nearly the same title, days and times. If it's there, send a `change` with its `app_deal_id` and the same title, or nothing if it was checked in the last month. The app also joins copies itself, but only when title, days and times fit. The same title at different times is two deals.

**Places** (names are compared without words like "bar", "pub", "the", without accents, and in Greek letters too):
- The same name within 60 m: it's that place. Your row isn't added, and shows that use it go to the place the app has. No action needed.
- **The checker asks** (the row comes back) when a new place has nearly the same name within 150 m; a name that starts the same within 60 m; the same phone number, website or social page within 300 m;
  the same name anywhere in the same district; or the same name as a place in that district the app has no pin for.
  It names all of them at once. Use the `venue_id` of the one it is, or answer with the whole `not_same_as` list it gives (section 4) if it really is another place. Rows that came with it (its shows, deals) come back too: send them again with the right ID.
- A renamed bar at the same spot is a health check `change` to `name`, not a new place. Branches of a chain are different places, also in the same town.
- A place the team took off the map stays off. Sent again, it isn't added; your result counts it as `venues_kept_off` under `adds`. Leave it out from then on.

**Acts:** the same or nearly the same name, ignoring "DJ", "The", "Band" and "Live", unless you mark `not_same_as`.
An act that isn't in `acts.json` may still be one the app knows and has put away because it had no shows. Just send it in `new_acts`: the app recognises the name and brings its page back with the show.

**Inside your own file:** an ID used twice makes the whole file unusable. The same show, showing or place twice under different IDs comes back as a duplicate.

---

## 8. Checklist before uploading a file

- [ ] Read `muse/README_FOR_MUSE.md`, the latest app files and your last result file first
- [ ] `format`, `version`, `run_id`, `run_date` and `app_files_made` filled in
- [ ] Nothing that's already in the app files, unless it's a `change` or `cancel`
- [ ] Nothing from the sources and competitions in section 2
- [ ] Daily: looked at today's `quiet_places.json`, and answered the first 15 or so in `missing_places.json`
- [ ] Every row has a source link and a `checked` date; every new thing has a new random ID; nothing refers to the app by name
- [ ] Times are 24-hour Cyprus time; dates are YYYY-MM-DD; unknown fields are left out, not guessed
- [ ] Health check: one row per venue, changes only where different, confidence means "how sure the status is right"
- [ ] New places and acts looked up in `venues.json` and `acts.json` by name, phone and page; no address as a name; `not_same_as` where the checker would ask
- [ ] Nothing in a name, title or description that a visitor shouldn't read; starts after midnight carry the date of the evening before
- [ ] Upload it to the `muse-data` branch (section 6), then read `muse/results/<run_id>.json` and do its `next_action`
