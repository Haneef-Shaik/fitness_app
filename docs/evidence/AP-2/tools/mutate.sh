#!/bin/zsh
# AP-2 evidence: guard mutation checks (same method as docs/evidence/SC-2/tools/mutate.sh). Each mutation breaks one guard of the
# F-04 session editor, runs the tests that should catch it, records KILLED (the tests failed, as they must) or SURVIVED, and
# restores the file from git before the next one.
# usage (from the repository root, with a clean tree for the files below): zsh docs/evidence/AP-2/tools/mutate.sh
set -u
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
M=$REPO/apps/mobile
H=src/features/training/history
TT=src/features/training/__tests__
OWN="$TT/session-edit-model.test.ts $TT/session-edit-apply.test.ts $TT/session-edit-screen.test.tsx"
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
mutate "an untouched load is recomputed (the stored kg drifts in pounds)" $H/session-edit-model.ts \
  "const sameLoad = load === (stored === '' ? null : Number(stored));" 'const sameLoad = false;' "$OWN"
mutate "timed work is edited as reps and load" $H/session-edit-model.ts \
  'if (!isLifting(instance.exercise)) continue;' '' "$OWN"
mutate "a removed set is not removed" $H/session-edit-model.ts \
  'if (row.removed) {' 'if (false) {' "$OWN"
mutate "an unchanged set is sent as an edit" $H/session-edit-model.ts \
  'if (next.reps === set.reps && next.loadKg === set.loadKg) continue;' '' "$OWN"
mutate "an invalid set is not flagged" $H/session-edit-model.ts \
  'changes.invalid.push(set.id);' '' "$OWN"
mutate "a pound load is not converted to kilograms" $H/session-edit-model.ts \
  "round(unit === 'lb' ? load * KG_PER_LB : load, 6)" 'round(load, 6)' "$OWN"
mutate "sets already removed are editable again" $H/session-edit-model.ts \
  '.filter((s) => !s.deletedAt && (instanceId' '.filter((s) => (instanceId' "$OWN"
mutate "a record that did not move is reported as moved" $H/session-edit-model.ts \
  'moved: a === null || b === null ? a !== b : Math.abs(a - b) > 1e-9' 'moved: true' "$OWN"
mutate "a running workout can be saved through F-04" $H/session-edit-apply.ts \
  "workout.status !== 'completed' ||" '' "$OWN"
mutate "a deleted workout can be saved through F-04" $H/session-edit-apply.ts \
  'workout.deletedAt !== null)' 'false)' "$OWN"
mutate "an invalid draft is partly saved" $H/session-edit-apply.ts \
  'if (changes.invalid.length > 0) throw new InvalidDraftError();' '' "$OWN"
mutate "removals are not sent" $H/session-edit-apply.ts \
  'for (const setId of changes.removals) await store.deleteSet(workoutId, setId);' '' "$OWN"
mutate "edits are not sent" $H/session-edit-apply.ts \
  'for (const set of changes.edits) await store.editSet(workoutId, set);' '' "$OWN"
mutate "a retry measures the change against the half-saved state" $H/SessionEditScreen.tsx \
  'before.current ??= store.getSnapshot().data.sessions;' 'before.current = store.getSnapshot().data.sessions;' "$OWN"
mutate "Save with nothing changed shows Saved" $H/SessionEditScreen.tsx \
  'if (!dirty) return;' '' "$OWN"
mutate "Save is offered with nothing changed" $H/SessionEditScreen.tsx \
  'disabled={!dirty && changes.invalid.length === 0}' 'disabled={false}' "$OWN"
mutate "a deleted workout opens in the editor" $H/SessionEditScreen.tsx \
  'workout.deletedAt !== null)' 'false)' "$OWN"
mutate "a running workout opens in the editor" $H/SessionEditScreen.tsx \
  "workout.status !== 'completed' ||" '' "$OWN"
mutate "invalid sets are not marked" $H/SessionEditScreen.tsx \
  'bad={tried && changes.invalid.includes(set.id)}' 'bad={false}' "$OWN"
mutate "the bin does nothing" $H/SessionEditRows.tsx \
  'onPress={() => onChange({ removed: true })}' 'onPress={() => onChange({})}' "$OWN"
mutate "Put back does nothing" $H/SessionEditRows.tsx \
  'onPress={() => onChange({ removed: false })}' 'onPress={() => onChange({})}' "$OWN"
mutate "timed work has no way to its own screen" $H/SessionEditScreen.tsx \
  "pathname: '/set-edit'," "pathname: '/session-edit'," "$OWN"
mutate "Edit workout opens the wrong screen" $H/SessionDetailScreen.tsx \
  "pathname: '/session-edit'" "pathname: '/set-edit'" "$OWN"
echo "survived or not set up: $SURVIVED"
