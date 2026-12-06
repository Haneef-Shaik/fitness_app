#!/bin/zsh
# SC-5-fix1 evidence: the offline cold-start journeys on the Android release APK, on emulator-5556 (AVD fitlog-ms2) only,
# against the SC-5 replay (http://10.0.2.2:56921). Uses SC-5's driver (docs/evidence/SC-5/tools/drive.mjs).
# usage: zsh journeys-offline.sh <replay dir> <apk path for the run record> [section letters to run, default ABCDE]
#   A  signed in and admitted: a cold start offline (airplane mode, then the backend stopped) opens Today from the saved profile
#   B  a set logged offline survives a kill and relaunch offline, and syncs exactly once when the network is back
#   C  an account that was never admitted on this device (activated on the server): load-failed with Try again, never Today
#   D  an account not yet onboarded: load-failed offline, never the notices; signed out offline: AuthFlow, and an offline
#      sign-in attempt shows the plain no-connection line and no database or transport text
#   E  a deleted account (the server answers and refuses it) is not opened from the cache while online
# The network is switched two ways: airplane mode (net.sh) and stopping or pausing the replay's containers by name. It only
# ever drives emulator-5556 and the containers of the project fitlog_sc5_replay. Sections B to E need A to have run first.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../.." && pwd)
SC5=$REPO/docs/evidence/SC-5/tools
D() { node $SC5/drive.mjs "$@"; }
PKG=com.fitlog.app
DB=supabase_db_fitlog_sc5_replay
KONG=supabase_kong_fitlog_sc5_replay
REST=supabase_rest_fitlog_sc5_replay
REPLAY=${1:?replay dir}
SECTIONS=${3:-ABCDE}
RUN=$(date +%H%M%S)
PW="an offline journey phrase 4"
OUT=$HERE/captures
FAILS=0
adbx() { adb -s emulator-5556 "$@"; }
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
dismiss_anr() { D has "System UI isn't responding" 2>/dev/null && D tap Wait; true; }
must() { # <text> <seconds> <label>
  D wait "$1" ${2:-25} --contains >/dev/null 2>&1 && { pass "$3"; return; }
  if D has "System UI isn't responding" >/dev/null 2>&1; then
    D tap Wait >/dev/null 2>&1; sleep 2
    D wait "$1" 15 --contains >/dev/null 2>&1 && { pass "$3 (after dismissing an emulator System UI ANR dialog)"; return; }
  fi
  fail "$3 (waited for: $1)"
}
never() { # <text> <label>: a text that must not be on screen
  D has "$1" --contains >/dev/null 2>&1 && fail "$2 (found: $1)" || pass "$2"
}
sql() { docker exec $DB psql -U postgres -d postgres -X -t -A -c "$1"; }
shot() { mkdir -p $OUT; adbx shell cmd uimode night yes >/dev/null; D shot $OUT/$1.png >/dev/null; echo "captured $1 ($2)"; }
launch() { adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8; dismiss_anr; }
kill_and_launch() { adbx shell am force-stop $PKG; launch; }
net_off() { zsh $HERE/net.sh off >/dev/null; }
net_on() { zsh $HERE/net.sh on >/dev/null; }
backend_stop() { docker stop $KONG >/dev/null; }
backend_start() {
  docker start $KONG >/dev/null
  for i in {1..40}; do curl -s -o /dev/null http://127.0.0.1:56921/auth/v1/health && return 0; sleep 2; done
  return 1
}
member() { node $HERE/make-member.mjs $REPLAY "$@" >/dev/null; }
# Press BACK only when the soft keyboard is up: with it down, BACK would leave the screen (or the app).
# Looks for a text on the current screen, then scrolls up (the set list sits above the form), then down. Leaves it on screen.
scroll_to() {
  D has "$1" --contains >/dev/null 2>&1 && return 0
  for i in 1 2 3 4 5; do D scroll up >/dev/null; sleep 2; D has "$1" --contains >/dev/null 2>&1 && return 0; done
  for i in 1 2 3 4 5 6 7 8 9 10; do D scroll down >/dev/null; sleep 2; D has "$1" --contains >/dev/null 2>&1 && return 0; done
  return 1
}
hidekb() { adbx shell dumpsys input_method | grep -q "mInputShown=true" && D hidekeys >/dev/null; sleep 1; }
sign_in() { # <email>
  D wait "I already have an account" 30 >/dev/null 2>&1 || true
  D tap "I already have an account" >/dev/null; must "Welcome back" 20 "log in opens"
  sleep 2; D fill Email "$1"; hidekb; D fill Password "$PW"; hidekb; sleep 1; D tap "Log in" --last
}
sign_out() { dismiss_anr; D tap Settings >/dev/null; sleep 3; D tap "Sign out" --last >/dev/null; sleep 5; }
uid() { sql "select id from auth.users where email='$1'"; }
sets() { sql "select count(*) from performed_sets where owner_id='$(uid $1)'"; }

[[ $(adbx emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
[[ $(docker ps --filter name=$DB --format '{{.Names}}') == $DB ]] || { echo "the SC-5 replay is not running"; exit 2; }
trap 'echo "== script ended, status $? =="; adb -s emulator-5556 shell svc power stayon false >/dev/null 2>&1; zsh $HERE/net.sh on >/dev/null 2>&1' EXIT
# the screen must stay on for the whole run: a sleeping emulator gives the driver no UI to read ("null root node")
adbx shell svc power stayon true
adbx shell input keyevent KEYCODE_WAKEUP
adbx shell wm dismiss-keyguard
adbx shell settings put system font_scale 1.0
adbx shell settings put global hide_error_dialogs 1
adbx shell cmd uimode night yes >/dev/null
net_on; backend_start || { echo "replay did not come back"; exit 2; }
echo "== run record =="
echo "date:   $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "commit: $(git -C $REPO rev-parse HEAD)"
[[ -f ${2:-} ]] && echo "apk:    $(basename $2), $(stat -f %z $2) bytes, sha256 $(shasum -a 256 $2 | cut -d' ' -f1)" || echo "apk:    (path not given)"
echo "device: $(adbx shell getprop ro.product.model | tr -d '\r'), Android $(adbx shell getprop ro.build.version.release | tr -d '\r'), emulator-5556"
A="off.a.$RUN@example.invalid"; C="off.c.$RUN@example.invalid"; N="off.n.$RUN@example.invalid"

if [[ $SECTIONS == *A* ]]; then
echo "== A signed in and admitted: a cold start offline opens Today from the saved profile =="
member $A "$PW" onboarded; member $C "$PW" onboarded; member $N "$PW" new
adbx shell pm clear $PKG >/dev/null; launch
sign_in $A
must "Settings" 60 "A: online sign-in reaches Today (the admitted marker is written on this open)"
echo "-- airplane mode on, app force-stopped, relaunched"
net_off; kill_and_launch
must "Settings" 60 "A: cold start in airplane mode opens Today from the saved profile"
never "load this" "A: no load-failed panel in airplane mode"
shot A1-airplane-cold-start-today "offline cold start in airplane mode, admitted account: Today"
net_on; sleep 3
echo "-- an online open first so the access token is fresh, then the backend stopped (no airplane mode), cold start"
kill_and_launch; must "Settings" 60 "A: online open again"
sleep 5; backend_stop; kill_and_launch
must "Settings" 60 "A: cold start with the backend stopped (connection refused) opens Today from the saved profile"
never "load this" "A: no load-failed panel with the backend stopped"
shot A2-backend-stopped-cold-start-today "offline cold start with the backend refusing connections, admitted account: Today"
backend_start
fi

if [[ $SECTIONS == *B* ]]; then
echo "== B a set logged offline survives a kill and relaunch, and syncs exactly once =="
kill_and_launch; must "Settings" 60 "B: online open (fresh token) before going offline"
sleep 5; net_off; backend_stop; kill_and_launch
must "Settings" 60 "B: Today opens offline"
BEFORE=$(sets $A); [[ $BEFORE == 0 ]] && pass "B: the account has no set on the server yet" || fail "B: the account has no set on the server yet ($BEFORE)"
D tap "Start workout" --last >/dev/null; must "Choose an exercise to log" 30 "B: an empty workout starts offline"
D tap "Add exercise" --last >/dev/null; must "Barbell bench press" 30 "B: the exercise list opens offline"
D tap "Barbell bench press" >/dev/null; must "Weight (kg)" 30 "B: the set form opens"
D fill "Weight (kg)" 60; D fill "Reps" 5; hidekb; sleep 2; D scroll down; sleep 2
D tap "Log set" --last >/dev/null; sleep 3
scroll_to "5 × 60 kg"; must "5 × 60 kg" 20 "B: the set is logged offline (5 x 60 kg listed)"
scroll_to "waiting to sync"; D has "waiting to sync" --contains >/dev/null 2>&1 && pass "B: the screen says it is saved on this device and waiting to sync" || fail "B: the screen says it is saved on this device and waiting to sync"
scroll_to "5 × 60 kg"
shot B1-set-logged-offline "a set logged offline, saved on this device, waiting to sync"
[[ $(sets $A) == 0 ]] && pass "B: the server still has no set while offline" || fail "B: the server still has no set while offline"
echo "-- kill and relaunch, still offline"
kill_and_launch
must "Resume workout" 60 "B: after a kill, offline, Today offers Resume workout"
D tap "Resume workout" --last >/dev/null
must "Barbell bench press" 40 "B: the resumed workout shows its exercise"
scroll_to "5 × 60 kg"; must "5 × 60 kg" 20 "B: after a kill and relaunch offline the logged set is still there"
shot B2-set-kept-after-kill-offline "after a kill and relaunch offline: the set is still listed"
[[ $(sets $A) == 0 ]] && pass "B: still no set on the server (nothing was sent offline)" || fail "B: still no set on the server"
echo "-- network back"
net_on; backend_start || fail "B: the backend came back"
adbx shell input keyevent HOME; sleep 2; launch
SYNCED=no
for i in {1..45}; do [[ $(sets $A) -ge 1 ]] && { SYNCED=yes; break; }; sleep 4; done
[[ $SYNCED == yes ]] && pass "B: the set reached the database after the network came back" || fail "B: the set reached the database after the network came back"
sleep 45
[[ $(sets $A) == 1 ]] && pass "B: exactly one row after waiting 45 s more (no duplicate)" || fail "B: exactly one row after waiting 45 s more ($(sets $A))"
ROW=$(sql "select reps||' x '||load_kg||' kg, deleted='||(deleted_at is not null) from performed_sets where owner_id='$(uid $A)'")
[[ $ROW == "5 x 60 kg, deleted=false" || $ROW == "5 x 60.0 kg, deleted=false" || $ROW == "5 x 60.00 kg, deleted=false" ]] && pass "B: the row read back from the database is 5 reps at 60 kg ($ROW)" || fail "B: the row read back is 5 x 60 kg ($ROW)"
kill_and_launch; sleep 40
[[ $(sets $A) == 1 ]] && pass "B: still exactly one row after a kill, relaunch and 40 s online" || fail "B: still exactly one row after a kill and relaunch ($(sets $A))"
D has "waiting to sync" --contains >/dev/null 2>&1 && fail "B: nothing is left waiting to sync" || pass "B: nothing is left waiting to sync"
fi

if [[ $SECTIONS == *C* ]]; then
echo "== C an activated account this device has never admitted: load-failed with Try again =="
D has "Resume workout" >/dev/null 2>&1 || true
kill_and_launch; must "Settings" 60 "C: online open as the first account"
sign_out; must "I already have an account" 30 "C: the first account signed out (its marker is forgotten)"
echo "-- the data service hangs (paused), so the gate for the second account never gets an answer; sign-in itself still works"
docker pause $REST >/dev/null
sign_in $C
must "load this" 60 "C: the gate gives up after its wait and shows the load-failed state"
must "Try again" 5 "C: with a Try again button"
never "Settings" "C: never Today, no data"
never "A couple of things first" "C: never the notices or onboarding"
shot C1-never-admitted-load-failed "an activated account never admitted on this device, the data service not answering: load-failed with Try again"
echo "-- backend stopped and airplane mode on, kill and relaunch"
docker unpause $REST >/dev/null; backend_stop; net_off; kill_and_launch
must "load this" 60 "C: cold start offline shows load-failed"
never "Settings" "C: still never Today offline"
never "A couple of things first" "C: still never onboarding offline"
echo "-- network back, Try again"
net_on; backend_start || fail "C: the backend came back"
sleep 3; D tap "Try again" --last >/dev/null
must "Settings" 60 "C: Try again works once the backend is back: Today opens"
shot C2-retry-opens-today "Try again after the backend returned: Today"
fi

if [[ $SECTIONS == *D* ]]; then
echo "== D not onboarded: never admitted offline; signed out offline shows AuthFlow =="
kill_and_launch; must "Settings" 60 "D: online open (the activated account, now admitted)"
sign_out; must "I already have an account" 30 "D: signed out"
sign_in $N
must "A couple of things first" 60 "D: an account that is verified but not onboarded gets the notices online"
echo "-- offline cold start for it"
net_off; backend_stop; kill_and_launch
must "load this" 60 "D: cold start offline shows load-failed, not the notices"
never "A couple of things first" "D: never onboarding offline"
never "Settings" "D: never Today offline (another account's cache on this device does not open for it)"
shot D1-not-onboarded-offline-load-failed "an account not yet onboarded, offline: load-failed with Try again"
net_on; backend_start || fail "D: the backend came back"
sleep 3; D tap "Try again" --last >/dev/null
must "A couple of things first" 60 "D: Try again online shows the notices"
D tap "I do not accept" >/dev/null; must "Start over" 20 "D: declining ends sign-up"
D tap "Start over" >/dev/null; sleep 5
must "Get started" 30 "D: signed out, online, the welcome screen"
echo "-- signed out, offline"
net_off; backend_stop; kill_and_launch
must "Get started" 60 "D: signed out and offline: AuthFlow (welcome) shows"
never "load this" "D: no load-failed panel when signed out"
shot D2-signed-out-offline-authflow "signed out and offline: the welcome screen of AuthFlow"
D tap "I already have an account" >/dev/null; must "Welcome back" 20 "D: log in opens offline"
sleep 2; D fill Email "$A"; hidekb; D fill Password "$PW"; hidekb; sleep 1; D tap "Log in" --last
must "No connection" 60 "D: an offline sign-in attempt says there is no connection"
for bad in "fetch failed" "java.net" "ConnectException" "AuthRetryable" "PostgREST" "supabase" "10.0.2.2" "56921"; do
  never "$bad" "D: the offline sign-in message shows no transport or database text ($bad)"
done
shot D3-offline-sign-in-message "an offline sign-in attempt: the plain no-connection line"
net_on; backend_start || fail "D: the backend came back"
fi

if [[ $SECTIONS == *E* ]]; then
echo "== E a real server answer is never read as 'no network': a deleted account (the server refuses it) is not opened =="
E="off.e.$RUN@example.invalid"
member $E "$PW" onboarded
kill_and_launch; D wait "I already have an account" 30 >/dev/null 2>&1 || true
sign_in $E
must "Settings" 60 "E: online sign-in reaches Today (the account is admitted on this device, its cache exists)"
sql "delete from auth.users where email='$E'" >/dev/null
[[ -z $(uid $E) ]] && pass "E: the account is deleted on the server" || fail "E: the account is deleted on the server"
echo "-- backend up, network on: kill and relaunch, the server now answers for a deleted account"
kill_and_launch; sleep 20
never "Settings" "E: a deleted account is not opened to Today (online, the server answered)"
if D has "load this" --contains >/dev/null 2>&1; then echo "note  E: the screen shows the load-failed panel (the server's answer was an error, which is not read as no network)"
elif D has "A couple of things first" --contains >/dev/null 2>&1; then echo "note  E: the screen shows the notices (the server's answer was 'not activated')"
else echo "note  E: the screen shows neither the load-failed panel nor the notices (see the capture)"; fi
shot E1-deleted-account-online-not-opened "a deleted account, online: the server answered, Today is not opened"
fi

adbx shell settings put global hide_error_dialogs 0
net_on
echo "== done: $FAILS FAIL =="
exit $FAILS
