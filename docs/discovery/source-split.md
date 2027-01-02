# Muse import and who checks what

## Who reads what now (23 Dec 2026)

| Who | When (Cyprus time) | What |
|---|---|---|
| The script (`supabase/functions/schedule-check`) | 07:37 | Five bars' own websites, calendar feeds, the listing sites below, fixtures from the official league sites |
| The script again | 16:33 (17:33 in summer) | The bars' own websites and what's new on the listing sites, no fixtures: 3 in 10 one-night listings first appear on the day itself |
| Muse | its daily file | Facebook, Instagram, posters, sites that turn robots away, who shows which match, deals, and the two lists the app makes for it: `muse/app/quiet_places.json` and `muse/app/missing_places.json` |

**Listing sites the script reads:** onradar.events, info.cy, Cyprus.bz, Minthis Resort, Lima Events, LetsGo Cyprus (events.letsgo.cy) and, since 2 Jan 2027, the Cyprus Symphony Orchestra's own website (`cysoEvents`). Other acts' websites are Muse's, every Monday: most give their dates in a poster. Before adding one, check its robots file **and its terms**:

| Site | Why the script doesn't read it |
|---|---|
| The Pear, EventOr, Fienta, larnakaregion.com | Their terms ask people not to copy their listings. Muse only takes them as a hint and uses the venue's own page |
| cypruseventsmap.com, EventsHub, SoldOut Ticketbox, Kind Events, Resident Advisor, cyprusnow.app, in-cyprus.philenews.com, songkick, bandsintown | They turn automated readers away |

**Permission:** the owner is asking Cyprus.bz and Minthis Resort for permission (23 Dec 2026). If either says no, take it out of the list of sites in `supabase/functions/schedule-check/index.ts` and deploy the function again.

**Putting a new version of the script live (since 2 Jan 2027):** upload to GitHub first, then deploy the function `schedule-check` (`verify_jwt` off) with one file, `index.ts`, holding one line:
`import "https://raw.githubusercontent.com/RageMasterRyan/Cyprus-Nights/<full commit id>/supabase/functions/schedule-check/index.ts";`
The commit id fixes the version: later changes on GitHub don't reach the live function until it's deployed again with a new id.

**Copies:** the app joins them by itself (migrations 248 and 249; the rules are in Admin → Merge duplicates). **Places:** a listing is matched to a place on the map by name, sound, town and pin (250).
A show at a place we don't know is turned down but kept. When the place turns up, because Muse or an admin added it, the app brings the show back (251, 252).

## The first import (17 Dec 2026)

From Muse's list (`cyprus-nights-discovery-full-v13.xlsx`), using Perplexity's "still open" score
(`Cyprus-Nights-All-Districts-Verification-1.xlsx`):

- **Rule:** score 75 or more, status Operating or Seasonal, and no major data problem.
- **Nightlife only for now:** bars, pubs, clubs, beach bars, boats, plus a few music venues from "Other".
  Restaurants, cafés, tavernas and wineries are left for later.
- **269 new bars.** 56 more were already on the map. For those, only the empty fields were filled in
  (website, phone, links, tags); nothing an owner or admin had set was changed.
- **74 of the new bars have no published hours.** They show "Opening hours not published".
- **30 are closed for the winter.** Each has a closure up to its reopening date, or 31 Mar 2027 if none was announced.
- **10 new taxi firms and 68 new acts.** Existing ones only got missing links.
- The source on every new listing says "Muse discovery list (checked …)", and each is tier 2 ("Active venue, unverified").

**Not added:** see `for-muse-bars-not-added.csv` (684 nightlife rows, each with the reason):

- 38 scored 75+ but have a major data problem (wrong website, phone or duplicate).
- 366 are Uncertain.
- 244 are open but scored under 75.
- 32 are seasonal and scored under 75.
- 3 are temporarily closed.
- 1 is not in the report.

## The free "Check now" button (no AI)

It reads only things a computer can read reliably every week, at no cost:

| What it reads | Bars |
|---|---|
| Built-in readers | The Meeting Bar, Du Soleil, Moondog's, Bor Dello, Aura |
| Calendar feeds (WordPress "The Events Calendar") switched on today | Kalua Lounge Bar, Love Boat Bar, Vrisi Bar Restaurant |
| Website still loads (`sites` mode) | every bar with a website |

**Probe results:**

- All 190 own websites in Muse's list were probed for a calendar feed (`.ics`, WordPress events, event data in the page).
- Only the three above have one. They're empty right now and will pick up events as soon as the bars post some.
- 105 of the 190 sites answered normally. The rest block robots or are down, and the weekly website check will flag those.

## What a script could read next (corrected after Muse's reply)

My first test only looked at each site's home page for a ready-made calendar file. That was too narrow.
Muse is right that many sources are structured pages a script can read. The real limits are these:

| Source | Script-readable? | Notes |
|---|---|---|
| Cyprus Events Map, Cyprus.BZ, info.cy, Cyproplan, LetsGo | Very likely | Not yet tested page by page. Each needs its own small reader. |
| EventsHub, Kind Events, SoldOut | Unclear | They answered our test with "403 forbidden" to a plainly named robot. We should not disguise the robot to get round that. Ask them or use their public feed/API if they have one. |
| Bar websites with an events page | Yes, one reader per site | Kalua, Love Boat and Vrisi are on now. The 5 built-in readers are already working. |
| Football fixtures | Yes | A league's own feed can be read directly. |
| Tidying (dedupe, past events, IDs, districts) | Yes | This is already done on import here: duplicates skipped, places matched by pin and name. |
| Change detection (hash a page, flag changes) | Yes | Cheap, and good for pages with no structure. |
| Facebook groups, posters, comments, judging identity | No | These stay with Muse. |

**The catch is publishing.** About 3 in 4 aggregator shows are at places that aren't on the map
(858 of the 1,127 in Muse's tab). A reader can find them, but someone still has to decide which bar they belong to.

**Agreed design:** readers put what they find into the existing "Schedule check" waiting list in Admin.
Shows at a bar we can match with certainty go straight on, as the website check already does.
Everything else waits for a person or Muse to approve.

## How Muse can hand things over

- **New events:** use the Events tab format already in the file, with the Venue ID and Act ID columns.
- **A bar that starts publishing a calendar:** send the link. An admin pastes it into Admin → Calendar feeds,
  and from then on the free button reads it.

## Shows from Muse's Events tab (17 Dec 2026)

- 1,127 upcoming shows in the tab.
- **223 added** at 55 bars on the map.
- 46 skipped because we already had them (same bar, same day, similar title, same act or same time).
- Acts were linked where their name matched an act profile (100 shows).
- **Labelling:** each show says "These details come from a public listing (…source…)", so it is clear it was not posted by the bar.
- **No follower notifications:** imported shows don't send them, so nobody gets a flood of messages.
- **Cancellations:** each counts as found by our checks. If a bar cancels one, admins are asked whether it was real or our mistake, just like the website check.
- **858 shows not added:** they're at 406 places that aren't on the map (theatres, concert halls, resorts, squares,
  and bars that scored under 75). See `for-muse-shows-at-places-not-on-map.csv`.

## Re-running the import with a new workbook (v13 and later)

Muse sends an updated workbook most days. To bring it in:

1. `python3 tools/muse_import.py <workbook.xlsx> [<perplexity-check.xlsx>] > muse.json`
   - A place goes on the map when it has a pin, hours for all 7 days and at least one link, or when a show is at it.
   - Places the Perplexity check calls closed or renamed are left out. Places with a "Major" data issue are held (see `for-muse-held-data-issues.csv`).
   - Kinds: Taverna/Kafeneio → taverna, Restaurant/Late-night food → restaurant, Café → café, everything else → bar.
     Theatres, halls, resorts and similar places with shows → "Other venues" (show-only pins that light up on show nights).
2. `python3 tools/muse_geocode.py muse.json docs/discovery/geocache.json > muse_geo.json`
   - Finds pins (OpenStreetMap search, cached in geocache.json) for show places that have no coordinates. Only close name matches within 40 km of the district's main town are used; vague or chain names are skipped.
3. Load `muse_geo.json` into the database function `public._muse_upsert` (admins can call `admin_muse_import`).
   - Rows are found by Muse ID (CNV-, CNA-, CNE-, TX-, GEO-), so a re-run updates rather than duplicates.
   - Listings an owner has claimed, and listings that did not come from Muse, only ever get empty fields filled in.
   - Shows already in the app at the same place and date with a similar title are linked, not added twice.

After the 17 Dec 2026 run: about 2,690 places (bars 750, restaurants 948, cafés 477, tavernas 180, other venues ~90 on the map plus ~240 show places with no pin yet), 1,229 upcoming shows, 128 acts, 91 taxis.
Show places with no pin (Muse ID NOPIN-…) are listed in What’s on but never drawn on the map; their shows sort to the bottom and say “not on the map yet”. When Muse adds a pin for one, a re-run moves its shows to the pinned place.
`for-muse-shows-at-places-not-on-map.csv` lists the shows still waiting for a place (some of those were already matched by name during the load).
