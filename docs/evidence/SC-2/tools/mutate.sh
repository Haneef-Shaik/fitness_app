#!/bin/zsh
# SC-2 evidence: guard mutation checks. Each mutation breaks one guard in the source, runs the tests that should catch it,
# records KILLED (the tests failed, as they must) or SURVIVED, and restores the file from git before the next one.
# usage (from the repository root, with a clean tree for the files below): zsh docs/evidence/SC-2/tools/mutate.sh
set -u
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
M=$REPO/apps/mobile
T=src/features/training
TT=$T/__tests__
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
mutate "Remove allowed for an exercise with performed sets" $T/session/session-model.ts \
  'if (hasPerformed(s, id)) return null;' '' "$TT/session-list.test.tsx"
mutate "Unscheduled start links the first offer anyway" $T/start/WorkoutStartScreen.tsx \
  'const chosen = offers.find((o) => o.id === choice);' 'const chosen = offers.find((o) => o.id === choice) ?? offers[0];' "$TT/start-screens.test.tsx"
mutate "Counts toward offers occurrences of any plan day" $T/start/start-model.ts \
  'occurrences.filter((o) => o.programmeId === programmeId && o.dayId === dayId)' 'occurrences.filter(() => true)' "$TT/start-model.test.ts"
mutate "late window 7 days becomes 8" ../../packages/domain/src/plans.ts \
  'LATE_WINDOW_DAYS = 7' 'LATE_WINDOW_DAYS = 8' "$TT/start-model.test.ts"
mutate "pounds not converted back to kilograms on save" $T/EditSetScreen.tsx \
  "unit === 'lb' ? load * KG_PER_LB : load" 'load' "$TT/schedule-plates-edit.test.tsx"
mutate "an untouched load is recomputed (stored kg drifts)" $T/EditSetScreen.tsx \
  'form.load === shownLoad' 'false' "$TT/schedule-plates-edit.test.tsx"
mutate "duplicate press guard removed (use-action)" $T/parts/use-action.tsx \
  'if (running.current) return false;' '' "$TT/use-action.test.tsx"
mutate "expired sign-in still offers Try again" src/features/progress/cached-state.ts \
  'if (member.authPaused) return state;' '' "$TT/train-states.test.tsx"
mutate "Repeat starts over a workout in progress" $T/history/RepeatScreen.tsx \
  '{active ? (' '{false ? (' "$TT/history-screens.test.tsx"
mutate "Schedule sends the version on screen, not the synced one" $T/schedule/ScheduleScreen.tsx \
  'current.version' 'programme.version' "$TT/schedule-plates-edit.test.tsx"
mutate "Plates preset shared across units" $T/PlatesScreen.tsx \
  '`plates-preset:${unit}`' "'plates-preset'" "$TT/schedule-plates-edit.test.tsx"
mutate "Discard finishes instead of discarding" $T/logger/LoggerView.tsx \
  'await store.finishWorkout(workout.id, true);' 'await store.finishWorkout(workout.id, false);' "$T/logger/__tests__/logger-screen.test.tsx"
mutate "finish notes dropped" $T/logger/LoggerView.tsx \
  'store.finishWorkout(workout.id, false, notes)' 'store.finishWorkout(workout.id, false)' "$T/logger/__tests__/logger-screen.test.tsx"
mutate "logger stays on the old position after a move" $T/session/session-model.ts \
  'if (at >= 0) return at;' 'if (at >= 0) return index;' "$TT/session-list.test.tsx"
mutate "reps range check lets min exceed max" $T/programmes/programme-model.ts \
  'repsMin > ' 'repsMin < ' "$TT/programme-model.test.ts"
mutate "deleted workouts kept in history" $T/history/history-model.ts \
  '!s.deletedAt' 'true' "$TT/history-model.test.ts"
echo "survived or not set up: $SURVIVED"
