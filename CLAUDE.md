# Instructions for Claude Code

Read `HANDOFF.md` first. It lists the product decisions the owner has already made; do not reopen them.

## Working rules
- The app's source is `src/app_head.html` plus `src/early.js` (runs first) plus `src/js/NN_*.js` (one script split by theme, joined in number order). Edit `src/`, never `public/index.html` or `public/night.html` (they are generated; the second one comes from `src/night.html`). Run `./build.sh` and fix any syntax error before testing.
- Keep it accessible: real buttons and labels, visible focus, no information carried by colour alone.
- All user-facing text is plain, friendly English. Cypriot place names keep their usual spelling.
- Anything described as test data must stay labelled as test data in the UI until the real backend replaces it.
- Never put secrets in the repo. The Supabase publishable (anon) key is safe in client code; the service-role key is not and must never be committed or shipped.
- Row-level security is the access-control layer. Do not loosen policies to make a feature work; add a security-definer function with explicit checks instead.
- The owner is not a developer. Explain decisions briefly, in plain language, and say clearly when a step needs them to do something (for example, a Google Cloud setting).

## Immediate next steps (in order)
1. DONE: repo RageMasterRyan/Cyprus-Nights, published by GitHub Actions to https://ragemasterryan.github.io/Cyprus-Nights/ (privacy.html and terms.html live there too).
2. DONE: Google sign-in works through Supabase Auth (fake accounts and test bypasses removed; profiles row is created on first sign-in).
3. DONE: the app reads and writes Supabase for venues, acts, shows, claims, reviews, owner and act tools, comments, cancellations, booking requests and pictures.
4. DONE: owner verification by one-time codes made in Admin (see docs/FEATURES.md).
5. DONE: the app reads venues only from the database, which already excludes the non-bar entries.
