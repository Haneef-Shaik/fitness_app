#!/bin/zsh
# SC-1 evidence: guard mutation checks. Each mutation breaks one guard in the source, runs the tests that should catch it,
# records KILLED (the tests failed, as they must) or SURVIVED, and restores the file from git before the next one.
# usage (from the repository root, with a clean tree for the files below): zsh docs/evidence/SC-1.review/tools/mutate.sh
set -u
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
M=$REPO/apps/mobile
L=src/features/training/logger
SURVIVED=0
mutate() {
  local name=$1 file=$2 from=$3 to=$4 tests=$5
  local target=$M/$file
  grep -qF -- "$from" $target || { echo "SETUP  $name: pattern not found in $file"; SURVIVED=$((SURVIVED + 1)); return; }
  FROM=$from TO=$to python3 -I -c 'import os,sys;p=sys.argv[1];s=open(p).read();open(p,"w").write(s.replace(os.environ["FROM"],os.environ["TO"],1))' $target
  if (cd $M && npx jest --no-watchman --silent ${=tests} >/dev/null 2>&1); then
    echo "SURVIVED  $name"; SURVIVED=$((SURVIVED + 1))
  else
    echo "KILLED    $name"
  fi
  git -C $REPO checkout -- $target
}
mutate "double-tap ref guard removed (use-set-commit)" $L/use-set-commit.ts \
  'if (committing.current || !instance || justCommitted()) return;' 'if (!instance || justCommitted()) return;' "$L/__tests__/logger-screen.test.tsx src/motion/__tests__/set-commit-feedback.test.tsx"
mutate "mutation id renewed before the durable write (double tap becomes two sets)" $L/use-set-commit.ts \
  'const id = mutation.current;' 'const id = Crypto.randomUUID();' "$L/__tests__/logger-screen.test.tsx src/motion/__tests__/set-commit-feedback.test.tsx"
mutate "feedback before the durable write (onDurable not awaited)" $L/use-set-commit.ts \
  'await store.logSet(' 'void store.logSet(' "$L/__tests__/logger-screen.test.tsx src/motion/__tests__/set-commit-feedback.test.tsx"
mutate "draft validation skipped (schema result ignored)" $L/set-draft.ts \
  'if (!candidate.success) return { ok: false };' 'if (!candidate.success) return { ok: true, input: candidate.data as never };' "$L/__tests__/set-draft.test.ts $L/__tests__/logger-screen.test.tsx"
mutate "Keep mine offered for every review" src/states/sync-review.ts \
  "return reviewReason(item) === 'anotherActive';" 'return true;' "src/states/__tests__/sync-review.test.ts src/states/__tests__/sync-review-screen.test.tsx"
mutate "review no longer first in the sync line" $L/logger-model.ts \
  "if (state.review || workout.syncState === 'conflict') return 'review';" '' "$L/__tests__/logger-model.test.ts $L/__tests__/logger-screen.test.tsx"
mutate "warm-ups counted for records" $L/live-record.ts \
  "new Set(['working', 'drop', 'failure'])" "new Set(['warmup', 'working', 'drop', 'failure'])" "$L/__tests__/live-record.test.ts"
mutate "every record celebrated (rewards for non-events)" $L/live-record.ts \
  "celebrate: beat.kind === 'maxLoad' || beat.kind === 'e1rm'," 'celebrate: true,' "$L/__tests__/live-record.test.ts $L/__tests__/logger-screen.test.tsx"
mutate "Finish blocked while a review is waiting" $L/LoggerView.tsx \
  'disabled={!hasSets}' 'disabled={!hasSets || line === '"'"'review'"'"'}' "$L/__tests__/logger-screen.test.tsx src/states/__tests__/sync-review-screen.test.tsx"
mutate "Finish allowed with no sets" $L/LoggerView.tsx \
  'disabled={!hasSets}' 'disabled={false}' "$L/__tests__/logger-screen.test.tsx"
mutate "mutation id not renewed after a durable write (every later set reuses it)" $L/use-set-commit.ts \
  'mutation.current = Crypto.randomUUID();
    committedAt' 'committedAt' "$L/__tests__/logger-screen.test.tsx"
mutate "footer double-tap window removed from Log set (superset partner logged)" $L/use-set-commit.ts \
  'if (committing.current || !instance || justCommitted()) return;' 'if (committing.current || !instance) return;' "$L/__tests__/logger-screen.test.tsx"
mutate "footer double-tap window removed from End rest" $L/LoggerView.tsx \
  'if (justCommitted()) return;' '' "$L/__tests__/logger-screen.test.tsx"
mutate "live sets left in sync order" $L/logger-model.ts \
  '.sort(' '.filter(() => true, ' "$L/__tests__/logger-model.test.ts"
mutate "a discarded workout shown as finished" $L/LoggerView.tsx \
  "if (!workout || workout.status === 'discarded')" 'if (!workout)' "$L/__tests__/logger-screen.test.tsx"
mutate "negative e1RM gain shown" $L/live-record.ts \
  '&& e1rm > before.e1rmKg ?' '?' "$L/__tests__/live-record.test.ts"
mutate "record bars always compare e1RM" $L/live-record.ts \
  "? [before.loadKg, loadKg]" "? [before.e1rmKg, e1rm]" "$L/__tests__/live-record.test.ts"
mutate "End rest opens no double-tap window" $L/LoggerView.tsx \
  "        markFooterChange();" "" "$L/__tests__/logger-screen.test.tsx"
mutate "Keep going dismissed by the second tap of a double tap" $L/LoggerView.tsx \
  "if (!justCommitted()) setCelebration(null);" "setCelebration(null);" "$L/__tests__/logger-screen.test.tsx"
mutate "footer window boundary moved (1000 ms ignored)" $L/use-set-commit.ts \
  "< DOUBLE_TAP_WINDOW_MS" "<= DOUBLE_TAP_WINDOW_MS" "$L/__tests__/logger-screen.test.tsx"
mutate "footer window shrunk to 300 ms" $L/use-set-commit.ts \
  "DOUBLE_TAP_WINDOW_MS = 1000;" "DOUBLE_TAP_WINDOW_MS = 300;" "$L/__tests__/logger-screen.test.tsx"
mutate "a backwards clock step holds the footer" $L/use-set-commit.ts \
  "return gap >= 0 && gap < DOUBLE_TAP_WINDOW_MS;" "return gap < DOUBLE_TAP_WINDOW_MS;" "$L/__tests__/logger-screen.test.tsx"
mutate "benchmark flags left out of the Metro cache key" metro.config.js \
  "process.env.EXPO_PUBLIC_TAP_BENCHMARK || ''" "''" "$L/__tests__/metro-cache-key.test.ts"
echo "survived or not set up: $SURVIVED"
