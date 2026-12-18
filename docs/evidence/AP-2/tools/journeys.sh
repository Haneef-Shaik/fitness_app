#!/bin/zsh
# AP-2 box 2: AC17 through the UI on the Android release build, on the owner's phone f24d6dbc only (never an emulator), against the
# disposable AP-2 replay, reached through `adb reverse` (phone-run.sh sets it up and takes the phone lock). A member and a finished
# workout from three days ago are seeded first: node server.mjs member <replay dir> <creds file>. The phone's screen is driven by text
# (drive.mjs) and every outcome is read back from the server (server.mjs state), not only from the screen.
# usage: zsh journeys.sh <replay dir> <creds file> <apk> setup|ac17|tour
# Appends to docs/evidence/AP-2/journeys/run.log; writes journeys/*.png and captures (cap.sh).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPLAY=$1 CREDS=$2 APK=$3 STEP=$4
J=$HERE/../journeys
LOG=$J/run.log
PKG=com.fitlog.app.ap2journey
mkdir -p $J
ax() { adb -s f24d6dbc "$@"; }
D() { node $HERE/drive.mjs "$@"; }
hide() { ax shell dumpsys input_method | grep -q 'mInputShown=true' && D back; sleep 1; }
note() { echo "$(date -u +%H:%M:%S) $*" | tee -a $LOG; }
shot() { ax exec-out screencap -p > $J/$1.png; note "screenshot journeys/$1.png"; }
cap() { zsh $HERE/cap.sh $1 >/dev/null || { note "FAIL  capture $1: the wanted theme never showed"; return 1; }; note "captured $1 (dark and light)"; }
state() { node $HERE/server.mjs state $REPLAY $CREDS; }
check() { if eval "$2"; then note "PASS  $1"; else note "FAIL  $1"; fi; }
field() { node -pe "const a=JSON.parse(process.argv[1]);$2" "$1"; }
to_train() { for i in 1 2 3 4 5; do D has Progress && break; D back; sleep 1.5; done; D tap Train --last; sleep 3; }
scroll_tap() { for i in 1 2 3 4; do D has "$1" && break; D scroll down; sleep 1; done; D tap "$1" --last; sleep ${2:-3}; }
open_workout() { to_train; scroll_tap "Workout history"; D wait "Journey chest day" 20 --contains && D tap "Journey chest day" --contains; sleep 3; D wait "Edit workout" 15; }

case $STEP in
setup)
  ax shell cmd uimode night yes >/dev/null
  ax uninstall $PKG >/dev/null 2>&1   # a fresh install: this app id is this run's own, the owner's app is never touched
  ax install -r $APK >/dev/null; sleep 6; D tap "Don’t send" 2>/dev/null; D tap "Don't send" 2>/dev/null
  note "== run: $(date -u +%Y-%m-%d), f24d6dbc (OnePlus CPH2381, Android $(ax shell getprop ro.build.version.release | tr -d '\r')), $(basename $APK) sha256 $(shasum -a 256 $APK | cut -d' ' -f1), commit $(git -C $HERE rev-parse --short HEAD), replay fitlog_ap2_replay, load $(uptime | sed 's/.*averages: //')"
  ax shell am start -W -n $PKG/com.fitlog.app.MainActivity >/dev/null; sleep 8
  E=$(node -pe "require('$CREDS').email"); P=$(node -pe "require('$CREDS').password")
  # Android may restore the app's saved sign-in after a reinstall (auto-backup), so the sign-in form is optional here.
  if D wait "I already have an account" 30 --contains; then
    D tap "I already have an account"; D wait "Use a password" 25 || { note "FAIL  the sign-in form did not open"; exit 1; }; D tap "Use email"; D tap "Use a password"; D fill Email "$E"; hide; D fill Password "$P"; hide; sleep 1
    D tap "Log in" --last; sleep 10; note "signed in as $E (synthetic)"
  else note "the app opened already signed in (restored session)"; fi
  # Google's save-password prompt (a system window, invisible to uiautomator; it arrives late): never save the synthetic password
  for i in 1 2 3 4 5 6; do ax shell dumpsys window | grep mCurrentFocus | grep -q "$PKG" || { ax shell input keyevent KEYCODE_BACK; note "dismissed a system dialog (save-password prompt)"; sleep 2; }; D has "Units and time" && break; D has "Choose a workout" && break; sleep 4; done
  # onboarding: answer each screen as it comes, until Today shows (a restored member may resume part-way)
  for i in $(seq 1 14); do
    D has "Choose a workout" && break
    if D has "Units and time"; then D tap Next --last
    elif D has "How much have you trained?" --contains; then D tap "New to training" --contains; D tap Next --last
    elif D has "Which days do you train?"; then D tap 3 --last; D scroll down; D tap "Full gym" --last; sleep 1; D tap Next --last
    elif D has "What is the goal?"; then D tap "Get stronger" --last; sleep 1; D tap Next --last
    elif D has "About your body"; then D tap Finish --last
    elif D has "Your starting targets"; then D tap "No food targets for now" --last
    elif D has "Start with a plan"; then D tap "I will choose later" --last
    elif D has "Open Today"; then D tap "Open Today" --last
    fi
    sleep 5
  done
  check "setup: Today opens" 'D wait "Choose a workout" 40 || D has "Start workout" || D has "Resume workout"' ;;
ac17)
  note "== AC17: edit a workout from three days ago through the UI"
  BEFORE=$(state); note "server before: $BEFORE"
  check "seed: three sets, best e1RM 120, 30 minutes, completed" '[[ $(field "$BEFORE" "a.sets.length") == 3 && $(field "$BEFORE" "a.bestE1rm") == 120 && $(field "$BEFORE" "a.workout.minutes") == 30 && $(field "$BEFORE" "a.workout.status") == completed ]]'
  # the best e1RM as the exercise page shows it, before
  to_train; scroll_tap "Exercise library"; D tap "Barbell bench press" --last; D wait "Your best" 15 --contains; note "exercise page before: $(D texts | grep 'Your best')"; shot exercise-best-before
  check "the exercise page says e1RM 120 kg before the edit" 'D has "Your best: e1RM 120 kg"'
  D back; sleep 1; D back; sleep 2
  open_workout; shot f03-before; cap F-03-session-detail
  D tap "Edit workout" --last; D wait "Records, totals and planned credit recompute when you save" 15 || note "FAIL  F-04 did not open"
  sleep 2; cap F-04-edit-workout
  D tap "Remove set 2"; sleep 1; D scroll down; sleep 1; D fill "Reps, set 3" "6"; hide; sleep 1; shot f04-edited; cap F-04-edit-workout-changed
  D back; D wait "Leave without saving?" 10 && note "PASS  Back with unsaved edits asks first" || note "FAIL  Back left the editor without asking"
  cap F-04-leave-guard; D tap "Keep editing" --last; sleep 1
  check "Keep editing returns to the editor with the changes still in" 'D has "Changes not saved yet"'
  D tap "Delete workout" --last; D wait "Confirm" 10; cap F-04-delete-confirm; D tap Cancel --last; sleep 1
  check "Cancel on the delete dialog leaves the editor with its changes" 'D has "Changes not saved yet"'
  D tap Save --last; D wait "Saved" 20 || note "FAIL  no Saved panel"; sleep 3; cap F-04-saved
  note "screen after save: $(D texts | tr '\n' '|')"
  check "the Saved card names the recomputed volume, sets and best e1RM" 'D has "Volume 2,040 kg·reps to 980 kg·reps" && D has "Working sets 3 to 2" && D has "Barbell bench press best e1RM 120 kg to 116.67 kg"'
  sleep 12; AFTER=$(state); note "server after: $AFTER"
  check "times unchanged on the server: start, end, local date, pauses" '[[ $(field "$BEFORE" "JSON.stringify([a.workout.started_at,a.workout.ended_at,a.workout.local_date,a.workout.pauses])") == $(field "$AFTER" "JSON.stringify([a.workout.started_at,a.workout.ended_at,a.workout.local_date,a.workout.pauses])") ]]'
  check "duration unchanged (30 minutes), still completed, not deleted" '[[ $(field "$AFTER" "a.workout.minutes") == 30 && $(field "$AFTER" "a.workout.status") == completed && $(field "$AFTER" "a.workout.deleted_at") == null ]]'
  check "the strongest set is removed and set 3 has 6 reps on the server" '[[ $(field "$AFTER" "a.sets.filter(s=>!s.deleted).map(s=>s.reps).join()") == 5,6 && $(field "$AFTER" "a.sets.filter(s=>s.deleted).length") == 1 ]]'
  check "the server recomputed the best e1RM (116.666667, the 100 x 5 set)" '[[ $(field "$AFTER" "Number(a.bestE1rm).toFixed(3)") == 116.667 ]]'
  D tap Done --last; sleep 3; D wait "2 working sets" 15 --contains; shot f03-after; cap F-03-session-detail-after-edit
  check "the workout page shows 2 working sets and still 30 min" 'D has "2 working sets · 30 min"'
  D back; sleep 1; D back; sleep 2; to_train; scroll_tap "Exercise library"; D tap "Barbell bench press" --last; D wait "Your best" 15 --contains; shot exercise-best-after
  check "the exercise page now says e1RM 116.67 kg (records recomputed in the app)" 'D has "Your best: e1RM 116.67 kg"'
  ;;
bigtext)
  note "== large text (system font scale 2.0): F-04 must stay usable"
  ax shell settings put system font_scale 2.0; sleep 2
  ax shell am start -W -n $PKG/com.fitlog.app.MainActivity >/dev/null; sleep 5
  open_workout; D tap "Edit workout" --last; D wait "Records, totals and planned credit recompute when you save" 15 --contains || D wait "Remove set 1" 10
  sleep 2; shot f04-text200; cap F-04-edit-workout-text200
  check "at 200% text the Remove button and the number boxes are on screen" 'D has "Remove set 1" && D has "Reps, set 1"'
  D scroll down; sleep 1; shot f04-text200-scrolled
  check "at 200% text Save is reachable" 'D has Save || { D scroll down; D has Save; }'
  ax shell settings put system font_scale ${FONT_SCALE_RESTORE:-1.0} ;;
*) echo "unknown step $STEP"; exit 2 ;;
esac
