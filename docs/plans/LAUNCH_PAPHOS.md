# Paphos soft launch checklist

Written 22 Dec 2026. Tick items off as they are done (change `[ ]` to `[x]`).

**Goal:** Cyprus Nights is reliable enough in one district (Paphos) that the owner can hand it to friends, testers and bar owners without apologising for it. No new features until this list is done, except fixes for problems testers find.

**Where Paphos stands today** (from the live database, 22 Dec 2026)

| What | Now |
|---|---|
| Places on the map | 617 (214 bars, 220 restaurants, 79 cafés, 61 tavernas, 43 other venues) |
| Shows in the next 14 days | 224, at 66 places |
| Sports showings in the next 14 days | 156 |
| Taxi firms | 27 |
| Current deals | 3 |
| Places claimed by their owner | 0 |
| Places with a photo | 14 (all bars) |
| Places with no map pin | 33, of which 27 are "other venues" (halls, theatres) |
| Member accounts | 7 |

Legend: 👤 = only the owner can do this · 🤖 = Claude can do this in a session · 🧠 = Muse does this

---

## 1. Data you can trust (most important)

People forgive a plain app. They don't forgive turning up to a closed bar or a show that isn't on.

- [ ] 👤 Walk or drive the main strips (Kato Paphos harbour, Bar Street, Tombs of the Kings Road, Coral Bay, Peyia, Chloraka, the old town) and check each bar you pass in the app: is it there, is the pin on the right building, are the hours roughly right? Use the admin tools on the bar's page to fix or remove it on the spot.
- [x] 🤖 Pin the 27 unpinned "other venues" or hide the ones that are not real nightlife places. *(22 Dec: of the 33 unpinned places, 5 were pinned from OpenStreetMap (Markideio Theatre, Attikon, Stephanie in Tala, Salamiou and Pano Arodes village squares) and 17 with no pin and no upcoming shows were moved to Admin → Removed with the note "Launch tidy-up", so they can be restored.)*
- [ ] 👤 Drop a pin for the 11 places still unpinned, all with upcoming shows: Central Square, Bottles Cava and Ezousa Pool (Minthis Resort), the Nativity church hall, Phoenix Social Club, Royal Hills, St George Park new church, St Michael Hospice charity shop (Polemi), La Casa Tapas Bar, The Hunter Cafe Bar and Yoga Kala. Open each one's page → admin tools → set location, or remove it if it isn't a night out.
- [ ] 🧠 Muse weekly health check covers all Paphos places at least once before launch.
- [ ] 👤 Pick the 20 bars you'd send a friend to. Make sure each has correct hours, a photo, and this week's shows.
- [ ] 👤 For one week, check the Events list for Paphos each evening against what's actually happening. Write down every wrong one in a dev note. That tells us which sources are unreliable.
- [ ] 🤖 Fix or drop any listing source that keeps producing wrong shows.
- [ ] 👤 Add a few real happy hours and deals. Deals are what guests have to sign in for, and 3 isn't enough to make that worthwhile.
- [x] 🤖 Check that taxi firms' phone numbers work (format, not dead links) and hide any without a number. *(22 Dec: all 27 Paphos numbers are valid Cyprus numbers; 2 dead websites removed (Daphne Taxis, Pafos Union Taxi). Jack & Sons was listed twice; merged into one listing with the number from their own website (7000 5800).)*

## 2. Bar owners

Owners keep listings right for free, and they bring their customers. Five keen owners is worth more than fifty listings.

- [ ] 👤 Visit 5 to 10 bars you know and show the owner their listing on your phone. Give them an owner code from Admin on the spot.
- [ ] 👤 Leave them a check-in poster or table card (Owner tools → posters). Every scan is a new user.
- [ ] 👤 Ask each one: "What would make you update this every week?" Write the answers in a dev note.
- [ ] 🤖 Build the free owner verification (email code to the bar's own address, staff accounts, one-tap admin approval for weaker claims). Plan: docs/plans/OWNER_VERIFICATION.md. Needs the emails in section 3 first.
- [ ] 👤 Decide what you'll say if an owner asks "what does this cost?" (suggested: free during the launch, no promises after).

## 3. Email addresses

- [ ] 👤 Set up email forwarding at Porkbun for info@, admin@ and noreply@cyprusnights.com to your own inbox (steps were in the earlier chat and in docs/plans/OWNER_VERIFICATION.md).
- [ ] 👤 Create a free Resend account and add the DNS records it gives you, so the app can send email.
- [ ] 🤖 Put the support address on the privacy page, terms, the Help section and the store listings.

## 4. Legal and trust

I can't give legal advice. These are questions to answer, ideally with someone who knows Cyprus law.

- [ ] 👤 Decide who runs Cyprus Nights: you as an individual, or a company. The privacy page has to name them as the "data controller" under GDPR.
- [ ] 👤 Check whether you need to register anything with the Cyprus data protection commissioner for location tracking (Track my night, automatic visits).
- [ ] 👤 Read the privacy page and terms once yourself. If anything there isn't true, tell Claude and it gets fixed.
- [ ] 🤖 Add the controller's name and contact address to the privacy page once you decide.
- [ ] 👤 Decide on a minimum age (the app is about bars; 18+ is the safe default) and Claude adds it to sign-up and the terms.

## 5. Real-phone testing

Everything about tracking has only been tested in a simulator.

- [ ] 👤 Spend 3 real nights out using Track my night and automatic check-ins on your Android phone. Note: did visits verify? Did it stop when you left? How much battery did it use?
- [ ] 👤 Get 2 or 3 friends to do the same on different phones (at least one Samsung, which is strict about background apps).
- [ ] 👤 Try the website on an iPhone in Safari: sign in, check in, map, plans.
- [ ] 🤖 Fix whatever those nights turn up.

## 6. Testers

- [ ] 👤 Invite 20 to 50 people (friends, expats' Facebook groups, bar staff) with beta codes from Admin. Point them at the tester guide (cyprusnights.com/testers.html).
- [ ] 👤 After two weeks, look at Admin → Stats: how many came back a second week? That number matters more than sign-ups.
- [ ] 👤 Ask the 5 most active testers what they'd miss if the app vanished. That's your real feature list.

## 7. App stores (after the soft launch, but start early)

- [ ] 👤 Google Play developer account (one-off fee of about $25). Note: new personal accounts must run a closed test with at least 12 testers for 14 days before going public, so starting this during the soft launch saves two weeks later. The testers from section 6 can be those testers.
- [x] 🤖 Prepare the store listing text and the data safety form answers from the privacy page. *(docs/store/PLAY_STORE_LISTING.md. Screenshots are taken once the account exists.)*
- [ ] 👤 Apple App Store: needs an Apple developer account (about $99 a year) and a Mac to build. Leave until Android is live.

## 8. Before you invite anyone (final 10-minute check)

- [ ] Admin → App health shows no problems.
- [ ] Admin → Needs you is empty or nearly.
- [ ] Open the app signed out on a phone: the map loads quickly, Open now shows lit bars tonight, Events shows tonight's Paphos shows.
- [ ] Sign in with a new Google account: the welcome steps make sense, check-in works, Delete my account works.
- [ ] The nightly backup ran (GitHub → Actions → backup).

## What "launched" means

Paphos is launched when, for two weeks in a row:
- the Events list for tonight is right at least 9 times out of 10 when you spot-check it;
- at least 5 owners have signed in to their own bar;
- at least 20 people other than you have used it on a night out.

Then repeat for the next district (Limassol is the obvious one).
