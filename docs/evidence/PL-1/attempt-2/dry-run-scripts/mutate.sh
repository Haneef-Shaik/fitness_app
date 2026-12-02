#!/bin/bash
# Mutation check: drop EXPO_OFFLINE=1 from mobile-ci.yml, run the pin test, restore.
set -u
ROOT="$1"
OUT="$2"
WF="$ROOT/.github/workflows/mobile-ci.yml"
KEEP="$(mktemp)"
cp "$WF" "$KEEP"
sed -i '' 's/- run: EXPO_OFFLINE=1 pnpm/- run: pnpm/' "$WF"
( cd "$ROOT" && node --test --test-name-pattern="PL-1 attempt 2" scripts/ci/ci-guard.test.mjs ) > "$OUT" 2>&1
echo "test exit=$?" >> "$OUT"
cp "$KEEP" "$WF"
rm -f "$KEEP"
cmp -s "$WF" "$ROOT/.github/workflows/mobile-ci.yml" && echo restored
