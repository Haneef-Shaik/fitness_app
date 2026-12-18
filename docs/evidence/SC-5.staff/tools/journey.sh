#!/bin/zsh
# SC-5.staff evidence: Done-when box 3 on the Android release APK, on the attached phone (OnePlus CPH2381, serial f24d6dbc) only, against the
# SC-5.staff replay (http://10.0.2.2:62021). Needs the replay up, seed.mjs run, and build-apk.sh's APK installed.
# usage: APK=<apk> zsh journey.sh <credentials file> <capture dir>
# Prints one PASS or FAIL line per check. A staff-only account (front desk, no register link, profile at setup step `units`)
# signs in and must land in the gym workspace with no setup step; the same from a deep link; Hindi too; and a new member, the
# control, must still meet the setup.
set -u
CREDS=$1 CAPS=$2 APK=${APK:?set APK to the journey build}
HERE=$(cd "$(dirname "$0")" && pwd)
D() { node $HERE/drive.mjs "$@"; }
PKG=com.fitlog.app.sc5s
PHONE=${PHONE:-f24d6dbc}; export PHONE
adbx() { adb -s $PHONE "$@"; }
FAILS=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
# A system overlay (the password manager's "Save password?" offer after a login) takes the focus from the app and hides it from
# the screen reader: its "Not now" button dismisses it. If the app is simply not in front, bring it back (same task, no state lost).
# Never BACK: on the first screen that would leave the app. Nothing about the phone's settings is changed.
ensure_focus() {
  for n in 1 2 3; do
    adbx shell dumpsys window | grep -m1 mCurrentFocus | grep -q "$PKG" && return 0
    if D has "Not now" >/dev/null 2>&1; then D tap "Not now" >/dev/null 2>&1; else adbx shell am start -n $PKG/com.fitlog.app.MainActivity >/dev/null 2>&1; fi
    sleep 3
  done
}
must() { ensure_focus; D wait "$1" ${2:-30} --contains >/dev/null 2>&1 && pass "$3" || fail "$3 (waited for: $1)"; }
mustnot() { ensure_focus; D has "$1" --contains >/dev/null 2>&1 && fail "$2 (found: $1)" || pass "$2"; }
cred() { node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1]));const v=process.argv[3]==="gym"?c.gymId:c.users[process.argv[2]][process.argv[3]];process.stdout.write(v)' $CREDS $1 $2; }
launch() { adbx shell am start -W -n $PKG/com.fitlog.app.MainActivity >/dev/null; sleep 8; }
link() { adbx shell am start -W -a android.intent.action.VIEW -d "$1" $PKG >/dev/null; sleep 8; }
login() {
  # This phone refuses `pm clear` to the shell, so each account starts from a fresh install of this build (own application id only).
  adbx uninstall $PKG >/dev/null 2>&1; adbx install -r $APK >/dev/null; launch
  # A typed character can be lost (adb input text on a busy phone): the form is filled again, up to three times.
  for attempt in 1 2 3; do
    ensure_focus
    if ! D has "Welcome back" >/dev/null 2>&1; then
      D wait "I already have an account" 60 >/dev/null 2>&1
      D tap "I already have an account" >/dev/null 2>&1; D wait "Welcome back" 20 >/dev/null 2>&1
    fi
    D fill Email "$(cred $1 email)" >/dev/null; D hidekeys >/dev/null
    D fill Password "$(cred $1 password)" >/dev/null; D hidekeys >/dev/null; sleep 1
    D tap "Log in" --last >/dev/null; sleep 5; ensure_focus
    D has "do not match" --contains >/dev/null 2>&1 || break
    echo "retry: the form was typed wrongly (attempt $attempt)"
  done
}
GYM=$(cred owner gym 2>/dev/null || node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1])).gymId)' $CREDS)
mkdir -p $CAPS
echo "== run: $(date -u +%FT%TZ), apk $(adbx shell dumpsys package $PKG | grep -m1 versionName | tr -d ' ')"

echo "== J1 English staff-only account, normal start =="
login desk
must "Members" 60 "front desk lands on the gym workspace (staff tabs: Members)"
mustnot "Units and time" "no member setup step is shown (units)"
mustnot "Train" "no personal tabs on the start"
D shot $CAPS/en-1-normal-start-gym-today.png
echo "== J2 English, deep link into a gym screen from a cold start, then to the running app =="
adbx shell am force-stop $PKG; link "fitlog://gym/$GYM/reconcile"
must "Members" 40 "the link opens the gym workspace (a cold-start link to a stack screen lands on its Today, as for any staff account)"
mustnot "Units and time" "the link does not wait behind member setup"
D shot $CAPS/en-2-deep-link-reconcile.png
link "fitlog://gym/$GYM/reconcile"
must "Needs attention" 40 "the same link to the running app opens that screen of the gym"
D shot $CAPS/en-3-warm-link-reconcile.png
echo "== J3 English, kill and normal start again =="
adbx shell am force-stop $PKG; launch
must "Members" 40 "a second normal start is the gym workspace again"
mustnot "Units and time" "still no setup step"
echo "== J4 Hindi staff-only account =="
login deskhi
must "सदस्य" 60 "Hindi: front desk lands on the gym workspace (staff tabs: सदस्य)"
mustnot "इकाइयाँ और समय" "Hindi: no member setup step is shown"
D shot $CAPS/hi-1-normal-start-gym-today.png
adbx shell am force-stop $PKG; link "fitlog://gym/$GYM/reconcile"
must "सदस्य" 40 "Hindi: the link opens the gym workspace"
link "fitlog://gym/$GYM/reconcile"
must "ध्यान चाहिए" 40 "Hindi: the same link to the running app opens that screen"
D shot $CAPS/hi-2-deep-link-reconcile.png
echo "== J5 control: a new member still meets the setup =="
login newmember
must "Units and time" 60 "a new member is shown the first setup step"
D shot $CAPS/control-new-member-setup.png
echo "== result: $FAILS failed =="
exit $FAILS
