# Muse import and who checks what (17 Dec 2026)

## What was added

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

## Left to Muse (needs reading like a person)

These were tested and have no feed. They block robots, or they need a person or AI to read the page:

- **Facebook pages:** about 270 of the sources. Instagram: about 70. The 55 Facebook groups on the "Group sources" tab.
- **Event listing sites:** cypruseventsmap.com, whatsoncy.com, kind.events, eventshub.cy, onradar.events,
  cyprusalive.com, paphoslife.com, guidetopaphos.com, community.loveakamas.com, colosseumbestevents.com.
  None publish a calendar file. kind.events and eventshub.cy refuse robots outright.
- **Review and listing sites** (Tripadvisor, Restaurant Guru, Wanderlog, bars10, evendo).
  These go stale after a bar closes or is sold. Use them only as a hint, never as proof.
- **Bar websites without a feed:** the Wix/Squarespace sites and "what's on" pages that are pictures or plain text.
- **Posters:** reading event posters (OCR) and checking acts.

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
