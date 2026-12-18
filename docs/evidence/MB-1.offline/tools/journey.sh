#!/bin/zsh
# MB-1.offline box 3: the offline-start journeys on the Android release APK, on emulator-5810 (AVD fitlog-mb1o, a copy of
# fitlog-sc6) only, against the disposable replay project fitlog_mb1o_replay (http://10.0.2.2:62021).
# usage: zsh journey.sh <replay dir> <apk path> [sections, default ABCDE]
#   A  sign in online, so the device admits the account
#   B  flight mode, phone clock two hours on (the access token's life is one hour), five cold starts: Today opens with the
#      offline notice, timed from the launch command to the first screen read that shows Today (an upper bound)
#   C  the account is disabled on the server while the phone is offline; the network returns: the app says the account is no
#      longer available, and a later offline start does not open it
#   D  a session revoked on the server while offline: the same
#   E  an account this device never admitted (signed in, setup not finished) is not opened from a cache offline
# Only ever drives emulator-5810 and the containers of fitlog_mb1o_replay. The phone clock is put back at the end.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
REPLAY=${1:?replay dir}; APK=${2:?apk}; SECTIONS=${3:-ABCDE}
EMU=emulator-5810; PKG=com.fitlog.app
DB=supabase_db_fitlog_mb1o_replay
D() { node $HERE/drive.mjs "$@"; }
adbx() { adb -s $EMU "$@"; }
sql() { docker exec $DB psql -U postgres -d postgres -X -t -A -c "$1"; }
OUT=$REPO/docs/evidence/MB-1.offline/captures; mkdir -p $OUT
RUN=$(date +%H%M%S); PW="an offline journey phrase 4"; FAILS=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
must() { D wait "$1" ${2:-25} --contains >/dev/null 2>&1 && pass "$3" || fail "$3 (waited for: $1)"; }
never() { D has "$1" --contains >/dev/null 2>&1 && fail "$2 (found: $1)" || pass "$2"; }
shot() { D shot $OUT/$1.png >/dev/null; echo "captured $1 ($2)"; }
net_off() { adbx shell cmd connectivity airplane-mode enable; sleep 3; }
net_on() { adbx shell cmd connectivity airplane-mode disable; sleep 3; }
member() { node $HERE/make-member.mjs $REPLAY "$@" >/dev/null; }
uid() { sql "select id from auth.users where email='$1'"; }
hidekb() { adbx shell dumpsys input_method | grep -q "mInputShown=true" && D hidekeys >/dev/null; sleep 1; }
launch() { adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 6; }
kill_and_launch() { adbx shell am force-stop $PKG; launch; }
sign_in() {
  D wait "I already have an account" 40 >/dev/null 2>&1 || true
  D tap "I already have an account" >/dev/null; must "Welcome back" 20 "log in opens"
  sleep 2; D fill Email "$1"; hidekb; D fill Password "$PW"; hidekb; sleep 1; D tap "Log in" --last
}
# The phone clock: auto time off, then moved by a number of seconds from the host's now. `adb root` works on this image.
clock_set() { adbx shell settings put global auto_time 0; adbx shell date -u "$(date -u -v${1} +%m%d%H%M%Y.%S)" >/dev/null; }
clock_back() { adbx shell date -u "$(date -u +%m%d%H%M%Y.%S)" >/dev/null; adbx shell settings put global auto_time 1; }
# Milliseconds from `am start` to the first read of the screen that shows $1 (an upper bound: a read takes about a second).
timed_start() {
  adbx shell "am force-stop $PKG; t0=\$(date +%s%N); am start -W -n $PKG/.MainActivity >/dev/null; while true; do uiautomator dump /sdcard/t.xml >/dev/null 2>&1; if grep -q '$1' /sdcard/t.xml; then echo \$(( (\$(date +%s%N) - t0) / 1000000 )); break; fi; if [ \$(( (\$(date +%s%N) - t0) / 1000000000 )) -gt 40 ]; then echo timeout; break; fi; done" | tr -d '\r'
}
reset_app() { adbx shell pm clear $PKG >/dev/null; launch; }

adbx root >/dev/null 2>&1; sleep 2
[[ $(adbx emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-mb1o ]] || { echo "$EMU is not fitlog-mb1o"; exit 2; }
[[ $(docker ps --filter name=$DB --format '{{.Names}}') == $DB ]] || { echo "the replay is not running"; exit 2; }
trap 'echo "== script ended, status $? =="; adb -s emulator-5810 shell cmd connectivity airplane-mode disable >/dev/null 2>&1; clock_back' EXIT
adbx shell svc power stayon true; adbx shell input keyevent KEYCODE_WAKEUP; adbx shell wm dismiss-keyguard
adbx shell settings put global hide_error_dialogs 1; adbx shell cmd uimode night yes >/dev/null
net_on; clock_back
echo "== run record =="
echo "date:   $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "commit: $(git -C $REPO rev-parse HEAD)"
echo "apk:    $(basename $APK), $(stat -f %z $APK) bytes, sha256 $(shasum -a 256 $APK | cut -d' ' -f1)"
echo "device: $(adbx shell getprop ro.product.model | tr -d '\r'), Android $(adbx shell getprop ro.build.version.release | tr -d '\r'), $EMU (AVD fitlog-mb1o), load $(uptime | sed 's/.*load averages: //')"
adbx install -r $APK >/dev/null && echo "installed"
A="mb1o.a.$RUN@example.invalid"; R="mb1o.r.$RUN@example.invalid"; N="mb1o.n.$RUN@example.invalid"
member $A "$PW" onboarded; member $R "$PW" onboarded; member $N "$PW" new

if [[ $SECTIONS == *A* ]]; then
echo "== A sign in online =="
reset_app; sign_in $A
must "Settings" 60 "A: online sign-in reaches Today"; sleep 12
[[ $(adbx shell date +%s | tr -d '\r') -le $(( $(date +%s) + 60 )) ]] && pass "A: the phone clock is real time" || fail "A: the phone clock is real time"
fi

if [[ $SECTIONS == *B* ]]; then
echo "== B flight mode and a phone clock two hours on: cold starts =="
net_off; clock_set +2H
echo "airplane_mode_on=$(adbx shell settings get global airplane_mode_on | tr -d '\r'), phone clock $(adbx shell date -u +%FT%TZ | tr -d '\r') (host $(date -u +%FT%TZ))"
TIMES=()
for i in 1 2 3 4 5; do
  ms=$(timed_start Settings); TIMES+=($ms)
  [[ $ms != timeout && $ms -lt 3000 ]] && pass "B$i: Today shown $ms ms after launch (limit 3000)" || fail "B$i: Today shown $ms ms after launch (limit 3000)"
  D has "You are offline" --contains >/dev/null 2>&1 && pass "B$i: the offline notice is on Today" || fail "B$i: the offline notice is on Today"
  [[ $i == 1 ]] && shot B1-offline-today-after-two-hours "flight mode, phone clock +2 h, cold start: Today with the offline notice"
  never "Couldn’t load" "B$i: no load-failed panel"
done
echo "timings_ms: ${TIMES[*]}"
fi

if [[ $SECTIONS == *C* ]]; then
echo "== C disabled on the server while offline, network returns =="
kill_and_launch; must "Settings" 40 "C: Today open offline"
sql "update public.profiles set status='disabled' where id='$(uid $A)'" >/dev/null
net_on
must "This account is no longer available" 120 "C: after the network returns the app says the account is no longer available"
never "Settings" "C: Today is gone"
shot C1-disabled-refused "the account was disabled while offline; the network returned"
net_off; D tap "Go to sign in" >/dev/null; sleep 3; kill_and_launch
never "Settings" "C: a later offline start does not open the disabled account"
D has "I already have an account" >/dev/null 2>&1 && pass "C: the welcome screen" || fail "C: the welcome screen"
sql "update public.profiles set status='active' where id='$(uid $A)'" >/dev/null
fi

if [[ $SECTIONS == *D* ]]; then
echo "== D revoked on the server while offline =="
net_on; clock_back; reset_app; sign_in $R
must "Settings" 60 "D: online sign-in reaches Today"; sleep 12
net_off; clock_set +2H; kill_and_launch; must "Settings" 40 "D: Today open offline"
sql "delete from auth.sessions where user_id='$(uid $R)'" >/dev/null
net_on
must "This account is no longer available" 120 "D: after the network returns the revoked session is refused"
shot D1-revoked-refused "the session was revoked on the server while offline"
fi

if [[ $SECTIONS == *E* ]]; then
echo "== E an account this device never admitted =="
net_on; clock_back; reset_app; sign_in $N
must "date of birth" 60 "E: online, the new account meets the notices (not admitted)" 
net_off; clock_set +2H; kill_and_launch; sleep 4
never "Settings" "E: not opened from a cache"
D has "Try again" --contains >/dev/null 2>&1 && pass "E: load-failed state with Try again" || fail "E: load-failed state with Try again"
shot E1-never-admitted-offline "a signed-in account this device never admitted, offline"
fi

clock_back; net_on
echo "== done: $FAILS failure(s) =="
exit $FAILS
