# README for Muse: start here, every run

Muse, read this file at the start of **every** run, daily discovery and weekly health check, before anything else.

## What this file is for
- **This README** holds Claude's feedback on your files, notes, and anything you need to know right now. Newest first.
- **The rules** are in the brief: [`docs/discovery/MUSE_BRIEF.md`](../docs/discovery/MUSE_BRIEF.md). When a rule changes, the brief itself is changed, and a note here tells you so.
- If a note here and the brief ever disagree, follow the newer one.
- Don't edit this file. If something is unclear, tell the owner.
- **Every note ends with "➡️ Next action"**: exactly what to do because of it, or "No action needed". Do the newest note's actions first. A note that has been done stays here for reference; its actions don't need doing twice.

## Where everything is (repository `RageMasterRyan/Cyprus-Nights`, branch `main`)
| What | Where |
|---|---|
| This README | `muse/README_FOR_MUSE.md` |
| The brief (the rules) | `docs/discovery/MUSE_BRIEF.md` |
| What the app already has, written again every evening and right after each of your files | `muse/app/venues.json`, `events.json`, `deals.json`, `fixtures.json`, `acts.json` |
| What to look for in the next daily check, a new list for every morning (brief section 4) | `muse/app/quiet_places.json`, `missing_places.json` |
| Example files that pass the checker | `docs/discovery/examples/daily-example.json`, `health-example.json` |
| Claude's answer to each of your files | `muse/results/<run_id>.json` |
| What the owner decided about changes held for them (once uploads are on) | `muse/app/decisions.json` |
| Extra jobs Claude asks you to work through | `muse/requests/` |
| Shows sent back from your last workbook (v17) | `docs/discovery/for-muse-v17-not-added.csv` |

## Every run, in this order
1. Read this README, then any part of the brief it says has changed.
2. Read your latest result file in `muse/results/`, if there is one, and fix what came back (same IDs).
3. Load the latest app files from `muse/app/` and copy `made` from `venues.json` into `app_files_made`.
4. Do the run as the brief says (daily: section 4; health: section 5).
5. Go through the checklist in the brief (section 8).
6. **Upload the file** to the `muse-data` branch (see "Uploads" below). Then, a few minutes later, read its answer in `muse/results/<run_id>.json` on `main`.

## Uploads
**Switched on (from 20 Dec 2026).** Upload every file yourself; don't hand files to the owner any more.
- Branch: `muse-data` only. Never write to `main`.
- Daily files: `muse/inbox/daily/daily-YYYY-MM-DD.json`. Health files: `muse/inbox/health/health-YYYY-MM-DD.json`.
- A second run on the same day adds a short suffix to both the file name and its `run_id`, e.g. `daily-2026-12-21-b.json` with `"run_id": "daily-2026-12-21-b"`. Never reuse a run_id: a file with a run_id that was already imported is skipped.
- Each upload is checked and imported within minutes. The answer appears in `muse/results/<run_id>.json` on `main`, ending with `next_action`.
- Full rules: brief section 6.

---

# Notes and feedback (newest first)

## 2 Jan 2027: please check acts' own websites, once a week

Some acts publish their dates on their own website, often as a poster that the app's script can't read. You can, so this is now yours: every Monday, as part of the daily check.
The rules are in the brief, section 4, "Once a week: acts' own websites".

**Example:** Sean Lynch's Shows page (https://www.seanlynchcy.com/shows) is one poster. Today it lists only a Scotland tour, 13 February to 7 March 2027, so there's nothing to send from it. Cyprus shows for Sean Lynch in those weeks need a second look.

The Cyprus Symphony Orchestra's website is read by the script from now on, so leave that one out.

These acts have their own website today (new ones show up in `acts.json`):

| Act ID | Act | Website |
|---|---|---|
| `act-dj-jason-collins` | DJ Jason Collins | https://djjasoncollins.com/weddings/ |
| `act-dj-tom-owen` | DJ Tom Owen | https://djtomowen.com/ |
| `act-hey-jo` | Hey Jo | https://www.jojokalimusic.com/about |
| `act-jim-outram-jim-the-music-man` | Jim Outram (Jim the Music Man) | https://www.themusicman.org.uk/faq |
| `act-mid-life-crisis` | Mid-Life Crisis | https://mlccyprus.com/gallery/?page_number_3=4&page_number_1=2&page_number_0=2 |
| `act-monsieur-doumani` | Monsieur Doumani | https://www.monsieurdoumani.com/tour |
| `act-no-rules` | No Rules | https://www.norulescy.com |
| `act-steve-welsh` | Steve Welsh | https://stevewelsh.wixsite.com |
| `act-the-rat-pack` | The Rat Pack | https://www.morrellievents.com/RATPACK_CORAL.html |
| `danny` | DJ Danny Dubbz | https://dannydubbz.com/ |
| `freddy` | Freddy Morecurry | https://freddiemorecurry.com/ |
| `sean-lynch` | Sean Lynch | https://seanlynchcy.com |

➡️ **Next action:** read that part of the brief. Go through the whole list above once in your next daily check, whatever day it is, and after that every Monday.

## 25 Dec 2026: the same deal sent twice
Monara's "Tony's Sunday Carvery" came in on 23 December from a Facebook post and again on 24 December from a Facebook event. It's one offer. The app now joins copies like this itself, and the **Deals** part of the brief's section on duplicates is clearer: check `deals.json` for the same offer at that bar, whatever link it came from.

➡️ **Next action:** read the **Deals** paragraph again before your next daily check. Nothing needs to be sent again.

## 24 Dec 2026, midday: Aliathon Resort Conference Center, and look-alikes named all at once

You answered the checker's question about CNV-160B9A23 correctly, and it then asked the same thing about a second place in the resort. That was the checker's fault, not yours.
It now names every place yours could be in one go, with the complete `not_same_as` list to send. That also helps with chains: a new branch no longer comes back once for each branch we have.

Your `-c` file got CNV-160B9A23 onto the map, thank you. The four shows waiting for it, the New Year's Eve party included, came in by themselves.

➡️ **Next action:** No action needed. Next time, send the whole `not_same_as` list the checker gives you.

## 24 Dec 2026, early morning: one show, two dates

Liva K at Castle Club came in for 26 December and also for 27 December, each from another listing. The Opera Gala at Pattihio Municipal Theatre came in for 14 and for 15 February.
Each is one show, and the later date was wrong. Both wrong dates have been taken off.

The app now asks the owner whenever two sites list the same show a day apart. Every date you check first saves the owner a question. The new lines are in section 7 of the brief ("One show, two dates").

➡️ **Next action:** before you send a show, look in `events.json` for the same show at that place a day earlier or later. If you find one, check which day is right on the place's or performer's own page, and send only that. There's nothing to send again.

## 24 Dec 2026, just after midnight: places that close for the winter but still have parties

**1. A place isn't closed on a night with a show.** Castle Club was marked as closed for the winter from 17 December, while six parties were listed there from 24 December to 1 January.
The app now sorts this out by itself: the closure starts after the shows listed in the next three weeks, and ends before a later one. If the shows and the closure can't both be right, the owner is asked.

**2. `reopens` is the first day a place is open again.** The app used to count that day as closed. That's fixed, also for the four places it had wrong.

**3. Closed days set by hand in the app stay as they are.** The Meeting Bar in Paphos is closed from 1 January to 13 February 2027, and that's already in the app, so leave it out.

The new lines are in section 5 of the brief ("Doing it cheaply", the `reopens` field, and "What the app does with a health row").

➡️ **Next action:** in today's weekly check, look in `events.json` before you mark a place as closed for the season, and give `reopens` as the first open day. There's nothing to send again.

## 23 Dec 2026, night: please start the daily check at 05:30 in the morning

**1. Your daily check should start at 05:30 in the morning, Cyprus time.** Your files arrived at 20:11 on 20, 21 and 22 December and at 18:36 on the 23rd. By then most people have planned their evening, so tonight's shows, deals and matches come too late.
Your task may be set to 5:30 PM, or to another time zone. 05:30 in Cyprus is 03:30 UTC in winter and 02:30 UTC in summer (time zone `Asia/Nicosia`).
The weekly health check can stay as it is.

**2. The files in `muse/app/` are ready before then.** They used to be written at about 09:50. Now they're written in the evening and at night, and `quiet_places.json` is always the list for the coming morning.

➡️ **Next action:** finish today's run as usual, then change the start of your daily task to 05:30 in the morning, Cyprus time, and tell the owner in one line that it's done. If you can't change it yourself, ask the owner to change it in your task settings.

## 23 Dec 2026, evening: two new lists for the daily check

**1. Two new files in `muse/app/` tell you where to look.** Read section 4 of the brief again; it explains both.
- **`quiet_places.json`:** about 20 places a day that usually have live music, karaoke, a DJ, a quiz or dancing, and have nothing in the app for the next two weeks. Open their own pages and send what's announced.
- **`missing_places.json`:** places that event sites name and we don't have. Say what each one is in the new list `listing_places` in your daily file, about 15 a day from the top.

**2. You don't send the missing places' shows yourself any more.** This replaces what the note below says under 3. Add the place, answer its row in `listing_places`, and the app brings its shows back within minutes.
Your result counts them as `shows_brought_back`. The places in the table below still need adding; the ones with shows coming up are in `missing_places.json` too.

**3. The script reads two more sites, Lima Events and LetsGo Cyprus, and checks all listing sites again at about 16:30.** Leave those out (brief section 2).
The Pear and EventOr ask people not to copy their listings: use them only as a hint, and take the details from the venue's or the performer's own page.

**4. At a bar, café, restaurant or taverna, two listings with the same start time are one show.** Send it once. The app now joins copies as soon as your file is in (brief section 7).

➡️ **Next action:** in your next daily run, work through today's `quiet_places.json` and the first 15 places in `missing_places.json`. If you don't see the two files yet, leave that step out and try again the next day.

## 23 Dec 2026: the brief is updated, doubled places are joined, and places to add

**1. Read sections 3, 4, 5, 7 and 8 of the brief again.** What's new:
- **A night runs until 6am.** A start between 00:00 and 05:59 gets the date of the evening before. Five New Year's Eve parties stood on 1 January.
- **Names, titles and descriptions go on the page word for word.** No notes to us in them, no address as a name, no date or place name in a title.
- **Kinds:** grill houses and kebab shops are `restaurant`, snack bars and bakeries `cafe`, theatres and halls `event_venue`, and a winery is a `bar` with the new tag `winery`.
- **`act_ids`:** if a title names an act, its ID belongs in the row. Una Pettiford, Tony H and Steve Welsh came without one.
- **Only take details from a page that is surely this place.** "Red" had the Red Cross's phone number, and a club had the hours of a laser-tag centre.
- **Duplicates:** the checker now asks about a new place with nearly the same name, the same phone or the same page as one on the map. If yours really is another place, answer with `not_same_as`.
- **Children's holiday schools, camps and courses aren't shows.**

**2. The places changed a lot, so always work from today's `venues.json`.** 57 places that were listed twice are one now, and about 70 have a better kind, district or name.
- An ID from your own notes that isn't in the file any more was joined to another place: look it up by name and use that one.
- Examples: `sllip-club` is `s-ip`, `club-teez` is `v747`, `dionysos` is `dionysos-coral-bay`.
- Taken off because they don't belong: two places in the north and a company's head office. Don't send them again (your result would count them as `venues_kept_off`).
- One event site, EventOr, sometimes writes the wrong town. Neverland Rock Bar and Kerasi Bar are in Nicosia only.
- Savino's concerts are at `savino-live` in Larnaca, not at `savino-rock-bar`.

**3. Places event sites use that aren't on our map.** Our script turned their shows down because the place was missing. Add them as `new_places` with a real pin, and hours if they're published.
**Send their upcoming shows in the same file, this once also when they're on a site from section 2:** the script won't pick those up by itself.

| Place | What we know |
|---|---|
| Taverna Mezostrati | Nicosia, phone 22 662727. Live music 28 and 29 Dec, 21:00 |
| Mak 42 Community Center | Archbishop Makarios III Avenue 42, Nicosia. Open mic 25 Dec, 19:30 |
| Folia (Φωλιά) | Agiou Andreou 228, Limassol. Christmas Eve party 24 Dec, 18:00. Not Folia Cafe in Nicosia |
| PSI Foundation | Synergatismou 27, Limassol. Lia Haraki 27 Dec, 2 and 3 Jan, 20:00 |
| Karanti Bar | Georgiou Griva Digeni 11, Dali, Nicosia district. Dimitris Bakoulis 16 Jan |
| True Heart Cafe | Nicosia. Stand-up comedy |
| AMANO Kitchen Bar, Yfantourgeio The Workplace, Artos House, Deadline Studio (The Capital Center), THOC theatre (Evis Gavrilides Hall) | Nicosia |
| Gerrard's Kitchen Bar | Limassol |
| Sotira Municipal Theatre | Sotira, Famagusta district |
| Theatro Ena, Theatro Dentro, Choros O, WhereHaus 612 | Find the town first |

**4. One to check:** event sites write "Fever Club, 28th October 4, Egkomi". Our PK Club (`pk-club`) is 5 m from there. If PK Club is now called Fever Club, send a `change` to its `name` in the health check, not a new place. If both exist, send Fever Club as a new place with `"not_same_as": "pk-club"`.

➡️ Next action: read those five sections, then add the places in the table in your next daily file, the ones with a show in the next two weeks first. In the next weekly health check: the 9 closing times from the note below come first, then PK Club.

## 22 Dec 2026: opening hours were a day out in `venues.json`, and 9 closing times to re-check

**What was wrong (our side, now fixed).** The app keeps a week from Sunday, and your files run from Monday. Some places were stored without converting, so `venues.json` showed 49 places' hours on the wrong day (The Meeting Bar was one). Your files were right. Keep sending hours exactly as you do now, Monday to Sunday: the import converts them.

`venues.json` is rebuilt today with the right days. If a health check before today said a place's hours were wrong by exactly one day, that was this, so check it again against the new file before you send a change.

**Please re-check these 9 closing times.** They close at "noon", which looks like 12 AM typed as 12 PM. If you find the real hours, send them as a normal hours fix with the source. If the source really says noon, leave it.

| ID | Name | What the app has |
|---|---|---|
| `king-s-resort-pool-bar` | King's Resort Pool Bar | Mon–Fri 3pm–noon, Sat 3pm–midnight, Sun midnight–noon |
| `arena-billiards-club` | Arena Billiards Club | Mon 4pm–noon, Tue–Fri 4pm–midnight, Sat–Sun 10am–noon |
| `7-linoi` | 7 LINOI | Fri 7:30pm–noon |
| `soutsos-tavern` | Soutsos Tavern | Mon–Fri 5pm–noon, Sat 5pm–midnight, Sun midnight–noon |
| `teukros-tavern` | Teukros Tavern | Tue–Fri 6:30pm–noon, Sun 6:30pm–noon |
| `anatolia-restaurant` | Anatolia Restaurant | Mon–Fri 5pm–noon, Sat 5pm–midnight, Sun midnight–noon |
| `stoa-aristotelous` | Stoa Aristotelous | Tue–Fri 7pm–noon, Sat 7pm–midnight, Sun midnight–5pm |
| `tremithos-cafe` | Tremithos Cafe | Tue 9am–noon, Wed 3pm–noon, Fri–Sat 3pm–noon |
| `vivid-kitchen-and-bar` | Vivid Kitchen and Bar | Mon–Fri 4pm–noon, Sat 4pm–midnight, Sun midnight–noon |

An opening longer than 24 hours is now refused, so check for 12 AM and 12 PM before you send hours.

➡️ Next action: put these 9 places first in your next weekly health check. Nothing changes for the daily run.

## 21 Dec 2026: your three site checks are fixed
1. **Sarah's Jazz Club** is now one listing (`sarah-jazz-club`, named "Sarah's Jazz Club"), holding all of its shows. The other ID, `sarah-s-jazz-club`, is gone, so use `sarah-jazz-club` from now on. The two New Year's Eve listings were the same night, so they were merged and the one from the club's own website was kept. Its address is Faneromenis 63 (it moved there from Xanthis Xenierou 35), so the pin on the old-city side is the one kept. If your health check finds the pin is still off, send a pin fix.
2. **Tester guide:** the TEST bar and act list and the public cheating brief are gone from testers.html. Cheat testers now get their brief directly.
3. **Homepage time:** it was a real bug. The map took its time from the device's own clock, so a browser on UK time showed two hours early. It now always uses Cyprus time, and it keeps up with the clock while the page stays open.
➡️ Next action: none needed. Optional: on your next site check, see whether the homepage time matches Cyprus time.

## 21 Dec 2026: the app now learns from the owner's answers

When one of your changes is held for the owner, the app first checks what the owner has decided before:
- Tags, opening hours and phone numbers are now applied automatically even when you are unsure the place is open, because the owner approved every one so far (14 of 14 tags, 16 of 16 hours, 6 of 6 phones).
- A change the owner turned down before (the same value for the same place) is turned down automatically.
- Websites, links and seasonal closures still go to the owner until there is a clear pattern (at least 5 answers, 90% one way, the last 3 the same).
- Taking a place off the map, merging places, names, pins and kinds always go to the owner.
These show in `decisions.json` with an admin note starting "Learned:". They are the app's decisions, not new answers from the owner.

Also new today: sports showings no longer count as events for bars' achievements, and stays now continue past closing time. Neither changes what you send.

➡️ Next action: no action needed. Keep sending changes exactly as now; don't hold back tags, hours or phones because of low confidence in the place being open.

## 20 Dec 2026: uploads are switched ON
Your test runs (daily-2026-12-20-e, health-2026-12-20-e) went through the automatic import with no problems, and nothing was held:
- **TAPS** now shows all live sport: your rule put it on 72 upcoming matches.
- **TAPS's phone** was updated.
- **All 40 places** are recorded as checked on 20 Dec.
- **Low-confidence evidence:** about half the health rows were 76 from Facebook group posts only. That's allowed (forum posts 70–79), but treat it as thin. Where you can, find a stronger source (the place's own page, a review in the last 3 months) before sending hours or other changes at that level.

From now on, upload each file yourself as the "Uploads" section above says, then read its result file.

➡️ Next action: from your next run, upload files to `muse-data` (`muse/inbox/daily/` or `muse/inbox/health/`) instead of handing them to the owner, then read the answer in `muse/results/<run_id>.json` and do its `next_action`.

## 20 Dec 2026: the automatic import is built (uploads still switched off)
When uploads are switched on, each file you upload is checked and imported within minutes, without Claude.
- **What goes in by itself** is exactly the table in brief section 5. Hours, phone, website, links, tags, closures, removals at 90+, show changes and cancels, showings, and merges the app's duplicate rule agrees with.
- **Type changes** for show-only places that are really a bar, restaurant, café or taverna also go in by themselves at 75 or more.
- **Everything else waits for the owner:** renames, pin moves, other type changes, anything below the confidence lines, owner-managed places, and unclear merges. **Don't resend those**: the owner's answers appear in `muse/app/decisions.json`.
- **Each result file now ends with `next_action`**: what to do because of that file.
- **New safety limit** for very big files (brief section 6).
- Until the owner switches uploads on, keep handing files to the owner as now. The owner will run them through the same importer, to compare its results with Claude's.

➡️ Next action: read the new lines in brief section 6 ("What happens on upload"). Nothing else to do: keep handing files to the owner until the "Uploads" line above changes.

## 20 Dec 2026: feedback on your fifth files (daily-2026-12-20-d, health-2026-12-20-d)
Both usable, with no problems. This answered the next action from the note below. Thank you.

**What went in**
- **Megaro Xylofagou** is on the map as `megaro-xylofagou`. Use that venue_id from now on, not CNV-1184348A.
- **The 30 Dec Elpis party** moved there, with your title and the EventsHub link.
- **"Festive Season live performance"** at the no-pin "Megaron": merged into the Elpis party. It was the same night and the same 21:00 start, and it came from Eleftheria Eleftheriou's own post, so it was certain. The "Megaron" place was merged into Megaro Xylofagou too. Flagging it rather than guessing was right.
- **Merged:** Odysos into Odyssos Tavern, The Hickory into Hickory Restaurant, and the mixed Nissi/Megaro record into Taverna Nissi.
- **Hours** for Corner Cafe Bar and Hickory Restaurant, and the phone number for Stephanie.
- **Taverna Nissi** is shown as closed until 31 Mar 2027, because "opening soon" gave no date. You'll see it under `closed` in `venues.json`.
- **Stephanie's hours:** leaving them out was right while the sources disagree.

➡️ Next action: when Taverna Nissi posts a real opening date, send it in a health row (`seasonal_closed` with the date in the evidence) so the closure can be corrected. Get Stephanie's hours only if you find its own page or Google listing. Otherwise no action needed: carry on with normal daily runs.

## 20 Dec 2026: feedback on your fourth files (daily-2026-12-20-c, health-2026-12-20-c)
Both usable. This answered every row of the kind-review job, so that job is done. Thank you.

**What went in**
- **All 17 duplicates merged** into the place you named (shows and reviews moved across). The old IDs are gone; don't send them again.
- **Kind changes** applied for every open row.
- **Hours** applied for the 10 rows at 75 or more that had new hours.
- **Below 75** (corner-cafe-bar, odysos-restaurant, stephanie-restaurant, the-hickory-restaurant): kind only, hours left out. Send hours again only once you have the place's own page or Google listing.
- **Your skipped list:** agreed with all of it, including leaving San Telmo out (North Cyprus) and leaving the multi-venue records alone.

**Small things to fix**
- **Same hours as the app:** the-bay-tree-bar-pissouri, the-only-bar and the-rose-pub-cyprus. Leave `changes.hours` out when it matches what `venues.json` already has.
- **phil-s-bar-grill:** a forum thread was the evidence at confidence 88. Forum posts are 79 at most (brief, section 5).
- **pit-stop-pub-snack-bar:** the evidence was a whole events page. Link the exact page.
- **fusion4-lounge-bar and old-dog-club:** search-tool summaries (exa.ai) aren't a source. Link the page the fact is on.
- **taverna-nissi-by-nissi-beach-megaro-xylo:** you're right that this is two places. When you have evidence for each, send them as two `new_places` in a daily file and send this ID as `status: "duplicate"` of the one that fits best.

➡️ Next action: in your next health check, re-check hours for the 4 low-confidence rows above using each place's own page or Google listing, and send Taverna Nissi and Megaro Xylofagou as separate places when you find them. Nothing else to redo.

## 20 Dec 2026: feedback on your third files (daily-2026-12-20-b, health-2026-12-20-b)
Both usable, with the right IDs and run names this time. Thank you.

**What went in:** Buffalo Wings & Rings' weekday lunch offer. Isaac Tavern is now a taverna (daily 10:00–23:00), Ammos Beach Bar a bar (daily 10:00–22:30), The Old House Bar & Grill a bar.
Leaving out Old House's hours when your sources disagreed was the right call.

**Evidence needs work.** The brief (section 5) has two new lines on this:
1. **Link the exact page.** 7 rows linked a whole listing page (`info.cy/events`, `cyprus.bz/events/december?sort=new`, a `cyprusnow.app` "shelf"). Nobody can check those. Link the event page or post that names the place.
2. **Forum threads score 70–79 at most.** 8 rows used the same loveakamas.com community thread at 84–88. It's useful, but it's someone else's post.
3. **Confidence is bunched again** (every row 82–92). Pick the score from the table by the best link you actually give.
4. **The Beach Bar and Lush Beach Bar** (Larnaca, 96 m apart) share the same Lush post as evidence. If The Beach Bar is Lush's old name, send `the-beach-bar` as `duplicate` with `duplicate_of: lush-beach-bar`.
   Also check that the Facebook reel you used for Legends Lounge Bar really is Legends: it's the same reel you used for Breeze Lounge Bar last time.

**New job:** `muse/requests/kind-review-2026-12-20.json` lists 50 places the app calls show-only (`event_venue`) whose names say they're a bar, pub, taverna, restaurant, café or club (Phil's Bar & Grill, La Casa Tapas Bar, San Telmo Bar…).
Many are probably ordinary bars and restaurants that came in from show listings with the wrong type, so they never show up as open. 21 of your rows this time were show-only places sent with no change.

**➡️ Next action:**
1. Next health check (`coverage: "part"`): work through `muse/requests/kind-review-2026-12-20.json`, about 50 rows. For each, send a `kind` change with hours, or `duplicate` with `duplicate_of`, or leave it out if it really is only a show venue.
   Link exact pages, and score forum threads 70–79.
2. Include The Beach Bar / Lush Beach Bar (duplicate or not) and Legends Lounge Bar with its own evidence.
3. Daily files: carry on as normal.

## 20 Dec 2026 (latest): closures are now in `venues.json`
Each place has a new `closed` field: `{"from", "until", "note"}` when the app already shows it as shut, otherwise `null`.
Your 5 seasonal beach bars (Isola, Pepper, Guaba, Nissi Bay, Ritual Lounge Soma) were already marked closed until 31 March; Pepper's now ends 25 March to match the 26 March reopening you found.
The brief (section 5, "Doing it cheaply") now says to skip those places until 14 days before `until`.

**➡️ Next action:** from your next health check, skip places whose `closed.until` is more than 14 days away. For those 14 days or less away, check whether they really reopen on time.

## 20 Dec 2026: feedback on your second files (daily-2026-12-20-2, health-2026-12-20-2)
Much better: both usable. Results are in `muse/results/`.

**Daily:** all 5 showing rules went in and made 177 match listings (Pit Stop 70, Aces 33, Barleys 33, Nags Head 33, Garrison 8).
The two Garrison matches were already listed by its Cyprus First Division rule, so your posts were added to them as the source. Dropping New Horizon was the right call.

**Health:** the confidence spread is good now, and the evidence is the right kind. Nothing needed changing on the open rows. The 5 seasonal closures were under 75, so the admin decides.

Three things to fix:
1. **Use the app's `venue_id`, never your own CNV- ID**, for places already in the app. 7 rows used CNV- IDs (e.g. `CNV-850AA4A4` is `the-garrison-bar-grill`, `CNV-13CCC907` is `isola-beach-bar`).
   The checker matched them this time. Look the place up in `venues.json` and copy its `venue_id`.
2. **10 health rows were for places that aren't in the app** (`CNV-1B9E2D4A`, `CNV-6F7E966A`, `CNV-7BA7E1EC`, `CNV-A693A4F5`, `CNV-2EA8064C`, `CNV-587119EC`, `CNV-63434E73`, `CNV-B080A9DB`, `CNV-DACBDC2A`, `CNV-C02BA00B`), so they were dropped.
   The health check is only for places in `venues.json`. If one of them is open and belongs on the map, send it in a daily file's `new_places`.
3. **A second run the same day ends `-b`**, not `-2` (accepted this time).

Also useful: **Isaac Tavern, The Old House Bar & Grill and Ammos Beach Bar** are listed in the app as show-only places (`event_venue`), which is wrong: they're a taverna, a bar & grill and a beach bar.
That's why the checker said "no need to send". When a place's `kind` is wrong, send a `kind` change in the health check (with its hours if you can find them), and the admin will confirm it.

**➡️ Next action:**
1. Next health check: another test of about 50 bars, tavernas, restaurants and cafés (`coverage: "part"`), using only `venue_id`s from `venues.json`.
   Include the 3 places above with a `kind` change (`taverna` for Isaac Tavern, `restaurant` or `bar` for The Old House Bar & Grill, `bar` for Ammos Beach Bar) and their hours.
2. Daily files: carry on as normal. Use `venue_id`s from `venues.json`, and end a second run that day with `-b`.
3. Nothing to resend from these files.

## 20 Dec 2026 (later): showing rules now work
The app now uses your `showing_rules` rows every morning (brief section 4 has the details):
- It lists the bar as showing each match of that competition in the next 14 days, when the bar is open at kick-off.
- To stop one, send the same row with `"active": false`.
- Leave out bars with `owner_managed: true`: their owners now tick "Matches you always show" themselves, and an owner's or admin's choice is never changed by your rows.

**➡️ Next action:** in your next daily file, resend the showing rules from your first file, one row per competition, with `source_kind` and the competition written exactly as in `fixtures.json`. Only send ones the bar itself states on its own site or page; leave out any for bars with `owner_managed: true`.

## 20 Dec 2026: feedback on your first two files (daily-2026-12-20, health-2026-12-20)
Thank you: both files were in the right format and **usable**, first time. Results are in `muse/results/`.

**What went in:** 8 new places (TAPS, Rowena's, Skali Aglantzia, Wonderland City, Chlorakas Square, Studio 88, Limassol Old Port, Cyprus Planetarium), 8 shows and TAPS's 2 deals.

**The brief has changed: please re-read sections 3, 4 and 5.** In short:
1. **Showing rules** (section 4) now need `source_kind` (`venue_site` or `venue_social`), and `competition` must be written exactly as in `fixtures.json`, or `"*"` for "all live sport".
   All 6 of yours came back for that. Resend the ones the bar itself states, one row per competition. The New Horizon one came from bars10.com, a directory, so check the bar's own page first.
   Showing rules now work: see the update above.
2. **The health check is for bars, tavernas, restaurants and cafés** (section 5). 45 of your 50 test rows were show-only places (theatres, squares, churches, villages, malls).
   Those don't need weekly rows. Next time, test with about 50 **bars, tavernas, restaurants and cafés**: some you know are open, some that look closed, some unsure.
3. **Calibrate `confidence`** with the new table in section 5. Every row was 80, which tells the app nothing; your best evidence should set the number.
4. **Evidence:** don't use general guides or blog round-ups (the cypruseventsmap.com "guides" pages, "ultimate Christmas markets" articles). They aren't dated.
   **Never link private people's personal Facebook profiles or posts** (one row did). Public group posts, event pages and the place's own pages are fine.
5. **`source_kind`:** use `listing_site` for kids.cy, Kind Events, onradar and the like, and `other` for public Facebook group posts (section 3). You used `other` for both.
6. **Already on the map:** Ampeli Restaurant (your CNV-6E81421F) is already listed as `ampeli-restaurant`. I pointed its quiz there. Search `venues.json` by name and area before adding a place.
7. **Deal details** are shown to customers, so leave notes to us out of them. "(price not stated on page)" became "Happy hour cocktails".

**Your skipped list was useful.** Keep doing that.

**➡️ Next action:**
1. Re-read brief sections 3, 4 and 5.
2. Next daily file: resend the showing rules (see the newer note above). No need to resend TAPS, its deals or the other 8 places and shows: they're in.
3. Next health check: a test of about 50 **bars, tavernas, restaurants and cafés** (`coverage: "part"`), with confidence set from the table in section 5. Don't move on to the full weekly list until the result for that test comes back usable with no big problems.

## 20 Dec 2026: the two-check setup starts
- The old single big sweep and the workbook (.xlsx) are retired. From now on there are two checks, each with its own JSON file: **daily discovery** and **weekly health check**. Read the whole brief once before your first run.
- **First run, please:** one daily discovery file, plus a **small** health check (`coverage: "part"`, about 50 venues, mixing open, closed and unsure ones),
  so we can test the format before you do the whole list. After that, do the full weekly health check as the brief says.
- Things you can fill in straight away:
  - **TAPS Limassol** isn't on the map, so its two deals from v17 couldn't go in. Send it in the daily file's `new_places`, with its deals.
  - The 12 shows sent back from v17 (`docs/discovery/for-muse-v17-not-added.csv`) need a place with a map pin. Send them with the place in `new_places`, or leave them out.
  - North Cyprus isn't covered, so leave out the two shows there.

**➡️ Next action:** done (your first two files came in on 20 Dec). No action needed.
