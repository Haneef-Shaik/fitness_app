#!/bin/bash
# PL-1 dry run, step 2: backend-ci.yml's install and stack steps on a DISPOSABLE project in the scratch clone.
# Only the clone is edited: project_id and every 553xx port move to 573xx, and the scripts' hard-coded
# 55321 / container name follow, so nothing can reach the shared fitlog_rebuild_20261017 stack.
set -u
REPO="$1"; BEFORE="$2"; OUT="$3"
cd "$REPO"
# Refuse anything but a scratch clone made by dryrun-setup.sh, which removed its origin remote.
if git remote get-url origin > /dev/null 2>&1; then echo "REFUSING: $REPO has an origin remote, so it is not the scratch clone"; exit 3; fi
sed -i '' -e 's/^project_id = "fitlog_rebuild_20261017"/project_id = "fitlog_pl1_ci_20261202"/' \
  -e 's/= 553\([0-9][0-9]\)$/= 573\1/' -e 's/^inspector_port = 8183/inspector_port = 8383/' supabase/config.toml
sed -i '' -e 's/127\.0\.0\.1:55321/127.0.0.1:57321/g' -e 's/supabase_db_fitlog_rebuild_20261017/supabase_db_fitlog_pl1_ci_20261202/g' \
  scripts/backend/*.mjs scripts/ci/*.mjs
if grep -rnE '553[0-9]{2}|fitlog_rebuild_20261017' supabase/config.toml scripts/backend/*.mjs scripts/ci/*.mjs | grep -v '\.test\.mjs' | grep -v '^supabase/config.toml:.*#'; then
  echo "REFUSING: a shared-stack reference is left"; exit 3
fi
export CI=1 GITHUB_ACTIONS=true GITHUB_EVENT_NAME=push GITHUB_EVENT_PATH="$REPO/../event.json"
export FITLOG_BASE_REF="$BEFORE" FITLOG_CONTRACT_BASELINE="$BEFORE"
step() { echo "== $*"; local t0=$SECONDS; "$@"; local rc=$?; echo "-- exit $rc ($((SECONDS - t0))s)"; return 0; }
{
  step pnpm install --frozen-lockfile --strict-peer-dependencies --prefer-offline --reporter=silent
  echo "== pnpm exec supabase start > /dev/null"; t0=$SECONDS; pnpm exec supabase start > /dev/null; echo "-- exit $? ($((SECONDS - t0))s)"
  step node scripts/ci/backend-ci.mjs replay
  step node scripts/ci/backend-ci.mjs diff
  step node scripts/ci/backend-ci.mjs lint
  step pnpm backend:test
} > "$OUT" 2>&1
# Run dryrun-verify.sh now if wanted; afterwards stop this disposable project only, keeping no data:
#   (cd "$REPO" && pnpm exec supabase stop --no-backup)
echo done
