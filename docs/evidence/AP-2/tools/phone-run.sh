#!/bin/zsh
# AP-2: runs the journey steps on the shared phone (OnePlus CPH2381, adb f24d6dbc) under the phone lock, with its own application id
# (com.fitlog.app.ap2journey), the replay reached through adb reverse, and the phone's settings restored afterwards.
#   zsh phone-run.sh <replay dir> <creds file> <apk> <step>...
REPLAY=$1 CREDS=$2 APK=$3; shift 3
S=f24d6dbc
HERE=$(cd "$(dirname "$0")" && pwd)
ME=ap-2-implementer-a5695e7783c3c2a88
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
# Journeys run only below host load 8 (the lock is kept while waiting, so nobody else starts on the phone).
while (( $(echo "$(uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ',') >= 8" | bc) )); do echo "host load too high; waiting"; sleep 20; done
STAY=$(adb -s $S shell settings get global stay_on_while_plugged_in | tr -d '\r'); NIGHT=$(adb -s $S shell cmd uimode night | sed 's/.*: //' | tr -d '\r')
FS=$(adb -s $S shell settings get system font_scale | tr -d '\r')
restore() { adb -s $S shell settings put system font_scale ${FS/null/1.0}; adb -s $S shell svc power stayon false 2>/dev/null; [[ $STAY != 0 && $STAY != null ]] && adb -s $S shell settings put global stay_on_while_plugged_in $STAY; adb -s $S shell cmd uimode night $NIGHT >/dev/null; adb -s $S reverse --remove tcp:62421 2>/dev/null; adb -s $S uninstall com.fitlog.app.ap2journey >/dev/null 2>&1; [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock; echo "phone settings restored (stay_on $STAY, night $NIGHT); lock released"; }
trap restore EXIT INT TERM
adb -s $S shell svc power stayon usb; adb -s $S shell input keyevent KEYCODE_WAKEUP; adb -s $S reverse tcp:62421 tcp:62421
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
for step in "$@"; do zsh $HERE/journeys.sh $REPLAY $CREDS $APK $step; done
echo ALLDONE
