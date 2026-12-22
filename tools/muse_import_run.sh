#!/usr/bin/env bash
# The whole Muse import, run by .github/workflows/muse-import.yml after it checks out main.
# Why a script and not workflow steps: a push to muse-data runs the workflow file AS IT IS ON muse-data, which only
# changes when someone updates that branch. Keeping every step here, on main, means a fix to the import goes live
# for Muse's next upload without touching muse-data. Keep the workflow file a thin wrapper that only calls this.
#
# For each file in muse/inbox/ on muse-data not answered yet:
#   1. refresh muse/app/ so the check compares with the app as it is right now,
#   2. check the file (tools/muse_check.py), plan it (tools/muse_auto.py), send the plan to the database (public._muse_run),
#   3. write muse/results/<run_id>.json, then refresh muse/app/ and muse/app/decisions.json, and commit them to main.
# Muse's files are only ever read as data: run_ids are checked against a strict pattern, and the plan is sent as plain JSON.
#
# The import has no database password. GitHub gives each run a short-lived signed pass ("permissions: id-token: write" in the
# workflow), and the muse-import function (supabase/functions/muse-import) lets that pass do two things only: run a plan, and
# read the owner's decisions.
set -euo pipefail
T="${RUNNER_TEMP:-$(mktemp -d)}"
DOOR="https://wisabofypanacfgxlcmf.supabase.co/functions/v1/muse-import"
# ask <run|decisions> <answer file> [plan.json]
ask() {
  local pass try
  for try in 1 2 3; do
    pass=$(curl -fsS --max-time 30 -H "Authorization: Bearer $ACTIONS_ID_TOKEN_REQUEST_TOKEN" "$ACTIONS_ID_TOKEN_REQUEST_URL&audience=cyprus-nights-muse-import" | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["value"])') || { sleep $((try * 5)); continue; }
    echo "::add-mask::$pass"
    # a run that was cut off can be sent again safely: the database does nothing for a run_id it has already had
    curl -sS --fail-with-body --max-time 140 -X POST "$DOOR?do=$1" -H "Authorization: Bearer $pass" -H "Content-Type: application/json" --data-binary "@${3:-/dev/null}" > "$2" && return 0
    echo "The database didn't take it (try $try): $(head -c 400 "$2" 2>/dev/null)"; sleep $((try * 5))
  done
  echo "::error::The Muse import couldn't reach the database (see above)"; return 1
}
if [ -z "${ACTIONS_ID_TOKEN_REQUEST_URL:-}" ]; then
  # The copy of the workflow on muse-data hasn't been updated yet: the old way, with the full database password.
  [ -n "${DB_URL:-}" ] || { echo "::error::GitHub gave this run no pass: .github/workflows/muse-import.yml needs 'id-token: write' (on muse-data too)"; exit 1; }
  DB_URL=$(printf '%s' "$DB_URL" | tr -d '\r\n\t ')   # copy-and-paste can add an invisible line break (same as backup.yml)
  command -v psql >/dev/null || { sudo apt-get update -q && sudo apt-get install -y -q postgresql-client; }
  ask() {
    if [ "$1" = run ]; then python3 -I tools/muse_auto.py sql "$3" > "$T/run.sql"; else echo "select public._muse_decisions(30);" > "$T/run.sql"; fi
    psql "$DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$T/run.sql" > "$2"
  }
fi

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
    ask run "$W/$run.reply.json" "$W/$run.plan.json"
    reply="$W/$run.reply.json"
  fi
  python3 -I tools/muse_auto.py report "$W/$run.res.json" "$W/$run.plan.json" "$reply" "muse/results/$run.json"
  echo "::endgroup::"; answered+=("$run")
done < <(find "$T/md" -name '*.json' -print0 | sort -z)
echo "Files answered: ${#answered[@]}"

python3 -I tools/muse_export.py muse/app
ask decisions "$T/dec.json"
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
