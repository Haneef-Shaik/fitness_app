#!/bin/zsh
# SC-1.review evidence: guard mutation checks (adapted from SC-1's mutate.sh). Each mutation breaks one guard in the source, runs the tests that should catch it,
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
T="src/states/__tests__/sync-review.test.ts src/states/__tests__/sync-correction-screen.test.tsx src/states/__tests__/sync-centre.test.tsx src/states/__tests__/sync-review-screen.test.tsx"
mutate "Apply as correction offered for every kind (kind gate removed)" src/states/sync-review.ts \
  'CORRECTABLE_KINDS.has(item.kind) &&' 'true &&' "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "Apply as correction offered for every conflict (stale-base gate removed)" src/states/sync-review.ts \
  "refusedForStaleBase({ status: item.status, error: item.error ?? null })" 'item.status === '"'"'conflict'"'"'' "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "session.finish not correctable" src/states/sync-review.ts \
  "  'session.finish',
" "" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "Keep mine offered for every review" src/states/sync-review.ts \
  "return reviewReason(item) === 'anotherActive';" 'return true;' "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "every refusal shown with the same sentence" src/states/sync-review.ts \
  "'workout-closed': 'syncRefusedWorkoutClosed'," "'workout-closed': 'syncRefusedOther'," "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "a refusal is treated as a failure (instanceof branch removed)" src/states/use-sync-decisions.tsx \
  "if (error instanceof CorrectionRefusedError)" "if (false as boolean)" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "a failure that is not a refusal is swallowed" src/states/use-sync-decisions.tsx \
  "else setFailed(true);" "else setFailed(false);" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "Apply as correction calls retryOperation (wrong API)" src/states/use-sync-decisions.tsx \
  "store.applyAsCorrection(held.id)" "store.retryOperation(held.id)" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "Apply as correction runs without the confirmation (asks nothing)" src/states/use-sync-decisions.tsx \
  "if (!inFlight.current.has(id)) setAsking({ id, choice: 'correction' });" "decide(id, () => store.applyAsCorrection(id), false);" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "busy state never shown while a decision runs" src/states/use-sync-decisions.tsx \
  "    inFlight.current.add(id);
    setBusyIds(new Set(inFlight.current));" "    inFlight.current.add(id);" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "a refused item still offers Apply as correction" src/states/SyncCentre.tsx \
  "canApplyCorrection(item) && !!onApplyCorrection && !refusal;" "canApplyCorrection(item) && !!onApplyCorrection;" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "a refusal's reason is not shown" src/states/SyncCentre.tsx \
  "const sentence = refusal
    ? refusalCopy(refusal)
    : reasonCopy" "const sentence = false
    ? refusalCopy(refusal as never)
    : reasonCopy" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "the screen promises a correction it has no handler for" src/states/SyncCentre.tsx \
  "reason === 'correctable' && !onApplyCorrection ? 'changed' : reason" "reason" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "Keep server enabled while a decision runs" src/states/SyncCentre.tsx \
  "disabled={busy}" "disabled={false}" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "Finish blocked while a review is waiting" src/features/training/logger/LoggerView.tsx \
  'disabled={!hasSets}' 'disabled={!hasSets || line === '"'"'review'"'"'}' "src/features/training/logger/__tests__/logger-screen.test.tsx $T"
mutate "same-frame double press: decide guard removed" src/states/use-sync-decisions.tsx \
  "    if (inFlight.current.has(id)) return;
    inFlight.current.add(id);" "    inFlight.current.add(id);" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "a question about a busy item is still asked" src/states/use-sync-decisions.tsx \
  "if (!inFlight.current.has(id)) setAsking({ id, choice: 'correction' });" "setAsking({ id, choice: 'correction' });" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "a question about an item that left review is still acted on" src/states/use-sync-decisions.tsx \
  "asking && reviewIds.has(asking.id) ? asking : null" "asking" "$T src/states/__tests__/use-sync-decisions.test.tsx"
mutate "the reload line is cleared by any decision finishing" src/states/use-sync-decisions.tsx \
  "setReloadingIds((held) => new Set([...held].filter((x) => x !== id)));" "setReloadingIds(new Set());" "$T src/states/__tests__/use-sync-decisions.test.tsx"
echo "survived or not set up: $SURVIVED"
