#!/bin/bash
# A private copy of the database on this computer, to try migrations on. It holds the structure, the public lists (places, acts,
# shows, matches) and one made-up admin. There are no members, messages or passwords in it, and nothing here can reach the live database.
#   tools/localdb/make.sh [schema.sql]     once: makes the template "cn0" (about a minute)
#   tools/localdb/fresh.sh [file ...]      as often as you like: a fresh copy "cn" with the given migrations, then the checks
# Without a schema.sql it downloads the newest "Database structure snapshot" from GitHub (made every Monday; run that workflow by hand
# first if the structure changed since).
set -euo pipefail
cd "$(dirname "$0")"; . ./where.sh
if [ -d "$CNDB" ]; then echo "$CNDB is there already. Start it with: $START"; exit 1; fi
T=$(mktemp -d); chmod 755 "$T"; SCHEMA=${1:-$T/schema.sql}
if [ $# -eq 0 ]; then
  id=$(gh api 'repos/RageMasterRyan/Cyprus-Nights/actions/artifacts?name=schema&per_page=1' -q '.artifacts[0].id')
  gh api "repos/RageMasterRyan/Cyprus-Nights/actions/artifacts/$id/zip" > "$T/schema.zip"; python3 -I -m zipfile -e "$T/schema.zip" "$T"
fi
install -d -o postgres -g postgres "$CNDB"
su postgres -s /bin/bash -c "$BIN/initdb -D $CNDB/data -U postgres -A trust -E UTF8 --locale=C.UTF-8 > /dev/null"
su postgres -s /bin/bash -c "$START"
$P -d postgres -c "create database cn0"
$P -d cn0 -v ON_ERROR_STOP=1 -f base.sql > /dev/null
$P -d cn0 -f "$SCHEMA" 2>&1 | grep "ERROR" | grep -v 'transaction_timeout\|schema "public" already exists' | head -20 || true
python3 -I fill.py
echo "Ready. Next: tools/localdb/fresh.sh supabase/migrations/NNN_name.sql"
