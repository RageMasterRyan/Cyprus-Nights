# Backups

Every night at about 2:23am Cyprus time, GitHub runs **Nightly backup** (`.github/workflows/backup.yml`). It:

1. downloads the whole database (the app's tables, sign-in accounts and the storage file list),
2. downloads the files in public storage (review photos and pictures),
3. locks everything with the backup password (AES-256), and
4. keeps that night's copy for 30 days.

The repository is public, so the copy is only ever stored locked. Without the backup password it's useless.

## Settings (GitHub → Settings → Secrets and variables → Actions)

- `SUPABASE_DB_URL`: the database connection string from Supabase (Connect → Session pooler), with the database password filled in.
- `BACKUP_PASSWORD`: the backup password. **Keep a copy somewhere safe. If it's lost, the backups can't be opened.**

## Downloading a backup

GitHub → Actions → Nightly backup → pick a night → Artifacts → download. You get a `.zip` holding `cyprus-nights-backup-YYYY-MM-DD.tar.gz.gpg`.

## Opening one (needs a computer)

    gpg --decrypt cyprus-nights-backup-YYYY-MM-DD.tar.gz.gpg > backup.tar.gz   # asks for the backup password
    tar -xzf backup.tar.gz

Inside: `database.dump` (full copy), `public-schema.sql.gz` (readable copy of the app's tables), `row-counts.txt`, and `files/`.

## Restoring

Restoring overwrites live data, so it's done by hand, carefully: into a fresh Supabase project, or table by table, with
`pg_restore --no-owner --no-privileges --data-only -d "<connection string>" database.dump` (data only, because the structure already exists from `supabase/*.sql`).
Secrets kept in the Supabase Vault (push keys, timer secret) are not in the backup; they're recreated automatically or set up again.

## Notes

- GitHub pauses scheduled jobs in a repository with no activity for 60 days. Any upload restarts them.
- GitHub emails the account owner if a backup fails.

## Nightly restore test
Each night, before the copy is locked, the job restores it into a throwaway database on GitHub's computer and checks that the main tables (bars, acts, events, reviews, accounts, visits, stamps, points, achievements, claims) have exactly as many rows as the live database. The result is shown on the run's summary page. If the test ever fails, the backup is still kept, but the run shows a warning.
