#!/bin/zsh
# QA-3.cold (copy of QA-3.rest tools/phone-run.sh, own lock owner id, own replay fitlog_qa3cold_replay 640xx): runs the journey suite on the shared phone (OnePlus CPH2381, adb f24d6dbc) under the phone lock, with the suite's own
# application id (com.fitlog.app.journeys; never com.fitlog.app or com.fitlog.app.bench), against this goal's disposable replay
# (fitlog_qa3cold_replay, 640xx; never the shared stack on 55321). Google Play Protect's "Send app for a security check?" is answered
# "Don't send" while the runner installs. The stay-awake setting is restored afterwards, the app is uninstalled, the lock is released.
#   zsh phone-run.sh <results dir> <run.mjs arguments...>      (give --apk <apk> --stack-dir <replay dir> and --only ...)
RESULTS=$1; shift
mkdir -p $RESULTS; DS_LOG=$RESULTS/device-settings.log
S=f24d6dbc
ME=qa-3-cold-implementer-aff71cd912f8adfa9
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=$HOME/Library/Android/sdk
export JOURNEY_PORT_BLOCK=640 JOURNEY_PROJECT_ID=fitlog_qa3cold_replay
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
WATCH=
STAY=$(adb -s $S shell settings get global stay_on_while_plugged_in | tr -d '\r')
restore() {
  [[ -n $LOGCAT ]] && kill $LOGCAT 2>/dev/null
  ds_restore
  [[ -n $WATCH ]] && kill $WATCH 2>/dev/null
  adb -s $S shell svc power stayon false 2>/dev/null
  [[ $STAY != 0 && $STAY != null ]] && adb -s $S shell settings put global stay_on_while_plugged_in $STAY
  adb -s $S uninstall com.fitlog.app.journeys >/dev/null 2>&1
  [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock
  echo "phone settings restored (stay_on $STAY); app removed; lock released"
}
source $HERE/device-settings.sh
trap restore EXIT INT TERM
while (( $(echo "$(uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ',') >= 8" | bc) )); do echo "host load too high; waiting"; sleep 20; done
adb -s $S shell svc power stayon usb; adb -s $S shell input keyevent KEYCODE_WAKEUP
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
( until adb -s $S shell pm list packages com.fitlog.app.journeys 2>/dev/null | grep -q 'package:com.fitlog.app.journeys'; do node $HERE/../../AP-2/tools/drive.mjs tap "Don’t send" >/dev/null 2>&1 || node $HERE/../../AP-2/tools/drive.mjs tap "Don't send" >/dev/null 2>&1; sleep 4; done ) &
WATCH=$!
[[ -n $PHONE_LOGCAT ]] && { adb -s $S logcat -c; adb -s $S logcat -v epoch ReactNativeJS:V ActivityTaskManager:I '*:S' | grep --line-buffered -E 'FLTRACE |ActivityTaskManager.*START u' | sed -E 's/(code|token|token_hash|access_token|refresh_token)([=]|"?:"?)[A-Za-z0-9_.-]+/\1\2REDACTED/g' > $PHONE_LOGCAT & LOGCAT=$!; }
ds_recover; ds_apply "$DS_MODES" || exit 2
cd $REPO && node scripts/journeys/run.mjs --serial $S --results $RESULTS "$@"
