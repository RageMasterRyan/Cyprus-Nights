# Muse's two scheduled tasks (copies of what the owner pasted into Muse)

Set up in Muse as two separate scheduled tasks. The rules themselves live in `MUSE_BRIEF.md` and `muse/README_FOR_MUSE.md`;
these prompts only say which check to run and where to start, so changing a rule never means editing the tasks.

## Task 1: Daily discovery, every day at 05:30 Cyprus time

```
Run the Cyprus Nights DAILY DISCOVERY check.

Repository: RageMasterRyan/Cyprus-Nights. Read from the branch main. Write only to the branch muse-data.

1. Read muse/README_FOR_MUSE.md first and do any "Next action" in its newest notes that you haven't done yet.
2. Read your latest daily result file in muse/results/ (the newest daily-*.json) and fix anything it sent back, keeping the same IDs.
3. Read muse/app/decisions.json and don't resend anything the owner already turned down.
4. Load muse/app/venues.json, events.json, deals.json, fixtures.json and acts.json. Copy "made" from venues.json into app_files_made.
5. Do the daily discovery exactly as docs/discovery/MUSE_BRIEF.md section 4 says: new and changed shows, sports showings, fixtures not covered by the app, and deals, for the next 60 days. Skip everything section 2 says the app already covers.
6. Go through the checklist in section 8 of the brief.
7. Upload one file, muse/inbox/daily/daily-YYYY-MM-DD.json (today's date, Cyprus time), to the branch muse-data, in one commit with the message "muse: <run_id>". If today's run_id was already used, add -b, -c and so on to both the run_id and the file name.
8. Wait about 10 minutes, then read muse/results/<run_id>.json on main and do its next_action.

If nothing new was found, still upload a file with empty lists, so the owner can see the check ran.
If the run fails part-way, upload nothing and run again.
```

## Task 2: Weekly health check, every Thursday at 10:00 Cyprus time

Thursday so the map is right before the weekend; the brief only needs it finished by Sunday night.

```
Run the Cyprus Nights WEEKLY HEALTH CHECK.

Repository: RageMasterRyan/Cyprus-Nights. Read from the branch main. Write only to the branch muse-data.

1. Read muse/README_FOR_MUSE.md first and do any "Next action" in its newest notes that you haven't done yet.
2. Read your latest health result file in muse/results/ (the newest health-*.json) and fix anything it sent back, keeping the same IDs.
3. Read muse/app/decisions.json and don't resend anything the owner already decided.
4. Load muse/app/venues.json and copy "made" into app_files_made.
5. Check every bar, taverna, restaurant and café in venues.json exactly as docs/discovery/MUSE_BRIEF.md section 5 says: open or closed, hours, pin, type, tags, links and calendar feed. Use the cheapest source that settles each place, and only look deeper when something changed or the place has no hours. Skip places already marked closed and owner-managed places as the brief says. Order: places with shows or deals coming up, then places with no hours, then the rest.
6. Look at the requests in muse/requests/ that aren't marked done, and include them.
7. Go through the checklist in section 8 of the brief.
8. Upload one file, muse/inbox/health/health-YYYY-MM-DD.json (today's date, Cyprus time), with coverage "full", to the branch muse-data, in one commit with the message "muse: <run_id>". If it would go over the safety limit in brief section 6, split it into several files with coverage "part" (run_id suffixes -b, -c and so on), each place in exactly one file.
9. Wait about 10 minutes, then read muse/results/<run_id>.json on main and do its next_action.

If the run can't finish, upload what's complete as coverage "part" and finish the rest in a second part before Sunday night.
```
