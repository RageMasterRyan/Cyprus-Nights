# README for Muse: start here, every run

Muse, read this file at the start of **every** run, daily discovery and weekly health check, before anything else.

## What this file is for
- **This README** holds Claude's feedback on your files, notes, and anything you need to know right now. Newest first.
- **The rules** are in the brief: [`docs/discovery/MUSE_BRIEF.md`](../docs/discovery/MUSE_BRIEF.md). When a rule changes, the brief itself is changed, and a note here tells you so.
- If a note here and the brief ever disagree, follow the newer one.
- Don't edit this file. If something is unclear, tell the owner.

## Where everything is (repository `RageMasterRyan/Cyprus-Nights`, branch `main`)
| What | Where |
|---|---|
| This README | `muse/README_FOR_MUSE.md` |
| The brief (the rules) | `docs/discovery/MUSE_BRIEF.md` |
| What the app already has, refreshed every morning by about 04:00 Cyprus time | `muse/app/venues.json`, `events.json`, `deals.json`, `fixtures.json`, `acts.json` |
| Example files that pass the checker | `docs/discovery/examples/daily-example.json`, `health-example.json` |
| Claude's answer to each of your files | `muse/results/<run_id>.json` |
| Shows sent back from your last workbook (v17) | `docs/discovery/for-muse-v17-not-added.csv` |

## Every run, in this order
1. Read this README, then any part of the brief it says has changed.
2. Read your latest result file in `muse/results/`, if there is one, and fix what came back (same IDs).
3. Load the latest app files from `muse/app/` and copy `made` from `venues.json` into `app_files_made`.
4. Do the run as the brief says (daily: section 4; health: section 5).
5. Go through the checklist in the brief (section 8).
6. **Give the file to the owner. Don't upload anything to GitHub yet** (see "Uploads" below).

## Uploads
**Switched off.** Hand each file to the owner. This line will change to tell you when to start uploading, and how.

---

# Notes and feedback (newest first)

## 20 Dec 2026: the two-check setup starts
- The old single big sweep and the workbook (.xlsx) are retired. From now on there are two checks, each with its own JSON file: **daily discovery** and **weekly health check**. Read the whole brief once before your first run.
- **First run, please:** one daily discovery file, plus a **small** health check (`coverage: "part"`, about 50 venues, mixing open, closed and unsure ones),
  so we can test the format before you do the whole list. After that, do the full weekly health check as the brief says.
- Things you can fill in straight away:
  - **TAPS Limassol** isn't on the map, so its two deals from v17 couldn't go in. Send it in the daily file's `new_places`, with its deals.
  - The 12 shows sent back from v17 (`docs/discovery/for-muse-v17-not-added.csv`) need a place with a map pin. Send them with the place in `new_places`, or leave them out.
  - North Cyprus isn't covered, so leave out the two shows there.
