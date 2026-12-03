#!/bin/bash
# PL-1 dry run of backend-ci.yml's steps before the install, in the scratch clone, with the env GitHub sets.
set -u
REPO="$1"; BEFORE="$2"
cd "$REPO"
printf '{"before":"%s","after":"%s","ref":"refs/heads/main"}\n' "$BEFORE" "$(git rev-parse HEAD)" > ../event.json
export CI=1 GITHUB_ACTIONS=true GITHUB_EVENT_NAME=push GITHUB_EVENT_PATH="$REPO/../event.json"
export FITLOG_BASE_REF="$BEFORE" FITLOG_CONTRACT_BASELINE="$BEFORE"
step() { echo "== $*"; "$@"; echo "-- exit $?"; }
step node scripts/ci/workflow-guard.mjs
step node scripts/ci/backend-ci.mjs base
node --test scripts/ci/*.test.mjs > ../ci-tests.log 2>&1; echo "== node --test scripts/ci/*.test.mjs"; grep -E '^# (tests|pass|fail)' ../ci-tests.log; echo "-- exit $?"
step node scripts/ci/backend-ci.mjs vendored
step node scripts/ci/backend-ci.mjs local-main
step git rev-parse refs/heads/main
