# Cyprus Nights

A nightlife app for Cyprus: bars and entertainers, their schedules, verified-visit reviews, a map and a heat map. Started in Paphos; the database already holds 106 venues across all five districts.

This folder is a handoff from a long chat session. **Start with `HANDOFF.md`**, then `CLAUDE.md`.

## What is here
- `src/app_head.html`, `src/js/ (one script split into numbered files)`: the whole prototype (vanilla JS, no framework). `./build.sh` joins them into `public/index.html`.
- `public/`: the built app plus its data files (map vectors from Overture Maps, `venues.json`, `bg.jpg`).
- `archive/data/` (old, not used by the app): discovery-database CSVs, `build_venues.py` (CSV to `public/data/venues.json`), `seed_export.json`, the entertainment spreadsheet.
- `supabase/`: schema, functions and seed SQL for the real backend (already applied to the Supabase project, see HANDOFF).
- `tests/`: `smoke.js` (the checks run before every upload), `walkthrough.js`, and `harness.js` (shared set-up).
- `docs/FEATURES.md`: detailed notes and owner decisions per feature. `archive/`: old material, not used.

## Run it
```
cd public && python3 -m http.server 8765      # then open http://localhost:8765
./build.sh                                     # after editing src/
python3 archive/data/make_seed_sql.py  # old: regenerate archive/seed.sql
```
Checks: `node tests/smoke.js` (all), `ONLY=word node tests/smoke.js` (just matching checks), `node tests/walkthrough.js` (screenshots and a list of small buttons, overflow and errors in tests/out/).

## Status in one line
Live closed beta at https://cyprusnights.com with a real Supabase backend and a beta Android app. See HANDOFF.md.
