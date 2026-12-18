#!/bin/zsh
# AP-1 evidence: the box 2, box 3 and box 4 journeys on the release APK, on emulator-5790 (AVD fitlog-ap1) only, against the
# disposable AP-1 replay (http://10.0.2.2:61821). A member is created first with: node server.mjs member <replay dir> <creds file>. uiautomator cannot dump the logger while its clock ticks, so the logger
# is driven by screen coordinates (1080 x 2400, font scale 1.0, animations off) and every outcome is checked on the server
# (server.mjs) and in screenshots; other screens are driven by text (drive.mjs).
# usage: zsh journeys.sh <replay dir> <creds file> <apk> setup|programmes|days|exercises|foods
# Appends to docs/evidence/AP-1/journeys/run.log; writes journeys/*.png and captures through cap.sh.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPLAY=$1 CREDS=$2 APK=$3 STEP=$4
J=$HERE/../journeys
LOG=$J/run.log
PKG=com.fitlog.app
mkdir -p $J
ax() { adb -s emulator-5790 "$@"; }
D() { node $HERE/drive.mjs "$@"; }
note() { echo "$(date -u +%H:%M:%S) $*" | tee -a $LOG; }
tap() { ax shell input tap $1 $2; note "tap $1,$2 ${3:-}"; sleep ${4:-1.5}; }
shot() { ax exec-out screencap -p > $J/$1.png; note "screenshot journeys/$1.png"; }
cap() { zsh $HERE/cap.sh $1 >/dev/null || { note "FAIL  capture $1: the wanted theme never showed"; return 1; }; note "captured $1 (dark and light)"; }
srv() { local out; out=$(node $HERE/server.mjs $1 $REPLAY $CREDS "${2:-}"); note "server $1: $out"; REPLY=$out; }
offline() { ax shell cmd connectivity airplane-mode enable; note "airplane mode on"; sleep 2; }
online() { ax shell cmd connectivity airplane-mode disable; note "airplane mode off"; }
check() { if eval "$2"; then note "PASS  $1"; else note "FAIL  $1"; fi; }
# sets of the newest workout, from the last `srv sets` reply
newest() { node -e 'const a=JSON.parse(process.argv[1]);const s=a.at(-1);console.log(`${s.status} ${s.sets} ${s.distinctMutations}`)' "$REPLY"; }
legacy_new_workout() {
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

[[ $(ax emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ap1 ]] || { echo "emulator-5790 is not fitlog-ap1"; exit 2; }

nav() { D tap "$1" --last; sleep ${2:-3}; }
# Opens Train from any tab, then the named row (Programmes, Exercise library, Schedule, Workout history).
train() { to_train; }
to_train() { for i in 1 2 3 4 5; do D has Progress && break; D back; sleep 1.5; done; D tap Train --last; sleep 3; }
scroll_tap() { for i in 1 2 3 4; do D has "$1" && break; D scroll down; sleep 1; done; D tap "$1" --last; sleep ${2:-3}; }
# Date strings the app prints, relative to the emulator's own clock.
dmy() { date -v${1}d +'%-d %b %Y'; }

case $STEP in
setup)
  for s in window_animation_scale transition_animation_scale animator_duration_scale; do ax shell settings put global $s 0; done
  ax shell settings put system font_scale 1.0; ax shell settings put global hide_error_dialogs 1; ax shell cmd uimode night yes >/dev/null
  ax install -r $APK >/dev/null; ax shell pm clear $PKG >/dev/null
  note "== run: $(date -u +%Y-%m-%d), emulator-5790 (fitlog-ap1, Android $(ax shell getprop ro.build.version.release | tr -d '\r')), $(basename $APK) sha256 $(shasum -a 256 $APK | cut -d' ' -f1), commit $(git -C $HERE rev-parse --short HEAD), replay fitlog_ap1_replay, load $(uptime | sed 's/.*averages: //')"
  ax shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8
  E=$(node -pe "require('$CREDS').email"); P=$(node -pe "require('$CREDS').password")
  D tap "I already have an account"; sleep 3; D fill Email "$E"; D hidekeys; D fill Password "$P"; D hidekeys; sleep 1
  D tap "Log in" --last; sleep 10; note "signed in as $E (synthetic)"
  D tap Next --last; D wait "How much have you trained?" 20 && D tap "New to training" --contains; D tap Next --last
  D wait "Which days do you train?" 20 && D tap 4; D tap "Full gym"; D tap Next --last
  D wait "What is the goal?" 20 && D tap "Get stronger"; D tap Next --last
  D wait "About your body" 20 && D tap Skip --last; D wait "Your starting targets" 25 && D tap "No food targets for now"; sleep 4
  D tap "I will choose later"; sleep 4; D tap "Open Today"; sleep 5
  check "setup: Today opens" 'D has "Choose a workout" || D has "Start workout" || D has "Resume workout"' ;;
programmes)
  note "== AP-1 programmes: rename, copy, archive, restore, delete (unused), delete refused (in use) -> archive instead"
  pj() { node -pe "const a=JSON.parse(process.argv[1]);$1" "$REPLY"; }
  to_train; nav Programmes 3
  D wait "Spare plan" 15; D tap "Spare plan" --contains; sleep 3
  D tap Manage --last; sleep 2; cap manage-programme-sheet
  D tap Rename --last; sleep 2; D fill Name "Spare plan renamed"; D hidekeys; sleep 1; shot prog-rename-sheet; D tap "Save name"; sleep 6
  srv programmes; check "programme rename: the server holds 'Spare plan renamed' at version 4" '[[ $(pj "a.find(p=>p.name==\"Spare plan renamed\").version") == 4 ]]'
  D tap Manage --last; sleep 2; D tap "Make a copy" --last; sleep 6
  D wait "Spare plan renamed (copy)" 15; shot prog-copy-opened
  srv programmes; check "programme copy: a second programme 'Spare plan renamed (copy)' is on the server and the original is untouched" '[[ $(pj "a.filter(p=>p.name.startsWith(\"Spare plan renamed\")).length") == 2 ]]'
  D tap Manage --last; sleep 2; D tap Archive --last; sleep 2; D wait "Confirm" 10; cap archive-programme-dialog; D tap Confirm --last; sleep 6
  srv programmes; check "programme archive: the copy is archived on the server" '[[ $(pj "a.find(p=>p.name===\"Spare plan renamed (copy)\").archived") == true ]]'
  D wait "Programmes" 10; shot prog-list-after-archive
  check "archived programme is listed under Archived" 'D has "Archived"'
  D tap "Spare plan renamed (copy)" --contains; D wait "Restore programme" 10 || { note "FAIL  the restore dialog did not open"; }; cap restore-programme-dialog
  D tap Restore --last; sleep 6
  srv programmes; check "programme restore: the copy is live again on the server" '[[ $(pj "a.find(p=>p.name===\"Spare plan renamed (copy)\").archived") == false ]]'
  # delete the copy (unused): a confirmation first, then gone on the server
  D wait "Programmes" 10; D tap "Spare plan renamed (copy)" --contains; sleep 3
  D tap Manage --last; sleep 2; D tap Delete --last; sleep 2; D wait "Delete this programme?" 10; shot delete-programme-dialog
  srv programmes; check "programme delete asks first: nothing is deleted before the confirmation" '[[ $(pj "a.filter(p=>p.name===\"Spare plan renamed (copy)\").length") == 1 ]]'
  D tap Delete --last; sleep 6
  srv programmes; check "programme delete (unused): the copy is gone from the server" '[[ $(pj "a.filter(p=>p.name===\"Spare plan renamed (copy)\").length") == 0 ]]'
  D wait "Programmes" 10; check "the deleted programme is gone from the list" '! D has "Spare plan renamed (copy)" --contains'
  # in use: a workout was started from Journey push
  D wait "Journey push, 2 days" 15 --contains; D tap "Journey push, 2 days" --contains; D wait "Manage" 15 && D tap Manage --last; sleep 2; D tap Delete --last; sleep 2; D wait "Delete this programme?" 10; D tap Delete --last; sleep 6
  D wait "started from this programme" 15 --contains; shot programme-in-use
  srv programmes; check "programme delete (in use): refused, 'Journey push' is still on the server" '[[ $(pj "a.filter(p=>p.name===\"Journey push\").length") == 1 ]]'
  check "the refusal offers Archive instead" 'D has "Archive instead"'
  D tap "Archive instead"; sleep 7
  srv programmes; check "archive instead: 'Journey push' is archived on the server, history kept" '[[ $(pj "a.find(p=>p.name===\"Journey push\").archived") == true ]]'
  # restore it from the list for the day journey
  D wait "Journey push, 2 days" 15 --contains; D tap "Journey push, 2 days" --contains; D wait "Restore programme" 10; D tap Restore --last; sleep 6
  srv programmes; check "restore: 'Journey push' is live again" '[[ $(pj "a.find(p=>p.name===\"Journey push\").archived") == false ]]' ;;
days)
  note "== AP-1 plan days: archive, restore, copy, delete"
  day() { srv programmes >/dev/null; node -pe "const p=JSON.parse(process.argv[1]).find(p=>p.name==='Journey push');p.days.map(d=>d.name+(d.archived?'*':'')).join('|')" "$REPLY"; }
  to_train; nav Programmes 3; D wait "Journey push, 2 days" 15 --contains; D tap "Journey push, 2 days" --contains; D wait "Manage day Pull day" 15
  D tap "Manage day Pull day"; sleep 2; cap manage-day-sheet
  D tap Archive --last; sleep 2; D wait "Archive this day?" 10; D tap Confirm --last; sleep 6
  check "day archive: Pull day is flagged archived on the server" '[[ $(day) == "Push day|Pull day*" ]]'
  check "the archived day is listed under Archived days and no longer offered to start" 'D has "Archived days" && ! D has "Start Pull day"'
  cap archived-days-section
  D tap "Manage day Pull day"; sleep 2; D tap Restore --last; sleep 2; D tap Confirm --last; sleep 6
  check "day restore: Pull day is live again" '[[ $(day) == "Push day|Pull day" ]]'
  D tap "Manage day Push day"; sleep 2; D tap "Make a copy" --last; sleep 6
  check "day copy: 'Push day (copy)' sits after the original on the server" '[[ $(day) == "Push day|Push day (copy)|Pull day" ]]'
  D tap "Manage day Push day (copy)"; sleep 2; D tap Delete --last; sleep 2; D wait "Delete this day?" 10; shot delete-day-dialog
  check "day delete asks first: the copy is still there" '[[ $(day) == "Push day|Push day (copy)|Pull day" ]]'
  D tap Delete --last; sleep 6
  check "day delete: the copy is gone on the server" '[[ $(day) == "Push day|Pull day" ]]' ;;
exercises)
  note "== AP-1 exercises: in-use refusal, archive instead, restore, delete unused, look-alike warning"
  pj() { node -pe "const a=JSON.parse(process.argv[1]);$1" "$REPLY"; }
  to_train; nav "Exercise library" 3; D fill "Search exercises" "Journey"; D hidekeys; sleep 2
  D tap "Journey row" --contains; D wait Manage 10; D tap Manage --last; sleep 2; D tap Delete --last; sleep 2; D tap Delete --last; sleep 6
  D wait "used in a programme" 10 --contains; shot exercise-in-use
  srv exercises; check "exercise delete (in use): refused, 'Journey row' is still on the server" '[[ $(pj "a.filter(e=>e.name===\"Journey row\").length") == 1 ]]'
  D tap "Archive instead"; sleep 7
  srv exercises; check "archive instead: 'Journey row' is archived on the server" '[[ $(pj "a.find(e=>e.name===\"Journey row\").archived") == true ]]'
  D tap "Show archived"; sleep 2; check "the archived exercise is found under Show archived" 'D has "Journey row, Cable machine · Chest, Archived"'
  shot exercise-archived-listed
  D tap "Journey row" --contains; D wait Manage 10; D tap Manage --last; sleep 2; D tap Restore --last; sleep 2; D tap Confirm --last; sleep 6
  srv exercises; check "exercise restore: 'Journey row' is live again" '[[ $(pj "a.find(e=>e.name===\"Journey row\").archived") == false ]]'
  D wait "Search exercises" 10; D tap "Journey cable fly" --contains; D wait Manage 10; D tap Manage --last; sleep 2; D tap Delete --last; sleep 2; D wait "Delete this exercise?" 10; shot delete-exercise-dialog
  srv exercises; check "exercise delete asks first: still on the server" '[[ $(pj "a.filter(e=>e.name===\"Journey cable fly\").length") == 1 ]]'
  D tap Delete --last; sleep 6
  srv exercises; check "exercise delete (unused): 'Journey cable fly' is gone from the server" '[[ $(pj "a.filter(e=>e.name===\"Journey cable fly\").length") == 0 ]]'
  D wait "Search exercises" 10; D tap "Journey row" --contains; D wait Manage 10; D tap Manage --last; sleep 2; D tap Rename --last; sleep 2
  D fill Name "Bench press"; D hidekeys; sleep 1; check "rename to a name that already exists warns" 'D has "You already have" --contains || D has "looks like" --contains'; cap similar-name-warning
  D tap "Save name"; sleep 6; srv exercises; check "the duplicate name is still saved (a warning, not a block)" '[[ $(pj "a.filter(e=>e.name===\"Bench press\").length") == 1 ]]' ;;
foods)
  note "== AP-1 foods: archived list, restore, delete refused (in a meal), delete unused"
  pj() { node -pe "const a=JSON.parse(process.argv[1]);$1" "$REPLY"; }
  for i in 1 2 3 4 5 6; do D has Progress && break; D back; sleep 1.5; done; D tap Food --last; sleep 3; for i in 1 2 3; do D scroll down; sleep 1; done; D tap "Add food" --last; sleep 3; D tap "Search foods" --contains; sleep 3
  D tap Archived --last; sleep 2; check "the Archived chip lists the archived food and not the live ones" 'D has "Journey old paneer" --contains && ! D has "Journey dal" --contains'; cap foods-archived-list
  D tap "Journey old paneer" --contains; D wait Manage 10; D tap Manage --last; sleep 2; D tap Restore --last; sleep 2; D tap Confirm --last; sleep 6
  srv foods; check "food restore: 'Journey old paneer' is live again on the server" '[[ $(pj "a.find(f=>f.name===\"Journey old paneer\").archived") == false ]]'
  D wait "Search foods" 10; D tap "Journey sabzi" --contains; sleep 3; for i in 1 2; do D scroll down; sleep 1; done; D tap "Edit food" --last; D wait Manage 10; D tap Manage --last; sleep 2; D tap Delete --last; sleep 2; D tap Delete --last; sleep 6
  D wait "in a meal or a recipe" 10 --contains; shot food-in-use
  srv foods; check "food delete (in a meal): refused, 'Journey sabzi' is still on the server" '[[ $(pj "a.filter(f=>f.name===\"Journey sabzi\").length") == 1 ]]'
  D back; sleep 2; D back; sleep 2; D wait "Search foods" 10; D tap "Journey dal" --contains; sleep 3; for i in 1 2; do D scroll down; sleep 1; done; D tap "Edit food" --last; D wait Manage 10; D tap Manage --last; sleep 2; D tap Delete --last; sleep 2; D wait "Delete this food?" 10; shot delete-food-dialog
  srv foods; check "food delete asks first: still on the server" '[[ $(pj "a.filter(f=>f.name===\"Journey dal\").length") == 1 ]]'
  D tap Delete --last; sleep 6
  srv foods; check "food delete (unused): 'Journey dal' is gone from the server" '[[ $(pj "a.filter(f=>f.name===\"Journey dal\").length") == 0 ]]' ;;
esac
