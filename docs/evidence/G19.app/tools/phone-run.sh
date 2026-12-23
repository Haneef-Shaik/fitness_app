#!/bin/zsh
# G19.app (copy of the G18.app tools/phone-run.sh, own lock owner id, own replay fitlog_g19app_replay 651xx): runs the check-in journeys on the shared
# phone (OnePlus CPH2381, adb f24d6dbc) under the phone lock, with the suite's own application id (com.fitlog.app.journeys; never com.fitlog.app or
# com.fitlog.app.bench), against this goal's disposable replay (651xx; never the shared stack on 55321). Google Play Protect's "Send app for a
# security check?" is answered "Don't send" while the runner installs. No phone setting is changed (no stay-awake, no animation scale, no
# appearance): the phone is only woken. The app is uninstalled afterwards and the lock released.
#   zsh phone-run.sh <results dir> <replay dir> <run.mjs arguments...>      (give --apk <apk> --stack-dir <replay dir> and --only ...)
RESULTS=$1; shift
REPLAY=$1; shift
mkdir -p $RESULTS
S=f24d6dbc
ME=g19-app-implementer-a5cbbaafac9262545
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=$HOME/Library/Android/sdk
export JOURNEY_PORT_BLOCK=651 JOURNEY_PROJECT_ID=fitlog_g19app_replay JOURNEY_STACK_DIR=$REPLAY
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
WATCH=
restore() {
  [[ -n $WATCH ]] && kill $WATCH 2>/dev/null
  adb -s $S uninstall com.fitlog.app.journeys >/dev/null 2>&1
  [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock
  echo "app removed; lock released"
}
trap restore EXIT INT TERM
while (( $(echo "$(uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ',') >= 8" | bc) )); do echo "host load too high; waiting"; sleep 20; done
adb -s $S shell input keyevent KEYCODE_WAKEUP
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
( until adb -s $S shell pm list packages com.fitlog.app.journeys 2>/dev/null | grep -q 'package:com.fitlog.app.journeys'; do node $HERE/../../AP-2/tools/drive.mjs tap "Don’t send" >/dev/null 2>&1 || node $HERE/../../AP-2/tools/drive.mjs tap "Don't send" >/dev/null 2>&1; sleep 4; done ) &
WATCH=$!
cd $REPO && node scripts/journeys/run.mjs --serial $S --results $RESULTS --stack-dir $REPLAY "$@"
