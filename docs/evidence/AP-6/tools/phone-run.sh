#!/bin/zsh
# AP-6 (after the G19.cold tools/phone-run.sh): builds nothing; runs the offline reads journey (OFF) on the shared phone under the
# phone lock, against this goal's replay (fitlog_ap6_replay, 637xx), with the suite's own application id (com.fitlog.app.journeys;
# never com.fitlog.app). The journey turns airplane mode on and puts it back; this wrapper also turns it off on the way out when it
# was off at the start. Google Play Protect's "Send app for a security check?" is answered "Don't send". The app is uninstalled
# afterwards and the lock released.
#   zsh phone-run.sh <serial> <apk> <results dir> <replay dir>
S=$1 APK=$2 RESULTS=$3 REPLAY=$4
ME=ap-6-implementer
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=$HOME/Library/Android/sdk
export JOURNEY_PORT_BLOCK=637 JOURNEY_PROJECT_ID=fitlog_ap6_replay
mkdir -p $RESULTS
# The lock is waited for, never removed when it is someone else's.
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
WATCH= AIRPLANE=
restore() {
  [[ -n $WATCH ]] && kill $WATCH 2>/dev/null
  [[ $AIRPLANE == disabled ]] && adb -s $S shell cmd connectivity airplane-mode disable
  echo "airplane mode after the run: $(adb -s $S shell cmd connectivity airplane-mode)"
  adb -s $S uninstall com.fitlog.app.journeys >/dev/null 2>&1
  [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock
  echo "app removed; lock released"
}
trap restore EXIT
trap "exit 130" INT TERM
AIRPLANE=$(adb -s $S shell cmd connectivity airplane-mode | tr -d '\r')
echo "airplane mode before the run: $AIRPLANE; host load$(uptime | sed 's/.*averages//')"
adb -s $S shell input keyevent KEYCODE_WAKEUP
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
( until adb -s $S shell pm list packages com.fitlog.app.journeys 2>/dev/null | grep -q 'package:com.fitlog.app.journeys'; do node $REPO/docs/evidence/AP-2/tools/drive.mjs tap "Don’t send" >/dev/null 2>&1 || node $REPO/docs/evidence/AP-2/tools/drive.mjs tap "Don't send" >/dev/null 2>&1; sleep 4; done ) &
WATCH=$!
cd $REPO && node scripts/journeys/run.mjs --serial $S --apk $APK --stack-dir $REPLAY --results $RESULTS --only OFF
