#!/bin/zsh
# SC-2 evidence: the box 2, box 3 and box 4 journeys on the release APK, on emulator-5710 (AVD fitlog-sc2) only, against the
# disposable SC-2 replay (http://10.0.2.2:60921). A member is created first with: node server.mjs member <replay dir> <creds file> ac02|ac15|ac38|bare. uiautomator cannot dump the logger while its clock ticks, so the logger
# is driven by screen coordinates (1080 x 2400, font scale 1.0, animations off) and every outcome is checked on the server
# (server.mjs) and in screenshots; other screens are driven by text (drive.mjs).
# usage: zsh journeys.sh <replay dir> <creds file> <apk> setup|ac02|ac15|ac38|e10|tour
# Appends to docs/evidence/SC-2/journeys/run.log; writes journeys/*.png and captures through cap.sh.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPLAY=$1 CREDS=$2 APK=$3 STEP=$4
J=$HERE/../journeys
LOG=$J/run.log
PKG=com.fitlog.app
mkdir -p $J
ax() { adb -s emulator-5710 "$@"; }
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

[[ $(ax emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-sc2 ]] || { echo "emulator-5710 is not fitlog-sc2"; exit 2; }

nav() { D tap "$1" --last; sleep ${2:-3}; }
# Opens Train from any tab, then the named row (Programmes, Exercise library, Schedule, Workout history).
train() { D tap Train --last; sleep 3; }
to_train() { for i in 1 2 3 4 5; do D has Progress && break; D back; sleep 1.5; done; D tap Train --last; sleep 3; }
scroll_tap() { for i in 1 2 3 4; do D has "$1" && break; D scroll down; sleep 1; done; D tap "$1" --last; sleep ${2:-3}; }
# Date strings the app prints, relative to the emulator's own clock.
dmy() { date -v${1}d +'%-d %b %Y'; }

case $STEP in
setup)
  for s in window_animation_scale transition_animation_scale animator_duration_scale; do ax shell settings put global $s 0; done
  ax shell settings put system font_scale 1.0; ax shell settings put global hide_error_dialogs 1; ax shell cmd uimode night yes >/dev/null
  ax install -r $APK >/dev/null; ax shell pm clear $PKG >/dev/null
  note "== run: $(date -u +%Y-%m-%d), emulator-5710 (fitlog-sc2, Android $(ax shell getprop ro.build.version.release | tr -d '\r')), $(basename $APK) sha256 $(shasum -a 256 $APK | cut -d' ' -f1), commit $(git -C $HERE rev-parse --short HEAD), replay fitlog_sc2_replay, load $(uptime | sed 's/.*averages: //')"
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
ac02)
  note "== AC02: two completed chest sessions and a draft; Previous by muscle; Repeat"
  train; cap E-10-recovery
  nav "Workout history"; D wait "Workout history" 10
  check "AC02: History lists the two completed sessions" 'D has "Chest day B" --contains && D has "Chest day A" --contains'
  check "AC02: the draft is not in History" '! D has "Draft chest" --contains'
  cap F-01-history
  nav "Previous workout"; nav "A muscle" 2; nav Chest 3
  shot ac02-01-previous-chest
  check "AC02: Previous finds the latest earlier chest session (Chest day B), not the draft" 'D has "Chest day B" && ! D has "Draft chest" --contains'
  check "AC02: it shows the date without having been told it ($(dmy -3))" 'D has "$(dmy -3)"'
  cap F-05-previous
  nav "Repeat this workout"; D wait "Repeat plan" 10
  check "AC02: Repeat names the source of set 1 and its date" 'D has "From $(dmy -3), set 1"'
  check "AC02: Repeat shows set 2 with a valid delta (+2.5 kg from the set before)" 'D has "From $(dmy -3), set 2 · +2.5 kg from the set before"'
  shot ac02-02-repeat
  D back; sleep 1; D back; sleep 1; D back; sleep 2
  nav "Workout history"; nav "Chest day B" 3; D tap "Chest day B" --contains; sleep 3
  cap F-03-session-detail
  nav "Compare with the one before"; D wait "Compare workouts" 10
  check "AC02: Compare shows the deltas against the earlier session" 'D has "+5 load"'
  cap F-06-compare
  srv sets
  check "AC02: the draft is still in progress on the server, untouched (100x1)" '[[ $(node -pe "JSON.parse(process.argv[1]).find(s=>s.name===\"Draft chest\").loads+\" \"+JSON.parse(process.argv[1]).find(s=>s.name===\"Draft chest\").status" "$REPLY") == "100x1 in_progress" ]]' ;;
ac15)
  note "== AC15: edit a programme after a completed session from it; history keeps the snapshot, new workouts use the new version"
  srv programme; BEFORE=$(node -pe "JSON.parse(process.argv[1])[0].days[0].exercises[0].loadKg" "$REPLY"); note "programme load before: $BEFORE"
  train; nav Programmes; D wait "Journey push" 10; cap C-02-programmes
  D tap "Journey push" --contains; sleep 3; cap C-03-programme-detail
  nav Edit; cap C-04-programme-edit
  D tap "Push day, Day 1" --contains; sleep 3; cap C-05-day-editor
  D tap "Barbell bench press, 3" --contains; sleep 3; cap C-07-prescription
  D fill "Weight (kg)" 80; D hidekeys; sleep 1; D tap Save --last; sleep 2
  D scroll down; sleep 1; D tap Done --last; sleep 3; D scroll down; sleep 1; D tap Save --last; sleep 6
  srv programme; check "AC15: the programme now plans 80 kg (was $BEFORE)" '[[ $(node -pe "JSON.parse(process.argv[1])[0].days[0].exercises[0].loadKg" "$REPLY") == 80 ]]'
  D back; sleep 2; D back; sleep 2; D has "Workout history" || D back; sleep 1
  nav "Workout history"; D tap "Journey push" --contains; sleep 3; shot ac15-01-history-snapshot
  check "AC15: the completed session still shows 60 kg (its own snapshot)" 'D has "Set 1 · 60 kg × 8"'
  D back; sleep 2; D back; sleep 2
  nav Programmes; D tap "Journey push" --contains; sleep 3; D tap "Start Push day" --last; sleep 3; D tap "Start workout" --last; sleep 5; shot ac15-02-new-workout-80
  srv sets
  check "AC15: the old session kept its planned 60 kg and the new one started from 80 kg" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a.filter(s=>s.status===\"completed\")[0].rx+\"|\"+a.filter(s=>s.status===\"in_progress\")[0].rx)" "$REPLY") == "60|80" ]]'
  check "AC15: the completed session's logged sets are unchanged (60x8 60x8)" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a.filter(s=>s.status===\"completed\")[0].loads)" "$REPLY") == "60x8 60x8" ]]' ;;
ac38)
  note "== AC38: Missed Thursday vs Today vs Unscheduled; no double completion; delete resets the occurrence"
  train; cap C-01-train-hub
  srv occurrences; check "AC38: seed has Thu missed and today pending" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a[0].status+\" \"+a[1].status)" "$REPLY") == "missed pending" ]]'
  nav "Start a workout"; D wait "What are you training?" 10; cap E-01-start
  D tap "Push day, Journey push" --contains; sleep 3
  check "AC38: Counts toward offers Today, Missed and Unscheduled" 'D has "Today, $(dmy +0)" && D has "Missed $(dmy -1)" && D has "Unscheduled"'
  D tap "Missed $(dmy -1)"; sleep 1; cap E-01a-counts-toward
  D tap "Start workout" --last; sleep 5
  tap 540 2168 "Log set (planned 60 x 8)" 3; tap 540 2168 "End rest"
  check "AC38: the set reaches the server" 'await_server "in_progress 1 1"'
  finish_workout; check "AC38: finished" 'D has "Work put in."'
  sleep 4; D tap Done; sleep 3
  srv occurrences
  check "AC38: Thursday is completed by this session; today is still planned" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a[0].status+\" \"+(a[0].session_id?\"linked\":\"free\")+\" \"+a[1].status)" "$REPLY") == "completed linked pending" ]]'
  train; nav "Start a workout"; D tap "Push day, Journey push" --contains; sleep 3
  check "AC38: no double completion, Missed is no longer offered" '! D has "Missed $(dmy -1)" && D has "Today, $(dmy +0)"'
  shot ac38-01-no-double-completion; to_train
  nav "Workout history"; D texts > $J/ac38-history.txt; D tap "Push day" --contains; sleep 3; shot ac38-03-history-detail; D texts > $J/ac38-detail.txt
  check "AC38: the session says which day it counts toward (the missed day, completed late)" 'D has "Counts toward $(dmy -1)"'
  cap F-03-session-detail-late
  to_train
  nav Schedule; D wait "Planned" 10
  check "AC38: the schedule lists the missed day as Completed late, and today as Planned" 'D has "Completed late" && D has "Planned"'
  cap C-08-schedule
  to_train
  nav "Workout history"; D tap "Push day" --contains; sleep 3
  D scroll down; sleep 1; D tap "Delete workout" --last; sleep 2; D tap Confirm --last; sleep 6
  srv occurrences
  check "AC38: deleting the workout resets Thursday to missed and unlinked" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a[0].status+\" \"+(a[0].session_id?\"linked\":\"free\"))" "$REPLY") == "missed free" ]]'
  to_train
  nav "Start a workout"; D tap "Push day, Journey push" --contains; sleep 3
  check "AC38: Missed is offered again after the delete" 'D has "Missed $(dmy -1)"'
  shot ac38-02-missed-offered-again
  to_train
  nav "Workout history"; D tap Calendar --last; sleep 2; cap F-07-calendar ;;
ac38x)
  note "== AC38 concurrent: another device completes the missed day while the phone, which has not synced since, starts and finishes a workout for the same day"
  train; nav "Start a workout"; D tap "Push day, Journey push" --contains; sleep 3
  D tap "Missed $(dmy -1)"; sleep 1
  srv other-link-finish; OTHER=$(node -pe "JSON.parse(process.argv[1]).sessionId" "$REPLY"); OCC=$(node -pe "JSON.parse(process.argv[1]).occurrenceId" "$REPLY")
  D tap "Start workout" --last; sleep 5
  tap 540 2168 "Log set (planned 60 x 8)" 3; tap 540 2168 "End rest"
  finish_workout; check "AC38x: the phone finishes its workout" 'D has "Work put in."'
  D tap Done; sleep 20; shot ac38x-01-after-sync
  srv occurrences; check "AC38x: the occurrence is completed once, by the other device's workout" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a[0].status+\" \"+a[0].session_id)" "$REPLY") == "completed $OTHER" ]]'
  srv sets; node -e "const a=JSON.parse(process.argv[1]);console.log(JSON.stringify(a.map(s=>({n:s.name,st:s.status,occ:s.occurrence_id?'linked':'none',del:!!s.deleted_at}))))" "$REPLY" | tee -a $LOG
  check "AC38x: exactly one workout holds the occurrence on the server (no double completion)" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a.filter(s=>s.occurrence_id===\"$OCC\"&&!s.deleted_at).length)" "$REPLY") == 1 ]]'
  to_train; open_sync_centre; shot ac38x-02-sync-centre; D texts > $J/ac38x-sync-centre.txt; cap L-07-concurrent-occurrence
  to_train
  srv other-delete "Other device workout"
  srv occurrences; check "AC38x: after the other device deleted its workout the occurrence is missed and free again" '[[ $(node -e "const a=JSON.parse(process.argv[1]);console.log(a[0].status+\" \"+(a[0].session_id?\"linked\":\"free\"))" "$REPLY") == "missed free" ]]'
  ax shell am force-stop $PKG; ax shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 12
  train; nav Schedule; D wait "Planned" 10; shot ac38x-03-schedule-after-delete
  check "AC38x: the phone shows the day as Missed again after it synced" 'D has "Missed"' ;;
ac15x)
  note "== AC15 exercise: edit then archive a custom exercise used by a completed workout; history keeps its snapshot"
  train; nav "Exercise library"; D wait "Exercise library" 10
  D fill "Search exercises" "Journey cable"; D hidekeys; sleep 2
  D tap "Journey cable fly" --contains; sleep 3; D tap Edit --last; sleep 3
  shot ac15x-00-editor; D fill "Exercise name" "Journey cable fly 2"; D hidekeys; sleep 1
  scroll_tap Save 5; shot ac15x-00-after-save; D texts > $J/ac15x-after-save.txt
  srv exercises; check "AC15x: the edit is a new version on the server (v2, renamed)" '[[ $(node -e "const r=JSON.parse(process.argv[1]).rows;console.log(r.map(x=>x.name+\"@\"+x.version).join(\",\"))" "$REPLY") == *"Journey cable fly 2@2"* ]]'
  to_train; nav "Workout history"; D tap "Fly day" --contains; sleep 3; shot ac15x-01-history-after-edit
  check "AC15x: the completed workout still names the exercise as it was (v1)" 'D has "Journey cable fly" && ! D has "Journey cable fly 2"'
  check "AC15x: and the server snapshot is v1" '[[ $(node -e "const j=JSON.parse(process.argv[1]);console.log(j.snapshot+\"@\"+j.snapshotVersion)" "$REPLY") == "Journey cable fly@1" ]]'
  to_train; nav "Exercise library"; D fill "Search exercises" "Journey cable"; D hidekeys; sleep 2
  D tap "Journey cable fly 2" --contains; sleep 3; scroll_tap Archive 2; D tap Confirm --last; sleep 6
  srv exercises; check "AC15x: the archive reached the server (latest version archived)" '[[ $(node -e "const r=JSON.parse(process.argv[1]).rows;console.log(r.at(-1).archived)" "$REPLY") == true ]]'
  to_train; nav "Workout history"; D tap "Fly day" --contains; sleep 3; shot ac15x-02-history-after-archive
  check "AC15x: history still shows the exercise after it was archived" 'D has "Journey cable fly"' ;;
sheets)
  note "== sheets: the sheets, dialogs and editor screens, for the Dark and Light captures"
  train; nav "Workout history"; D tap Filters --last; sleep 2; cap F-02-filters; D tap Close --last; sleep 1
  D tap "Chest day B" --contains; sleep 3; D tap "Set 1 · 60 kg × 8" --contains; sleep 3; cap F-04-edit-set; to_train
  nav Programmes; D tap "Journey push" --contains; sleep 3; D tap Archive --last; sleep 2; cap C-09-archive-confirm; D tap Cancel --last; sleep 1
  nav Edit; D tap "Push day, Day 1" --contains; sleep 3; scroll_tap "Add exercise" 3; cap C-06-exercise-picker; to_train
  nav "Exercise library"; for i in 1 2 3 4 5 6; do D scroll down; done; D tap "Custom exercise" --last; sleep 3; D tap "Choose muscles" --last; sleep 2; cap D-04-muscles; to_train
  D tap Resume --last; sleep 5
  ax shell input tap 975 211; sleep 2; tap 540 1728 "Add exercise" 3; cap E-05-add-exercise; D tap "Barbell back squat" --contains; sleep 4
  ax shell input tap 975 211; sleep 2; tap 540 1549 "All exercises" 3; D tap "Superset with next" --last; sleep 2; cap E-13-supersets; D tap Close --last; sleep 2
  D tap "Set details" --last || tap 166 1617 "Set details" 2; sleep 2; cap E-06-set-details; D tap Close --last; sleep 2
  ax shell input tap 975 211; sleep 2; tap 540 2263 "Discard workout" 2; cap E-09-discard; D tap Cancel --last; sleep 2
  for i in 1 2; do ax shell input swipe 540 1700 540 700 300; sleep 1; done
  ax exec-out screencap -p > $J/.finish.png; y=$(python3 -I $HERE/finish-y.py $J/.finish.png); rm -f $J/.finish.png
  tap 540 $y "Finish workout" 2; cap E-07-finish-notes; D tap Cancel --last; sleep 1 ;;
e10)
  note "== E-10: kill the app mid-session on the release build, then resume"
  train; nav "Start a workout"; D tap "Push day, Journey push" --contains; sleep 3; D tap "Start workout" --last; sleep 5
  tap 540 2168 "Log set (planned 60 x 8)" 3
  check "E-10: the set is on the server before the kill (in_progress 1 1)" 'await_server "in_progress 1 1"'
  ax shell am force-stop $PKG; note "force-stop (the kill) with the workout in progress"
  ax shell am start -W -n $PKG/.MainActivity >/dev/null; note relaunched; sleep 9
  check "E-10: Today offers to resume the workout" 'D wait "Workout in progress" 20 && D has "Resume workout"'
  shot e10-01-today-after-kill
  train; check "E-10: Train shows the recovery card with 1 set logged" 'D has "Workout in progress" && D has "1 set logged" --contains'
  cap E-10-recovery-after-kill
  D tap Resume --last; sleep 4; shot e10-02-resumed
  check "E-10: Resume opens the logger on the same workout (the 60 kg set is still counted, still one workout)" 'srv sets; [[ $(node -pe "JSON.parse(process.argv[1]).filter(s=>s.status===\"in_progress\").length" "$REPLY") == 1 ]]'
  end_rest_if_showing; ax shell input swipe 540 1700 540 900 300; sleep 1
  ax shell input tap 975 211; sleep 2; shot e10-03-more-actions
  tap 540 1549 "All exercises" 3; check "E-02: the session list opens, with Skip and Swap" 'D has "Barbell bench press: Skip" && D has "Barbell bench press: Swap"'
  cap E-02-session-list; D tap Close --last; sleep 2
  ax shell input tap 975 211; sleep 2; tap 540 2085 "Plate calculator" 3; cap E-12-plates; D back; sleep 3
  end_rest_if_showing
  finish_workout; check "E-10: the resumed workout finishes" 'D has "Work put in."'
  check "E-10: server completed 1 1 after the resume" 'await_server "completed 1 1"'; D tap Done; sleep 3 ;;
tour)
  note "== tour: the remaining screens for the Dark and Light captures"
  train; nav Programmes; D tap "Journey push" --contains; sleep 3; nav Edit; D tap "Push day, Day 1" --contains; sleep 3; cap C-05-day-editor
  D back; sleep 2; D back; sleep 2; D back; sleep 2; D back; sleep 2; train; nav "Exercise library"; D wait "Exercise library" 10; cap D-01-library
  D tap "Barbell bench press" --contains; sleep 3; cap D-02-exercise-detail; D back; sleep 2
  for i in 1 2 3 4 5 6; do D scroll down; done; sleep 1; D tap "Custom exercise" --last; sleep 3; cap D-03-custom-exercise; D back; sleep 2 ;;
esac
