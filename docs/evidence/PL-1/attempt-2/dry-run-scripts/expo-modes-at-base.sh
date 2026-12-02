#!/bin/bash
# PL-1: on main 5255e35 (the commit whose hosted check failed), compare expo install --check online and offline.
# Runs only in a scratch clone made by dryrun-setup.sh (no origin remote).
set -u
REPO="$1"; BASE="$2"
cd "$REPO"
if git remote get-url origin > /dev/null 2>&1; then echo "REFUSING: not the scratch clone"; exit 3; fi
git checkout --quiet --detach "$BASE"
echo "== HEAD $(git rev-parse HEAD)"
pnpm install --frozen-lockfile --prefer-offline --reporter=silent; echo "-- install exit $?"
echo "== online: pnpm --filter @fitlog/mobile exec expo install --check"
pnpm --filter @fitlog/mobile exec expo install --check 2>&1 | grep -vE '^\s*$|ERR_PNPM|apps/mobile:$'; echo "-- exit ${PIPESTATUS[0]}"
echo "== offline: EXPO_OFFLINE=1 pnpm --filter @fitlog/mobile exec expo install --check"
EXPO_OFFLINE=1 pnpm --filter @fitlog/mobile exec expo install --check 2>&1 | grep -vE '^\s*$'; echo "-- exit ${PIPESTATUS[0]}"
