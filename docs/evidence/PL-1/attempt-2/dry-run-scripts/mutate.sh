#!/bin/bash
# Mutation check: drop EXPO_OFFLINE=1 from mobile-ci.yml, run the pin test, restore (also on interrupt).
set -u
ROOT="$1"
OUT="$2"
WF="$ROOT/.github/workflows/mobile-ci.yml"
KEEP="$(mktemp)"
cp "$WF" "$KEEP"
restore() { cp "$KEEP" "$WF"; }
trap restore EXIT INT TERM
sed -i '' 's/- run: EXPO_OFFLINE=1 pnpm/- run: pnpm/' "$WF"
( cd "$ROOT" && node --test --test-name-pattern="PL-1 attempt 2" scripts/ci/ci-guard.test.mjs ) > "$OUT" 2>&1
echo "test exit=$?" >> "$OUT"
restore
trap - EXIT INT TERM
if cmp -s "$KEEP" "$WF"; then echo restored; else echo "NOT RESTORED: check $WF"; fi
rm -f "$KEEP"
