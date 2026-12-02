#!/bin/bash
# PL-1 attempt 3: the commands of `pnpm backend:test` with the Linux CLI and no AI-agent variable, as on a GitHub
# runner, on the disposable clone linux-repro.sh made. The unit tests run too; in this clone two of them fail by
# design, because they assert the real 55321 URL and project_id, which the clone moved.
#   $1  the clone ($DIR/repo)   $2  the trusted base commit   $3  output log
set -u
REPO="$1"; BASE="$2"; OUT="$3"
cd "$REPO" || exit 3
if git remote get-url origin > /dev/null 2>&1; then echo "REFUSING: not the scratch clone"; exit 3; fi
grep -q '^project_id = "fitlog_pl1_linux_20261203"' supabase/config.toml || { echo "REFUSING: not the disposable project"; exit 3; }
git branch -f main "$BASE" > /dev/null 2>&1
docker run --rm --network host \
  -v /var/run/docker.sock:/var/run/docker.sock -v "$REPO:$REPO" -w "$REPO" \
  -e CI=1 -e GITHUB_ACTIONS=true -e FITLOG_BASE_REF="$BASE" -e FITLOG_CONTRACT_BASELINE="$BASE" \
  node:22-bookworm bash -c '
    set -u
    apt-get update -qq > /dev/null && apt-get install -y -qq docker.io > /dev/null 2>&1
    git config --global --add safe.directory "$PWD"
    corepack enable > /dev/null 2>&1
    pnpm exec supabase start > /dev/null 2>&1; echo "start exit $?"
    node --test scripts/backend/*.test.mjs > /tmp/unit.log 2>&1; grep -E "^not ok|^# (tests|pass|fail)" /tmp/unit.log
    grep -A14 "^not ok 18" /tmp/unit.log | cut -c1-240
    for s in check-sql-sources verify verify-gym verify-freeze-projection verify-freezes verify-contracts verify-fixtures; do
      echo "== node scripts/backend/$s.mjs"; node "scripts/backend/$s.mjs" 2>&1 | cut -c1-200; echo "-- exit ${PIPESTATUS[0]}"
    done
    pnpm exec supabase stop --no-backup > /dev/null 2>&1; echo "stopped: $?"
  ' > "$OUT" 2>&1
echo "done: $OUT"
