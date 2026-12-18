#!/bin/zsh
# SC-5.staff evidence: Done-when box 3 on the Android release APK, on emulator-5820 (a copy of AVD fitlog-sc6) only, against the
# SC-5.staff replay (http://10.0.2.2:62021). Needs the replay up, seed.mjs run, and build-apk.sh's APK installed.
# usage: zsh journey.sh <credentials file> <capture dir>
# Prints one PASS or FAIL line per check. A staff-only account (front desk, no register link, profile at setup step `units`)
# signs in and must land in the gym workspace with no setup step; the same from a deep link; Hindi too; and a new member, the
# control, must still meet the setup.
set -u
CREDS=$1 CAPS=$2
HERE=$(cd "$(dirname "$0")" && pwd)
D() { node $HERE/drive.mjs "$@"; }
PKG=com.fitlog.app
adbx() { adb -s emulator-5820 "$@"; }
FAILS=0
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
must() { D wait "$1" ${2:-30} --contains >/dev/null 2>&1 && pass "$3" || fail "$3 (waited for: $1)"; }
mustnot() { D has "$1" --contains >/dev/null 2>&1 && fail "$2 (found: $1)" || pass "$2"; }
cred() { node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1]));const v=process.argv[3]==="gym"?c.gymId:c.users[process.argv[2]][process.argv[3]];process.stdout.write(v)' $CREDS $1 $2; }
launch() { adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8; }
link() { adbx shell am start -W -a android.intent.action.VIEW -d "$1" $PKG >/dev/null; sleep 8; }
login() {
  adbx shell pm clear $PKG >/dev/null; launch
  D tap "I already have an account" >/dev/null; D wait "Welcome back" 15 >/dev/null
  D fill Email "$(cred $1 email)" >/dev/null; D hidekeys >/dev/null
  D fill Password "$(cred $1 password)" >/dev/null; D hidekeys >/dev/null; sleep 1
  D tap "Log in" --last >/dev/null
}
adbx shell settings put system font_scale 1.0
adbx shell settings put global hide_error_dialogs 1
adbx shell cmd uimode night yes >/dev/null
GYM=$(cred owner gym 2>/dev/null || node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(process.argv[1])).gymId)' $CREDS)
mkdir -p $CAPS
echo "== run: $(date -u +%FT%TZ), apk $(adbx shell dumpsys package $PKG | grep -m1 versionName | tr -d ' ')"

echo "== J1 English staff-only account, normal start =="
login desk
must "Members" 60 "front desk lands on the gym workspace (staff tabs: Members)"
mustnot "Units and time" "no member setup step is shown (units)"
mustnot "Train" "no personal tabs on the start"
D shot $CAPS/en-1-normal-start-gym-today.png
echo "== J2 English, deep link into a gym screen from a cold start =="
adbx shell am force-stop $PKG; link "fitlog://gym/$GYM/more"
must "Sync now" 40 "the More screen of the gym opens from the link, not Today"
mustnot "Units and time" "the link does not wait behind member setup"
D shot $CAPS/en-2-deep-link-more.png
echo "== J3 English, kill and normal start again =="
adbx shell am force-stop $PKG; launch
must "Members" 40 "a second normal start is the gym workspace again"
mustnot "Units and time" "still no setup step"
echo "== J4 Hindi staff-only account =="
login deskhi
must "सदस्य" 60 "Hindi: front desk lands on the gym workspace (staff tabs: सदस्य)"
mustnot "इकाइयाँ और समय" "Hindi: no member setup step is shown"
D shot $CAPS/hi-1-normal-start-gym-today.png
adbx shell am force-stop $PKG; link "fitlog://gym/$GYM/more"
must "अभी सिंक करें" 40 "Hindi: the More screen opens from the link"
D shot $CAPS/hi-2-deep-link-more.png
echo "== J5 control: a new member still meets the setup =="
login newmember
must "Units and time" 60 "a new member is shown the first setup step"
D shot $CAPS/control-new-member-setup.png
echo "== result: $FAILS failed =="
exit $FAILS
