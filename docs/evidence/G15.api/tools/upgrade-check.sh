#!/bin/bash
# The G15 migration over data AI-3 left behind (backfilled ledger, billed_before, test list moved to grants). Destructive, so
# only ever on the disposable G15 replay. Usage, from the repository root: bash docs/evidence/G15.api/tools/upgrade-check.sh <replay directory>
set -euo pipefail
R=$(cd "$1" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
grep -q '^project_id = "fitlog_g15_replay"$' "$R/supabase/config.toml" || { echo 'not the G15 replay; refusing'; exit 1; }
DB=supabase_db_fitlog_g15_replay
psql_replay() { docker exec -i "$DB" psql -U postgres -d postgres -X -q -t -A -v ON_ERROR_STOP=1; }
pnpm exec supabase db reset --workdir "$R" --version 20270110090100 >/dev/null 2>&1
psql_replay < "$HERE/upgrade-before.sql"
pnpm exec supabase migration up --workdir "$R" >/dev/null 2>&1
out=$(psql_replay < "$HERE/upgrade-after.sql")
echo "$out"
if diff <(echo "$out") "$HERE/upgrade-expected.txt"; then echo 'upgrade check passed'; else echo 'upgrade check FAILED'; exit 1; fi
