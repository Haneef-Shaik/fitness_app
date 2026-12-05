#!/bin/zsh
# SC-5 evidence: capture A-08 with the DEC-14 estimates flag ON, labelled "flag on, not shipped".
# This needs the `estimates` APK variant (zsh build-apk.sh <out> <replay dir> estimates), which sets EXPO_PUBLIC_TARGET_ESTIMATES=1.
# That build is NOT the shipped default and is not the APK the journeys ran on. It runs here only to show what the screen
# looks like once DEC-14 has been reviewed and the flag is turned on.
# usage: zsh estimates-capture.sh <replay container suffix, e.g. fitlog_sc5_replay> <estimates apk path>
# Needs the replay and fake-oidc-mint.mjs running, as for journeys.sh. Uses emulator-5556 only.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
D() { node $HERE/drive.mjs "$@"; }
PKG=com.fitlog.app
DB=supabase_db_${1:-fitlog_sc5_replay}
APK=${2:?estimates apk path}
MINT=http://127.0.0.1:56931
RUN=$(date +%H%M%S)
FAILS=0
adbx() { adb -s emulator-5556 "$@"; }
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
must() { D wait "$1" ${2:-25} --contains >/dev/null 2>&1 && pass "$3" || fail "$3 (waited for: $1)"; }
sql() { docker exec $DB psql -U postgres -d postgres -X -t -A -c "$1"; }
next_provider() { curl -s -X POST $MINT/next -d "{\"sub\":\"$1\",\"email\":\"$2\",\"name\":\"$3\"}" -o /dev/null; }

[[ $(adbx emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
echo "date:   $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "apk:    $(basename $APK) (estimates variant), $(stat -f %z $APK) bytes, sha256 $(shasum -a 256 $APK | cut -d' ' -f1)"
adbx install -r $APK >/dev/null && pass "estimates variant installed"
adbx shell settings put system font_scale 1.0
adbx shell cmd uimode night yes >/dev/null
adbx shell pm clear $PKG >/dev/null
adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8

GEMAIL="sc5.est.$RUN@example.invalid"
next_provider "sc5-est-$RUN" "$GEMAIL" "Esha"
must "Get started" 20 "welcome screen shows"
D tap "Continue with Google" --last; must "A couple of things first" 25 "a fake Google account opens A-14/A-07a"
D fill "Your name" Esha; D hidekeys; D fill "Date of birth" 1993-04-04; D hidekeys; sleep 1
D tap "I accept the Terms" --contains; sleep 1; D tap Continue --last
must "Units and time" 20 "activated"
D tap "Metric · kg, cm"; D tap Next --last; sleep 3
D tap "Some experience" --contains; D tap Next --last; sleep 3
D tap 3; D tap Dumbbells; D tap Next --last; sleep 3
D tap "Build muscle"; D tap Next --last; sleep 3
D fill "Height (cm)" 170; D hidekeys; sleep 1; D tap "On my feet" --contains
D tap Finish; must "Your starting targets" 25 "A-08 opens"
sleep 3
D has "Which constant fits you?" && pass "with the flag on, A-08 shows the estimate controls" || fail "with the flag on, A-08 shows the estimate controls"
zsh $HERE/cap.sh A-08-targets-estimates-flag-on-not-shipped >/dev/null
echo "== done: $FAILS failed =="
exit $((FAILS > 0))
