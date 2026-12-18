#!/bin/zsh
# SC-1.review evidence (adapted from docs/evidence/SC-1/tools/journeys.sh): the SC-1 journeys J1/J2/J3a/J3c plus J4a-J4c on
# the SC-1.review APK. Original header: the box 2 and box 3 journeys on the release APK, on emulator-5700 (AVD fitlog-sc1r) only, against the
# disposable SC-1 replay (http://10.0.2.2:60821). uiautomator cannot dump the logger while its clock ticks, so the logger
# is driven by screen coordinates (1080 x 2400, font scale 1.0, animations off) and every outcome is checked on the server
# (server.mjs) and in screenshots; other screens are driven by text (drive.mjs).
# usage: zsh journeys.sh <replay dir> <creds file> <apk> setup|j1|j2|j3a|j3c|j4a|j4b|j4c|j4d
# Appends to docs/evidence/SC-1.review/journeys/run.log; writes journeys/*.png and captures through cap.sh.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPLAY=$1 CREDS=$2 APK=$3 STEP=$4
J=$HERE/../journeys
LOG=$J/run.log
PKG=com.fitlog.app
mkdir -p $J
ax() { adb -s emulator-5700 "$@"; }
D() { node $HERE/drive.mjs "$@"; }
note() { echo "$(date -u +%H:%M:%S) $*" | tee -a $LOG; }
tap() { ax shell input tap $1 $2; note "tap $1,$2 ${3:-}"; sleep ${4:-1.5}; }
shot() { ax exec-out screencap -p > $J/$1.png; note "screenshot journeys/$1.png"; }
cap() { zsh $HERE/cap.sh $1 >/dev/null || { note "FAIL  capture $1: the wanted theme never showed"; return 1; }; note "captured $1 (dark and light)"; }
srv() { local out; out=$(node $HERE/server.mjs $1 $REPLAY $CREDS); note "server $1: $out"; REPLY=$out; }
offline() { ax shell cmd connectivity airplane-mode enable; note "airplane mode on"; sleep 2; }
online() { ax shell cmd connectivity airplane-mode disable; note "airplane mode off"; }
check() { if eval "$2"; then note "PASS  $1"; else note "FAIL  $1"; fi; }
# sets of the newest workout, from the last `srv sets` reply
newest() { node -e 'const a=JSON.parse(process.argv[1]);const s=a.at(-1);console.log(`${s.status} ${s.sets} ${s.distinctMutations}`)' "$REPLY"; }
new_workout() {
  # Today can itself show "Empty workout" (the title of an active workout). If the screen is read before Train has finished
  # opening, the tap lands on a stale position; in the voided 17:40 run that position was the programme card. So wait for a
  # Train-only label first, and stop if the programme page opened instead of the logger.
  if [[ -z ${NO_START:-} ]]; then
    # Today re-renders after a finished workout syncs; let it settle before reading the button's position.
    D wait "Choose a workout" 20; sleep 3
    D tap "Choose a workout" --last; D wait "New programme" 20 || { shot fail-train-not-open; note "FAIL: Train did not open"; exit 1; }; sleep 2
    D tap "Empty workout" --last; note "Train: Empty workout"; sleep 4
    if D has "Start workout"; then note "FAIL: the programme page opened instead of an empty workout (lost tap)"; exit 1; fi
  fi
  tap 540 595 "Add exercise" 3
  D tap "Barbell bench press"; note "picked Barbell bench press"; sleep 3
}
# Finish moves with the content (the chips row can wrap, a hint can sit below it), so scroll to the end and find the button
# in a screenshot (finish-y.py) rather than at a fixed height. The confirm dialog is read by text.
finish_workout() {
  local y
  for i in 1 2; do ax shell input swipe 540 1700 540 700 300; sleep 1; done
  ax exec-out screencap -p > $J/.finish.png; y=$(python3 -I $HERE/finish-y.py $J/.finish.png); rm -f $J/.finish.png
  [[ -n $y ]] || { note "FAIL  Finish workout not found on screen; journey stopped"; exit 1; }
  tap 540 $y "Finish workout" 2; D tap Confirm --last; note "Confirm"; sleep 4
}
# A rest survives a relaunch, and then the footer is End rest, not Log set. End it first (and wait out the footer's
# one-second double-tap window) so that a scripted double tap lands on Log set.
end_rest_if_showing() {
  ax exec-out screencap -p > $J/.rest.png
  python3 -I $HERE/rest-showing.py $J/.rest.png; local rc=$?; rm -f $J/.rest.png
  if (( rc == 0 )); then tap 540 2168 "End rest (the rest survived the relaunch)" 2.5
  elif (( rc != 1 )); then note "FAIL  could not read the footer; journey stopped"; exit 1; fi
}
# Waits up to 40 s for the newest workout on the server to read "<status> <sets> <mutations>".
await_server() { for i in {1..8}; do srv sets; [[ $(newest) == "$1" ]] && return 0; sleep 5; done; return 1; }
# From Today: Settings, then Sync centre (main's redesigned Settings lists it below the fold).
open_sync_centre() {
  D tap Settings --last; sleep 3
  for i in 1 2 3 4 5; do D has "Sync centre" && break; D scroll down; sleep 1.5; done
  D tap "Sync centre" --last; sleep 3
}
# The first characters typed into a field whose keyboard is still opening are lost, so the value is typed twice.
fill() { tap $1 1000 "$2 dial" 2.5; for r in 1 2; do for i in 1 2 3 4 5; do ax shell input keyevent KEYCODE_DEL; done; ax shell input text $3; sleep 1; done; note "typed $3"; }

[[ $(ax emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-sc1r ]] || { echo "emulator-5700 is not fitlog-sc1r"; exit 2; }
case $STEP in
setup)
  for s in window_animation_scale transition_animation_scale animator_duration_scale; do ax shell settings put global $s 0; done
  ax shell settings put system font_scale 1.0; ax shell settings put global hide_error_dialogs 1; ax shell cmd uimode night yes >/dev/null
  ax install -r $APK >/dev/null; ax shell pm clear $PKG >/dev/null
  note "== run: $(date -u +%Y-%m-%d), emulator-5700 (fitlog-sc1r, Android $(ax shell getprop ro.build.version.release | tr -d '\r')), $(basename $APK) sha256 $(shasum -a 256 $APK | cut -d' ' -f1), commit $(git -C $HERE rev-parse --short HEAD), replay fitlog_sc1r_replay"
  ax shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8
  E=$(node -pe "require('$CREDS').email"); P=$(node -pe "require('$CREDS').password")
  D tap "I already have an account"; sleep 3; D fill Email "$E"; D hidekeys; D fill Password "$P"; D hidekeys; sleep 1
  D tap "Log in" --last; sleep 10; note "signed in as $E (synthetic)"
  D tap Next --last; D wait "How much have you trained?" 20 && D tap "New to training" --contains; D tap Next --last
  D wait "Which days do you train?" 20 && D tap 4; D tap "Full gym"; D tap Next --last
  D wait "What is the goal?" 20 && D tap "Get stronger"; D tap Next --last
  D wait "About your body" 20 && D tap Skip --last; D wait "Your starting targets" 25 && D tap "No food targets for now"; sleep 4
  D tap "I will choose later"; sleep 4; D tap "Open Today"; sleep 5
  check "setup: Today opens with Choose a workout" 'D has "Choose a workout"' ;;
j1)
  note "== J1 AC01: log, rest, record, finish"
  new_workout
  fill 270 weight 60; fill 780 reps 8; ax shell input keyevent KEYCODE_BACK; sleep 1
  cap E-03-logger
  tap 540 2168 "Log set (60 x 8)"; shot j1-01-rest; cap E-04-rest
  check "J1: the first set reaches the server (in_progress 1 1, within 40 s)" 'await_server "in_progress 1 1"'
  tap 540 2168 "End rest"; tap 388 1230 "weight +"; tap 540 2168 "Log set (62.5 x 8)"
  shot j1-02-record; cap E-11-record
  tap 540 2168 "Keep going"; tap 540 2168 "End rest"
  finish_workout
  check "J1: the finished workout screen shows" 'D has "Work put in."'
  cap E-08-complete
  sleep 4; srv sets; check "J1 (AC01): server completed 2 2" '[[ $(newest) == "completed 2 2" ]]'
  check "J1 (AC01): the server holds the typed values, 60 kg x 8 and 62.5 kg x 8" '[[ $(node -pe "JSON.parse(process.argv[1]).at(-1).loads" "$REPLY") == "60x8 62.5x8" ]]'
  D tap Done; sleep 3 ;;
j2)
  note "== J2 AC14: double tap offline, kill after feedback, relaunch; then lost response; then online double tap"
  new_workout; offline
  ax shell "input tap 540 2168; input tap 540 2168"; note "double tap Log set"; sleep 1; shot j2-01-double-tap-offline
  ax shell am force-stop $PKG; note "force-stop right after the feedback"
  ax shell am start -W -n $PKG/.MainActivity >/dev/null; note relaunched; sleep 8
  { D tap "Resume" --contains --last || D tap "Empty workout" --last; }; sleep 3; shot j2-02-relaunched; cap E-03-logger-offline
  online; sleep 14; srv sets; check "J2 (AC14 offline, kill): server in_progress 1 1" '[[ $(newest) == "in_progress 1 1" ]]'
  end_rest_if_showing; ax shell "input tap 540 2168; input tap 540 2168; sleep 0.3; am force-stop $PKG"; note "online double tap, force-stop 0.3 s later (lost response)"
  ax shell am start -W -n $PKG/.MainActivity >/dev/null; note relaunched; sleep 8
  { D tap "Resume" --contains --last || D tap "Empty workout" --last; }; sleep 12; shot j2-03-after-lost-response
  srv sets; check "J2b (AC14 lost response): server in_progress 2 2" '[[ $(newest) == "in_progress 2 2" ]]'
  end_rest_if_showing; ax shell "input tap 540 2168; input tap 540 2168"; note "online double tap"; sleep 1.5; shot j2-04-double-tap-online
  sleep 6; srv sets; check "J2c (AC14 double tap): server in_progress 3 3" '[[ $(newest) == "in_progress 3 3" ]]'
  tap 540 2168 "End rest"; finish_workout
  check "J2: finished" 'D has "Work put in."'
  check "J2: the finished workout reached the server (completed 3 3)" 'await_server "completed 3 3"'; D tap Done; sleep 3 ;;
j3a)
  # J3a and J3c type the set themselves: on a member with no history the pad starts empty.
  note "== J3a box 3: workout started offline while another device has one active; Finish not blocked; Keep mine"
  offline; new_workout; fill 270 weight 60; fill 780 reps 8; ax shell input keyevent KEYCODE_BACK; sleep 1; tap 540 2168 "Log set" 2
  srv other-start; online; sleep 15; shot j3a-01-review-line; cap E-03-logger-review
  sleep 1; tap 540 2168 "End rest"; ax shell input swipe 540 1700 540 900 300; sleep 1; shot j3a-02-finish-not-blocked
  finish_workout
  check "J3a: Finish works while the review waits" 'D has "Saved on this device. Records are provisional until it syncs."'
  D tap Done; sleep 3; open_sync_centre
  shot j3a-03-sync-centre; cap L-07-sync-review
  check "J3a: the item offers Keep mine and Keep server" 'D has "Keep mine" && D has "Keep server"'
  srv other-set; srv other-finish
  D tap "Keep mine"; note "tap Keep mine"; sleep 12; shot j3a-04-after-keep-mine
  check "J3a: the item cleared" 'D has "All caught up."'
  srv sets; check "J3a (Keep mine): the phone's workout is on the server, completed 1 1" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a.filter(s=>s.name===\"Empty workout\").at(-1).status+\" \"+a.filter(s=>s.name===\"Empty workout\").at(-1).sets)" "$REPLY") == "completed 1" ]]'
  D back; sleep 2; D back; sleep 2; D tap Today --last; sleep 3 ;;
j3c)
  # On main's server a new set merges on a changed workout (PRD 20.3, MB-3.merge), so the conflict here is a finish made offline
  # on a copy another device has since changed. SC-1.review: Apply as correction and Keep server are both offered (no Keep mine);
  # this variant takes Keep server (J4b takes Apply as correction).
  note "== J3c box 3: a workout finished offline while another device changed it; Apply as correction and Keep server offered; Keep server taken"
  new_workout; fill 270 weight 60; fill 780 reps 8; ax shell input keyevent KEYCODE_BACK; sleep 1; tap 540 2168 "Log set" 3; tap 540 2168 "End rest"
  check "J3c: the first set reaches the server (in_progress 1 1)" 'await_server "in_progress 1 1"'
  offline; srv other-set; finish_workout
  check "J3c: Finish works offline" 'D has "Saved on this device. Records are provisional until it syncs."'
  online; sleep 15; shot j3c-01-complete-after-sync
  D tap Done; sleep 3; open_sync_centre; shot j3c-02-sync-centre
  check "J3c: Apply as correction and Keep server offered, no Keep mine" 'D has "Apply as correction" && D has "Keep server" && ! D has "Keep mine"'
  D tap "Keep server"; sleep 2; shot j3c-03-confirm; D tap "Keep server" --last; note "confirmed Keep server"; sleep 8
  check "J3c: the item cleared" 'D has "All caught up."'
  srv sets; check "J3c (Keep server): the server's copy stands, in_progress 2 2 (the phone's set and the other device's)" '[[ $(newest) == "in_progress 2 2" ]]'
  D back; sleep 2; D back; sleep 2; D tap Today --last; sleep 3; shot j3c-04-today-server-version ;;
j4a)
  # Box 1: a set made stale only by another device's new set merges (PRD 20.3, MB-3.merge): no review item, three sets on the server.
  note "== J4a box 1: the phone logs a set offline on a copy another device has since moved on; it merges, no review item"
  new_workout; fill 270 weight 60; fill 780 reps 8; ax shell input keyevent KEYCODE_BACK; sleep 1; tap 540 2168 "Log set (60 x 8)" 3; tap 540 2168 "End rest" 3
  check "J4a: the first set reaches the server (in_progress 1 1)" 'await_server "in_progress 1 1"'
  offline; srv other-set; tap 540 2168 "Log set 2, offline, on the stale copy" 3; shot j4a-01-offline-second-set
  online; check "J4a: the phone's set merged: in_progress 3 3 (its two sets and the other device's)" 'await_server "in_progress 3 3"'
  sleep 5; shot j4a-02-after-merge
  tap 540 2168 "End rest" 3; finish_workout
  check "J4a: the finished workout screen shows" 'D has "Work put in."'
  check "J4a: the finish reaches the server too (completed 3 3)" 'await_server "completed 3 3"'
  D tap Done; sleep 3; open_sync_centre; shot j4a-03-sync-centre
  check "J4a: no review item: All caught up." 'D has "All caught up."'
  check "J4a: no review choices on screen" '! D has "Keep server" && ! D has "Apply as correction"'
  D back; sleep 2; D back; sleep 2; D tap Today --last; sleep 3 ;;
j4b)
  # Box 2: a same-workout conflict (a finish made offline on a copy another device has since changed) offers Keep server and
  # Apply as correction; Apply is confirmed, clears the item, and the finish reaches the server.
  note "== J4b box 2: stale finish; Apply as correction; Finish not blocked"
  new_workout; fill 270 weight 60; fill 780 reps 8; ax shell input keyevent KEYCODE_BACK; sleep 1; tap 540 2168 "Log set" 3; tap 540 2168 "End rest"
  check "J4b: the first set reaches the server (in_progress 1 1)" 'await_server "in_progress 1 1"'
  offline; srv other-set; finish_workout
  check "J4b: Finish works offline (not blocked)" 'D has "Saved on this device. Records are provisional until it syncs."'
  online; sleep 15; shot j4b-01-complete-after-sync
  D tap Done; sleep 3; open_sync_centre; shot j4b-02-sync-centre; cap L-07-sync-review-correction
  check "J4b: Keep server and Apply as correction offered, no Keep mine" 'D has "Apply as correction" && D has "Keep server" && ! D has "Keep mine"'
  check "J4b: the sentence offers the correction" 'D has "apply yours as a correction" --contains'
  srv sets; check "J4b: before the choice the server's workout is still in_progress 2 2" '[[ $(newest) == "in_progress 2 2" ]]'
  D tap "Apply as correction"; sleep 2; shot j4b-03-confirm
  check "J4b: the confirmation says what it does" 'D has "Apply your version as a correction?"'
  D tap "Apply as correction" --last; note "confirmed Apply as correction"; sleep 12; shot j4b-04-after-apply
  check "J4b: the item cleared" 'D has "All caught up."'
  check "J4b (Apply as correction): the phone's finish reached the server, completed 2 2" 'await_server "completed 2 2"'
  D back; sleep 2; D back; sleep 2; D tap Today --last; sleep 3 ;;
j4c)
  # Box 2, refusal: the other device finished the workout, so the server cannot take the phone's finish. Apply as correction is
  # tried, the store refuses (workout-closed), and the screen says why with Keep server only.
  note "== J4c box 2: stale finish while the other device finished the workout; refusal falls back to Keep server only"
  new_workout; fill 270 weight 60; fill 780 reps 8; ax shell input keyevent KEYCODE_BACK; sleep 1; tap 540 2168 "Log set" 3; tap 540 2168 "End rest"
  check "J4c: the first set reaches the server (in_progress 1 1)" 'await_server "in_progress 1 1"'
  offline; srv other-set; srv other-finish; finish_workout
  check "J4c: Finish works offline (not blocked)" 'D has "Saved on this device. Records are provisional until it syncs."'
  online; sleep 15; D tap Done; sleep 3; open_sync_centre; D tap "Sync now"; note "tap Sync now (the app can still be in its offline back-off)"; sleep 10; shot j4c-01-sync-centre
  check "J4c: Apply as correction and Keep server offered first" 'D has "Apply as correction" && D has "Keep server"'
  D tap "Apply as correction"; sleep 2; D tap "Apply as correction" --last; note "confirmed Apply as correction"; sleep 6; shot j4c-02-refused; cap L-07-sync-review-refused
  check "J4c: the reason is shown" 'D has "finished or discarded on the server" --contains'
  check "J4c: Keep server only: no Apply as correction, no crash" '! D has "Apply as correction" && D has "Keep server"'
  D tap "Keep server"; sleep 2; D tap "Keep server" --last; note "confirmed Keep server"; sleep 8
  check "J4c: the item cleared" 'D has "All caught up."'
  srv sets; check "J4c (Keep server): the server's copy stands, completed 2 2" '[[ $(newest) == "completed 2 2" ]]'
  D back; sleep 2; D back; sleep 2; D tap Today --last; sleep 3 ;;
j4d)
  # Box 2, a true same-set conflict: another device edits a set of the newest (finished, synced) workout; the phone, offline and
  # on its old copy, edits the same set from History (Edit set); then Apply as correction. Needs a finished workout from J1/J2.
  note "== J4d box 2: the same set edited on two devices; Apply as correction"
  offline; srv other-edit
  D wait "Choose a workout" 20; D tap "Choose a workout" --last; D wait "New programme" 20; sleep 2; D tap History --last; sleep 3
  D tap "Empty workout, " --contains; sleep 3; D tap "Set 1," --contains; sleep 3
  D fill Reps 10; sleep 1; D hidekeys; sleep 1; D scroll down; sleep 1; D tap Save; note "typed reps 10 and Save (offline)"; sleep 4; shot j4d-01-saved-offline
  for i in 1 2 3 4; do D has "Choose a workout" && break; D tap Done; sleep 2; D back; sleep 2; done
  online; sleep 15
  D tap Today --last; sleep 3; open_sync_centre; shot j4d-02-sync-centre
  check "J4d: Keep server and Apply as correction offered for the set" 'D has "Set" && D has "Apply as correction" && D has "Keep server" && ! D has "Keep mine"'
  srv sets; check "J4d: before the choice the server holds the other device's reps (9), not the phone's" '[[ $(node -pe "JSON.parse(process.argv[1]).find(s=>s.loads.includes(\"60x9\"))?1:0" "$REPLY") == 1 ]]'
  D tap "Apply as correction"; sleep 2; D tap "Apply as correction" --last; note "confirmed Apply as correction"; sleep 12; shot j4d-03-after-apply
  check "J4d: the item cleared" 'D has "All caught up."'
  srv sets; check "J4d (Apply as correction): the phone's reps (10) are on the server" '[[ $(node -pe "JSON.parse(process.argv[1]).find(s=>s.loads.includes(\"60x10\"))?1:0" "$REPLY") == 1 ]]'
  D back; sleep 2; D back; sleep 2; D tap Today --last; sleep 3 ;;
esac
