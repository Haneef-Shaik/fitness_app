#!/bin/bash
# PL-1 dry run, step 3: the rest of `pnpm backend:test` on the disposable stack (the unit tests ran in step 2;
# their only two failures assert the real 55321 URL and project_id, which this clone moved on purpose).
set -u
REPO="$1"; BEFORE="$2"
cd "$REPO"
export CI=1 GITHUB_ACTIONS=true GITHUB_EVENT_NAME=push GITHUB_EVENT_PATH="$REPO/../event.json"
export FITLOG_BASE_REF="$BEFORE" FITLOG_CONTRACT_BASELINE="$BEFORE"
for s in check-sql-sources verify verify-gym verify-freeze-projection verify-freezes verify-contracts verify-fixtures; do
  echo "== node scripts/backend/$s.mjs"; node "scripts/backend/$s.mjs" 2>&1 | cut -c1-260; echo "-- exit ${PIPESTATUS[0]}"
done
