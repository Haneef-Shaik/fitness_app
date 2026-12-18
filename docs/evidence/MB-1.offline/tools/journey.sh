#!/bin/zsh
# MB-1.offline box 3: the offline-start journeys on the Android release APK, on the shared reference phone (OnePlus CPH2381,
# adb serial f24d6dbc) only, against the disposable replay project fitlog_mb1o_replay.
# usage: zsh journey.sh <replay dir> <apk path> [sections, default ABCDE]
#   A  sign in online, so the device admits the account; then the network is cut
#   B  the access token has run out (the replay's token life is 120 s; see below): five cold starts offline, Today opens with
#      the offline notice, timed from the launch command to the first screen read that shows Today (an upper bound)
#   C  the account is disabled on the server while the phone is offline; the network returns: the app says the account is no
#      longer available, and a later offline start does not open it
#   D  a session revoked on the server while offline: the same
#   E  an account this device never admitted (signed in, setup not finished) is not opened from a cache offline
# The phone is shared: it takes /private/tmp/fitlog-phone.lock only while it works (and gives it back while it waits for the
# token to run out), installs only its own build (com.fitlog.app.mb1o), never touches com.fitlog.app or com.fitlog.app.bench,
# and changes no setting but stay-awake-on-USB, which it restores. The "network" is the adb reverse tunnel to the replay:
# removing it makes every request fail at once, as airplane mode does, and cannot disturb another agent's use of the phone.
# The token life: the phone's clock cannot be moved (no root on a shared phone), so the replay's own config copy sets
# jwt_expiry = 120 s instead of 3600 s (a life of 60 s would be inside auth-js's own 90 s expiry margin, so the client would refresh on every call and rotate tokens in bursts, which no real token life does), and the journey waits 135 s offline: the stored access token has then been expired for
# 15 s, the state "more than one hour after the last refresh" has on the phone. Only the replay's copy of config.toml changes.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
REPLAY=${1:?replay dir}; APK=${2:?apk}; SECTIONS=${3:-ABCDE}
PHONE=f24d6dbc; PKG=com.fitlog.app.mb1o; ACT=com.fitlog.app.MainActivity; PORT=62121
LOCK=/private/tmp/fitlog-phone.lock
DB=supabase_db_fitlog_mb1o_replay
D() { node $HERE/drive.mjs "$@"; }
adbx() { adb -s $PHONE "$@"; }
sql() { docker exec $DB psql -U postgres -d postgres -X -t -A -c "$1"; }
OUT=$REPO/docs/evidence/MB-1.offline/captures; mkdir -p $OUT
RUN=$(date +%H%M%S); PW="an offline journey phrase 4"; FAILS=0; HELD=no
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); D shot $OUT/fail-$RUN-$FAILS.png >/dev/null 2>&1; D texts > $OUT/fail-$RUN-$FAILS.txt 2>/dev/null; }
must() { D wait "$1" ${2:-25} --contains >/dev/null 2>&1 && pass "$3" || fail "$3 (waited for: $1)"; }
never() { D has "$1" --contains >/dev/null 2>&1 && fail "$2 (found: $1)" || pass "$2"; }
shot() { D shot $OUT/$1.png >/dev/null; echo "captured $1 ($2)"; }
ME="MB-1.offline-implementer-$$"
lock() { until mkdir $LOCK 2>/dev/null; do echo "phone busy, retry in 60 s"; sleep 60; done; echo "$ME" > $LOCK/owner; HELD=yes; adbx shell svc power stayon usb; adbx shell input keyevent KEYCODE_WAKEUP; [[ ${NET:-on} == on ]] && adbx reverse tcp:$PORT tcp:$PORT >/dev/null 2>&1; NET=${NET:-on}; }
# Only a lock whose owner file names this run is ever removed (another agent's lock is never touched).
unlock() { [[ $HELD == yes && "$(cat $LOCK/owner 2>/dev/null)" == "$ME" ]] && { rm -f $LOCK/owner; rmdir $LOCK 2>/dev/null; }; HELD=no; }
net_off() { adbx reverse --remove tcp:$PORT >/dev/null; NET=off; sleep 2; }
net_on() { adbx reverse tcp:$PORT tcp:$PORT >/dev/null; NET=on; sleep 2; }
member() { node $HERE/make-member.mjs $REPLAY "$@" >/dev/null || { echo "could not create the test member $1"; exit 3; }; }
uid() { sql "select id from auth.users where email='$1'"; }
# The soft keyboard covers the lower inputs, and neither `dumpsys input_method` nor a screen read can tell whether it is up (the
# dump lists the covered nodes too). A fill always leaves it up, so exactly one BACK follows each fill: it closes the keyboard
# (a BACK with no keyboard would leave the app, which is why it is never pressed any other time).
hidekb() { D hidekeys >/dev/null; sleep 3; }
play_protect() { D has "Don't send" --contains >/dev/null 2>&1 && D tap "Don't send" --contains >/dev/null 2>&1; true; }
launch() { adbx shell am start -W -n $PKG/$ACT >/dev/null; sleep 6; play_protect; }
kill_and_launch() { adbx shell am force-stop $PKG; launch; }
# Tapping the Email input makes Google Password Manager offer a saved sign-in (earlier runs saved one): a sheet that takes the
# typing away. It is answered with "Later" (the conservative choice; no phone setting changes) and the field is filled again.
# `$3` is a text that must be on screen once the field holds its value.
fill_field() {
  for _ in 1 2 3 4; do
    D fill "$1" "$2" >/dev/null 2>&1; sleep 2
    if D has "Use your saved password" --contains >/dev/null 2>&1; then D tap "Later" >/dev/null 2>&1; sleep 2; continue; fi
    # A tap that lands on the keyboard's own toolbar (the keyboard was already up) opens "Using Google Translate": cancel it, close
    # the keyboard, and fill again.
    if D has "Using Google Translate" --contains >/dev/null 2>&1; then D tap "Cancel" >/dev/null 2>&1; sleep 1; D hidekeys >/dev/null; sleep 3; continue; fi
    D has "$3" --contains >/dev/null 2>&1 && return 0
  done
  return 1
}
sign_in() {
  D wait "I already have an account" 40 >/dev/null 2>&1 || true
  D tap "I already have an account" >/dev/null; must "Welcome back" 20 "log in opens"
  sleep 2
  fill_field Email "$1" "$1" && pass "the email is typed" || fail "the email is typed"
  hidekb
  fill_field Password "$PW" "•••" && pass "the password is typed" || fail "the password is typed"
  hidekb; sleep 1; D tap "Log in" --last
  # After a log-in Google Password Manager asks to save or update the password (this phone has the owner's Google account): it is
  # answered with "Not now" so nothing is stored and no setting changes.
  for _ in 1 2 3 4 5 6 7 8; do
    sleep 3
    if D has "Google Password Manager" --contains >/dev/null 2>&1; then D tap "Not now" >/dev/null 2>&1; break; fi
    D has "Settings" >/dev/null 2>&1 && break
  done
}
# Milliseconds from `am start` to the first read of the screen that shows $1 (an upper bound: a read takes about a second).
timed_start() {
  adbx shell "am force-stop $PKG; t0=\$(date +%s%N); am start -W -n $PKG/$ACT >/dev/null; while true; do uiautomator dump /sdcard/mb1o.xml >/dev/null 2>&1; if grep -q '$1' /sdcard/mb1o.xml; then echo \$(( (\$(date +%s%N) - t0) / 1000000 )); break; fi; if [ \$(( (\$(date +%s%N) - t0) / 1000000000 )) -gt 40 ]; then echo timeout; break; fi; done" | tr -d '\r'
}
# `pm clear` is denied on this phone: the app is removed and put back instead (only this journey's own application id).
reset_app() { adbx uninstall $PKG >/dev/null 2>&1; adbx install -r -t $APK >/dev/null 2>&1; sleep 3; play_protect; launch; }
# Waits (lock given back) until the stored access token, 120 s long, has been out of date for 15 s.
token_runs_out() { unlock; echo "-- lock given back; waiting 135 s for the token to run out"; sleep 135; lock; }
wait_for_load() { until [[ $(sysctl -n vm.loadavg | awk '{print int($2)}') -lt 8 ]]; do echo "host load $(sysctl -n vm.loadavg | awk '{print $2}') (needs below 8), waiting 60 s"; sleep 60; done; }
PRIOR_STAY=$(adbx shell settings get global stay_on_while_plugged_in | tr -d '\r')
cleanup() {
  echo "== script ended, status $? =="
  if [[ $HELD == no ]]; then until mkdir $LOCK 2>/dev/null; do sleep 60; done; echo "$ME" > $LOCK/owner; HELD=yes; fi
  adbx reverse tcp:$PORT tcp:$PORT >/dev/null 2>&1; adbx shell am force-stop $PKG >/dev/null 2>&1
  adbx reverse --remove tcp:$PORT >/dev/null 2>&1
  case $PRIOR_STAY in 0) adbx shell svc power stayon false ;; 1) adbx shell svc power stayon ac ;; 3) adbx shell svc power stayon true ;; *) adbx shell svc power stayon usb ;; esac >/dev/null 2>&1
  adbx uninstall $PKG >/dev/null 2>&1
  unlock
}
trap cleanup EXIT
trap 'exit 143' TERM INT HUP
wait_for_load
# the test members are made before the phone is taken: it is shared and the lock is held only while it is used
A="mb1o.a.$RUN@example.invalid"; R="mb1o.r.$RUN@example.invalid"; N="mb1o.n.$RUN@example.invalid"
member $A "$PW" onboarded; member $R "$PW" onboarded; member $N "$PW" new
lock
[[ $(adbx shell getprop ro.product.model | tr -d '\r') == CPH2381 ]] || { echo "$PHONE is not the reference phone"; exit 2; }
adbx get-state | grep -q device || { echo "phone not ready"; exit 2; }
adbx shell wm dismiss-keyguard >/dev/null 2>&1; sleep 1
adbx shell dumpsys window | grep -qE 'isKeyguardShowing=true|mShowingLockscreen=true' && { echo "phone not ready: the screen is locked"; exit 2; }
[[ $(docker ps --filter name=$DB --format '{{.Names}}') == $DB ]] || { echo "the replay is not running"; exit 2; }
echo "== run record =="
echo "date:   $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "commit: $(git -C $REPO rev-parse HEAD)"
echo "apk:    $(basename $APK), $(stat -f %z $APK) bytes, sha256 $(shasum -a 256 $APK | cut -d' ' -f1)"
echo "device: OnePlus $(adbx shell getprop ro.product.model | tr -d '\r'), Android $(adbx shell getprop ro.build.version.release | tr -d '\r'), serial $PHONE, application id $PKG, host load $(sysctl -n vm.loadavg)"
adbx install -r -t $APK 2>&1 | tail -1; sleep 3; play_protect

if [[ $SECTIONS == *A* ]]; then
echo "== A sign in online =="
reset_app; sign_in $A
must "Settings" 60 "A: online sign-in reaches Today"; sleep 12
net_off; echo "network (adb reverse to the replay) cut"
fi

if [[ $SECTIONS == *B* ]]; then
echo "== B the token has run out, no network: cold starts =="
token_runs_out
TIMES=()
for i in 1 2 3 4 5; do
  ms=$(timed_start Settings); TIMES+=($ms)
  [[ $ms != timeout && $ms -lt 3000 ]] && pass "B$i: Today shown $ms ms after launch (limit 3000)" || fail "B$i: Today shown $ms ms after launch (limit 3000)"
  D has "You are offline" --contains >/dev/null 2>&1 && pass "B$i: the offline notice is on Today" || fail "B$i: the offline notice is on Today"
  [[ $i == 1 ]] && shot B1-offline-today-after-token-ran-out "no network, access token out of date, cold start: Today with the offline notice"
  never "Couldn’t load" "B$i: no load-failed panel"
done
echo "timings_ms: ${TIMES[*]}"
fi

if [[ $SECTIONS == *C* ]]; then
echo "== C disabled on the server while offline, network returns =="
[[ $HELD == yes ]] || lock
kill_and_launch; must "Settings" 40 "C: Today open offline"
sql "update public.profiles set status='disabled' where id='$(uid $A)'" >/dev/null
net_on
# What the screen shows, every 5 s for a minute after the network returns (evidence of how the refusal arrives).
for k in 1 2 3 4 5 6 7 8 9 10 11 12; do sleep 5; echo "C t+$((k * 5))s: $(D texts 2>/dev/null | grep -v '^$' | head -3 | tr '\n' '|')"; done
adbx logcat -d 2>/dev/null | grep -E "ReactNativeJS" | tail -40 > $OUT/C-reactnative-log.txt
must "This account is no longer available" 150 "C: after the network returns the app says the account is no longer available"
never "Settings" "C: Today is gone"
shot C1-disabled-refused "the account was disabled while offline; the network returned"
net_off; D tap "Go to sign in" >/dev/null; sleep 3; kill_and_launch
never "Settings" "C: a later offline start does not open the disabled account"
D has "I already have an account" >/dev/null 2>&1 && pass "C: the welcome screen" || fail "C: the welcome screen"
sql "update public.profiles set status='active' where id='$(uid $A)'" >/dev/null
fi

if [[ $SECTIONS == *D* ]]; then
echo "== D revoked on the server while offline =="
[[ $HELD == yes ]] || lock
net_on; reset_app; sign_in $R
must "Settings" 60 "D: online sign-in reaches Today"; sleep 12
net_off; token_runs_out
kill_and_launch; must "Settings" 40 "D: Today open offline"
sql "delete from auth.sessions where user_id='$(uid $R)'" >/dev/null
net_on
must "This account is no longer available" 150 "D: after the network returns the revoked session is refused"
shot D1-revoked-refused "the session was revoked on the server while offline"
fi

if [[ $SECTIONS == *E* ]]; then
echo "== E an account this device never admitted =="
[[ $HELD == yes ]] || lock
net_on; reset_app; sign_in $N
must "date of birth" 60 "E: online, the new account meets the notices (not admitted)"
net_off; token_runs_out
kill_and_launch; sleep 4
never "Settings" "E: not opened from a cache"
D has "Try again" --contains >/dev/null 2>&1 && pass "E: load-failed state with Try again" || fail "E: load-failed state with Try again"
shot E1-never-admitted-offline "a signed-in account this device never admitted, offline"
fi

echo "== done: $FAILS failure(s) =="
exit $FAILS
