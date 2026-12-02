#!/bin/bash
# PL-1 attempt 3: run the backend job's stack, diff and lint steps with the LINUX Supabase CLI, inside a Linux
# container on the local Docker engine, on a DISPOSABLE project (never the shared fitlog_rebuild_20261017 stack).
#   $1  the worktree (source of the clone)   $2  an empty scratch directory   $3  output log
# The clone moves project_id to fitlog_pl1_linux_20261203 and every 553xx port to 573xx, so nothing it starts
# or reads can be the shared stack; the script refuses to go on if a shared reference is left.
set -u
SRC="$1"; DIR="$2"; OUT="$3"
REPO="$DIR/repo"
git clone --quiet --no-local "$SRC" "$REPO" || exit 3
cd "$REPO" || exit 3
git remote remove origin
sed -i '' -e 's/^project_id = "fitlog_rebuild_20261017"/project_id = "fitlog_pl1_linux_20261203"/' \
  -e 's/= 553\([0-9][0-9]\)$/= 573\1/' -e 's/^inspector_port = 8183/inspector_port = 8383/' supabase/config.toml
sed -i '' -e 's/127\.0\.0\.1:55321/127.0.0.1:57321/g' -e 's/supabase_db_fitlog_rebuild_20261017/supabase_db_fitlog_pl1_linux_20261203/g' \
  scripts/backend/*.mjs scripts/ci/*.mjs
if grep -nE '553[0-9]{2}|fitlog_rebuild_20261017' supabase/config.toml scripts/backend/*.mjs scripts/ci/*.mjs | grep -v '\.test\.mjs' | grep -v '^supabase/config.toml:.*#'; then
  echo "REFUSING: a shared-stack reference is left"; exit 3
fi
# Inside: Node 22 on Debian (glibc, like ubuntu-latest), pnpm from the lockfile's packageManager, the docker CLI
# for `docker exec` (replay), and the CI environment the workflow sets.
docker run --rm --network host \
  -v /var/run/docker.sock:/var/run/docker.sock -v "$REPO:$REPO" -w "$REPO" \
  -e CI=1 -e GITHUB_ACTIONS=true \
  node:22-bookworm bash -c '
    set -u
    step() { echo "== $*"; "$@"; echo "-- exit $?"; }
    apt-get update -qq > /dev/null && apt-get install -y -qq docker.io > /dev/null 2>&1; echo "docker cli: $(docker --version 2>&1 | head -1)"
    corepack enable > /dev/null 2>&1
    step pnpm install --frozen-lockfile --strict-peer-dependencies --reporter=silent
    echo "== pnpm exec supabase start > /dev/null"; pnpm exec supabase start > /dev/null; echo "-- exit $?"
    step node scripts/ci/backend-ci.mjs replay
    step node scripts/ci/backend-ci.mjs diff
    step node scripts/ci/backend-ci.mjs lint
    echo "== uname: $(uname -sm)"
    pnpm exec supabase stop --no-backup > /dev/null 2>&1; echo "stopped: $?"
  ' > "$OUT" 2>&1
echo "done: $OUT"
