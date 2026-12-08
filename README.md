# Cyprus Nights (Paphos Nights)

A nightlife app for Cyprus: bars and entertainers, their schedules, verified-visit reviews, a map and a heat map. Started in Paphos; the database already holds 106 venues across all five districts.

This folder is a handoff from a long chat session. **Start with `HANDOFF.md`**, then `CLAUDE.md`.

## What is here
- `src/app_head.html`, `src/module.js`: the whole prototype (vanilla JS, no framework). `./build.sh` joins them into `public/index.html`.
- `public/`: the built app plus its data files (map vectors from Overture Maps, `venues.json`, `bg.jpg`).
- `data/`: discovery-database CSVs, `build_venues.py` (CSV to `public/data/venues.json`), `seed_export.json`, the entertainment spreadsheet.
- `supabase/`: schema, functions and seed SQL for the real backend (already applied to the Supabase project, see HANDOFF).
- `tests/`: Playwright scripts used to check flows (serve `public/` on port 8765 first).

## Run it
```
cd public && python3 -m http.server 8765      # then open http://localhost:8765
./build.sh                                     # after editing src/
python3 data/make_seed_sql.py                  # regenerate supabase/seed.sql
```
Tests: `pip install playwright`, then `python3 tests/t20.py` (needs Chrome; the scripts point at /usr/bin/google-chrome with --no-sandbox, adjust as needed). Some older assertions assume the sign-in flow, see HANDOFF.

## Status in one line
The prototype is complete and runs on invented test data with fake sign-in. The Supabase database exists and is seeded, but the app is not wired to it yet.
