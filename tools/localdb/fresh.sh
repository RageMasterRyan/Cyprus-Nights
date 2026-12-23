#!/bin/bash
# A fresh private copy "cn" with these migrations on top. Prints only errors, then every check that fails (nothing = all good).
cd "$(dirname "$0")"; . ./where.sh; ROOT=$(cd ../.. && pwd); FILES=(); for f in "$@"; do FILES+=("$(cd - > /dev/null; realpath "$f")"); done
[ -S "$CNDB/.s.PGSQL.$CNPORT" ] || su postgres -s /bin/bash -c "$START" > /dev/null
$P -d postgres -c "drop database if exists cn" -c "create database cn template cn0" 2>&1 | grep -v NOTICE
for f in "${FILES[@]}"; do $P -d cn -v ON_ERROR_STOP=1 -1 -f "$f" 2>&1 | grep -v "NOTICE\|^$" | head -8; done
$P -d cn -At -F ' | ' -f "$ROOT/tests/doubles.sql" -f "$ROOT/tests/places.sql"
$P -d cn -f "$ROOT/tests/scenarios.sql" 2>&1 | grep "FAIL\|ERROR"
echo "Done. Look around with: $P -d cn"
