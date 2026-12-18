#!/bin/zsh
# AP-1: runs the journey steps on the shared phone (OnePlus CPH2381, adb f24d6dbc) under the phone lock, with its own application id
# (com.fitlog.app.ap1journey), the replay reached through adb reverse, and the phone's settings restored afterwards.
#   zsh phone-run.sh <replay dir> <creds file> <apk> <step>...
REPLAY=$1 CREDS=$2 APK=$3; shift 3
S=f24d6dbc
HERE=$(cd "$(dirname "$0")" && pwd)
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held; retrying in 60 s"; sleep 60; done
STAY=$(adb -s $S shell settings get global stay_on_while_plugged_in | tr -d '\r'); NIGHT=$(adb -s $S shell cmd uimode night | sed 's/.*: //' | tr -d '\r')
restore() { adb -s $S shell svc power stayon false 2>/dev/null; [[ $STAY != 0 && $STAY != null ]] && adb -s $S shell settings put global stay_on_while_plugged_in $STAY; adb -s $S shell cmd uimode night $NIGHT >/dev/null; adb -s $S reverse --remove tcp:61821 2>/dev/null; rmdir /private/tmp/fitlog-phone.lock; echo "phone settings restored (stay_on $STAY, night $NIGHT); lock released"; }
trap restore EXIT INT TERM
adb -s $S shell svc power stayon usb; adb -s $S shell input keyevent KEYCODE_WAKEUP; adb -s $S reverse tcp:61821 tcp:61821
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
for step in "$@"; do zsh $HERE/journeys.sh $REPLAY $CREDS $APK $step; done
echo ALLDONE
