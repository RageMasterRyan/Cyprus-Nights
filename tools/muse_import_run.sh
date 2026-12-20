#!/usr/bin/env bash
# The whole Muse import, run by .github/workflows/muse-import.yml after it checks out main.
# Why a script and not workflow steps: a push to muse-data runs the workflow file AS IT IS ON muse-data, which only
# changes when someone updates that branch. Keeping every step here, on main, means a fix to the import goes live
# for Muse's next upload without touching muse-data. Keep the workflow file a thin wrapper that only calls this.
#
# For each file in muse/inbox/ on muse-data not answered yet:
#   1. refresh muse/app/ so the check compares with the app as it is right now,
#   2. check the file (tools/muse_check.py), plan it (tools/muse_auto.py), run the plan in the database (public._muse_run),
#   3. write muse/results/<run_id>.json, then refresh muse/app/ and muse/app/decisions.json, and commit them to main.
# Muse's files are only ever read as data: run_ids are checked against a strict pattern, and the plan reaches the
# database as one dollar-quoted value. Needs DB_URL (the SUPABASE_DB_URL secret) and RUNNER_TEMP.
set -euo pipefail
[ -n "${DB_URL:-}" ] || { echo "::error::The SUPABASE_DB_URL secret is missing (see BACKUPS.md)"; exit 1; }
DB_URL=$(printf '%s' "$DB_URL" | tr -d '\r\n\t ')   # copy-and-paste can add an invisible line break (same as backup.yml)
export DB_URL
T="${RUNNER_TEMP:-$(mktemp -d)}"
command -v psql >/dev/null || { sudo apt-get update -q && sudo apt-get install -y -q postgresql-client; }

mkdir -p "$T/md" "$T/work"
if git fetch -q origin muse-data; then git archive FETCH_HEAD muse/inbox | tar -x -C "$T/md" || true; fi
find "$T/md" -name '*.json' | sort

python3 -I tools/muse_export.py muse/app

W="$T/work"; answered=()
while IFS= read -r -d '' f; do
  run=$(python3 -I -c 'import json,re,sys
try: r = json.load(open(sys.argv[1], encoding="utf-8")).get("run_id", "")
except Exception: r = ""
print(r if isinstance(r, str) and re.fullmatch(r"(daily|health)-\d{4}-\d{2}-\d{2}(-[a-z0-9]{1,2})?", r) else "")' "$f")
  if [ -z "$run" ]; then
    run="unreadable-$(basename "$f" .json | tr 'A-Z' 'a-z' | tr -cd 'a-z0-9-' | cut -c1-40)"
    [ -f "muse/results/$run.json" ] && continue
    python3 -I tools/muse_check.py "$f" --out "$W/$run.res.json" || true
    python3 -I tools/muse_auto.py plan "$f" "$W/$run.res.json" "$W/$run.plan.json" muse/app
    python3 -I tools/muse_auto.py report "$W/$run.res.json" "$W/$run.plan.json" /dev/null "muse/results/$run.json"
    answered+=("$run"); continue
  fi
  [ -f "muse/results/$run.json" ] && { echo "$run: answered already"; continue; }
  echo "::group::$run"
  python3 -I tools/muse_check.py "$f" --out "$W/$run.res.json" || true
  python3 -I tools/muse_auto.py plan "$f" "$W/$run.res.json" "$W/$run.plan.json" muse/app
  reply=/dev/null
  if ! python3 -I -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1])).get("unusable") else 1)' "$W/$run.plan.json"; then
    python3 -I tools/muse_auto.py sql "$W/$run.plan.json" > "$W/$run.sql"
    psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$W/$run.sql" > "$W/$run.reply.json"
    reply="$W/$run.reply.json"
  fi
  python3 -I tools/muse_auto.py report "$W/$run.res.json" "$W/$run.plan.json" "$reply" "muse/results/$run.json"
  echo "::endgroup::"; answered+=("$run")
done < <(find "$T/md" -name '*.json' -print0 | sort -z)
echo "Files answered: ${#answered[@]}"

python3 -I tools/muse_export.py muse/app
psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 -c "select public._muse_decisions(30)" > "$T/dec.json"
python3 -I -c 'import json,sys,datetime
d = json.load(open(sys.argv[1]))
json.dump({"made": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"), "what": "What the owner decided about changes held for them in the last 30 days", "decisions": d},
          open("muse/app/decisions.json", "w"), ensure_ascii=False, indent=1)' "$T/dec.json"

git config user.name "cyprus-nights-bot"
git config user.email "github-actions[bot]@users.noreply.github.com"
git add muse/results muse/app
if git diff --cached --quiet; then echo "Nothing new."; exit 0; fi
if [ ${#answered[@]} -gt 0 ]; then msg="Muse import: answers for ${answered[*]}"; else msg="Muse import: refreshed app files"; fi
git commit -q -m "$msg"
for i in 1 2 3; do git pull --rebase -q && git push -q && exit 0; sleep 10; done; exit 1
