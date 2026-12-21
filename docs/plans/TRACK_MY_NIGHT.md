# Track my night: agreed plan (21 Dec 2026, build on Thursday 24 Dec)

Dev note #27. Decided with the owner; build it as written. Anything marked OPEN still needs the owner's answer.

## What it is
A "🌙 Track my night" button on the map (Android app only; on the website it says "Get the app to track your night").
It records where the person goes, checks them in and out of places automatically, and next day shows "Your night":
a timeline of places with times, the route on the map, and review buttons for each place.

## Starting, changing, stopping
- Tapping "Track my night" opens a popup asking **what time to stop** (they pick; suggest 06:00). Tracking stops by itself then.
- Tapping it again while tracking opens the same popup: **change the stop time** or **stop now**.
- Notification 15 minutes before the stop time: "Tracking stops at 03:00. Extend?"
- Next morning: notification "See your night".
- First use only: a clear screen saying what is recorded, that it's stored on our server, how long it's kept and how to delete it. They must agree.

## Recording
- Position stored **on our server** (so they can see it from a computer next day if the phone is lost), in a new table (e.g. night_tracks / night_points) with row-level security: only the owner, plus anyone they shared with while sharing is on.
- Battery: record often while moving, much less while still; use the existing background-location plugin and its foreground notification ("Tracking your night until 03:00"). Do whatever saves battery without losing accuracy.
- Phone going quiet: keep the last known position and its time.
- **Storage and load (estimated 21 Dec 2026):** phones send points in batches every 1-2 minutes (fewer requests, less battery). When a night ends, compress its points into one row holding an encoded polyline with timestamps (~5 KB a night instead of ~50 KB) and delete the raw points. At that size the Pro plan's 8 GB holds over a million nights; 1,000 people tracking at once is only ~10-15 small writes a second.

## Automatic check-in and check-out
- Inside a place's check-in range for **5 minutes** and not checked in anywhere → check in automatically (same server rule as start_visit).
- Leaving → check out automatically.
- The stay still verifies at **15 minutes** as now; points only come with verification (stops farming by walking past bars).
- Check-ins that never get verified are shown on stamps/history as **"Auto checked in"**.

## Sharing (optional, chosen each night)
- Share live with **selected friends** in the app.
- A **private link** for people not on the app (e.g. a partner): its own page with no other links or menus, showing where they are, "last updated N minutes ago", phone battery level, and **exactly when tracking stops automatically**.
- Link is long and unguessable, can be switched off any time, shows nothing once tracking ends, and is marked noindex.
- Share page says it is not an emergency service and has a 112 button.

## Keeping the data (GDPR: Cyprus is in the EU)
- We must state what we keep, why and for how long, and allow deletion. "At our discretion" is not allowed.
- Agreed approach: keep trails **until the person deletes that night or closes their account**; say so plainly on the first-use screen and in privacy.html and terms.html.
- They can delete any single night. Account deletion deletes all trails.
- Trails are never shown to bar owners or used in stats.
- **Anonymous stats (decided 21 Dec 2026):** we may later use trails for anonymous stats (e.g. busiest streets or areas). Say this plainly from day one on the first-use screen and in privacy.html: only combined, anonymous figures, never anything that shows one person's movements, and never shared with bar owners or anyone else as individual data.
- **The person is in full control (owner's words):** they choose exactly when they are and aren't tracked; nobody sees their trail except the people they choose to share it with; they can delete it at will.
- **Cyprus Nights admin access (decided 21 Dec 2026):** the admin team can see tracked nights for troubleshooting, support and making the anonymous stats. Say this plainly in privacy.html and on the first-use screen (e.g. "The Cyprus Nights team can see your tracked nights when needed to fix problems or answer your support requests, and to make anonymous stats. We never show or give them to anyone else."). Build it as an admin-only security-definer function with an is_admin() check (not a read policy), and record every look in the admin activity log (who, whose night, when), so access is accountable. "Never shared" means never given to anyone outside Cyprus Nights except the people the user chose.
- **Deleting must be very easy:** a "Delete this night" button on each night, plus "Delete all my tracked nights" in account settings. Before deleting, warn clearly: "This can't be undone. Once you confirm, this night's route is gone for good and we can't get it back." Then actually delete the rows (no soft delete for trails). Deleted nights are also left out of any anonymous stats made afterwards.
- Make sure the privacy text is true to what the code does: if a backup still holds deleted rows for a while, say how long (backups roll off after N days).

## Also needed
- privacy.html and terms.html updates; tester guide mention.
- "Your night" page must work well on a computer.
- **Same new app version: make it a proper release build (decided 21 Dec 2026).** Turn on code shrinking/minifying and resource shrinking, sign with the permanent release key, aim for ~3-5 MB instead of today's 10 MB debug APK. Publish it as a GitHub Release (not inside the website), point public/app/latest.json and the "Get the app" button at the release asset, then `git rm public/app/cyprus-nights.apk`, and update HANDOFF and FEATURES. Bump versionCode/versionName so existing installs see the update.
- New Android app version (native changes) and the Google Play background-location declaration (may need a short video; can take days, so start it as soon as the build works).
- Smoke tests for: stop-time popup, change/stop popup, auto check-in label, share link page, delete a night.

## Capacity (21 Dec 2026): we are on Supabase's FREE plan
Free plan limits: 500 MB database, 1 GB file storage, 5 GB downloads a month.
- Track my night at ~5 KB a night fits easily (500 MB holds ~90,000 nights).
- The real first limit is downloads: each app open takes ~1 MB, so ~5,000 opens a month. Two fixes, also in Admin dev notes #28 and #29, should go in with or soon after this build:
  1. **Save the bar and show lists on the phone and download only changes** (dev note 28). Cuts an open to a few KB.
  2. **Shrink review videos on the phone to ~5 MB** before upload (dev note 29). Videos can be 50 MB now; 1 GB storage is ~20 of them.
- When real users arrive, move to Pro ($25/month: 8 GB database, 100 GB storage, 250 GB downloads). Next step after that is a bigger database server (Small ~$15/month extra).
