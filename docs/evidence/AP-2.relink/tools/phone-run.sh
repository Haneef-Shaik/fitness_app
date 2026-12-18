#!/bin/zsh
# AP-2.relink box 5: runs the AC38 journey (journeys/flows/ac38-relink.yaml) on the shared phone (OnePlus CPH2381, adb f24d6dbc) under the
# phone lock, with the QA-11 runner's own application id (com.fitlog.app.journeys; never com.fitlog.app or com.fitlog.app.bench), against a
# disposable replay that is already running (scripts/journeys/stack.mjs, ports 586xx; never the shared stack on 55321). Google Play
# Protect's "Send app for a security check?" is answered "Don't send" by a watcher while the runner installs. The phone's stay-awake
# setting is restored afterwards, the app is uninstalled by the runner (and again here), and the lock is released.
#   zsh phone-run.sh <replay dir> <results dir> [--apk <apk> | --build]
STACK=$1 RESULTS=$2; shift 2
S=f24d6dbc
ME=ap-2-relink-implementer-a7259a78f53d8e7a9
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
WATCH=
STAY=$(adb -s $S shell settings get global stay_on_while_plugged_in | tr -d '\r')
restore() {
  [[ -n $WATCH ]] && kill $WATCH 2>/dev/null
  adb -s $S shell svc power stayon false 2>/dev/null
  [[ $STAY != 0 && $STAY != null ]] && adb -s $S shell settings put global stay_on_while_plugged_in $STAY
  adb -s $S uninstall com.fitlog.app.journeys >/dev/null 2>&1
  [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock
  echo "phone settings restored (stay_on $STAY); app removed; lock released"
}
trap restore EXIT INT TERM
# Journeys run only below host load 8 (the lock is kept while waiting, so nobody else starts on the phone).
while (( $(echo "$(uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ',') >= 8" | bc) )); do echo "host load too high; waiting"; sleep 20; done
adb -s $S shell svc power stayon usb; adb -s $S shell input keyevent KEYCODE_WAKEUP
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
# The watcher taps "Don't send" on the Play Protect prompt, and nothing else. It stops as soon as Maestro runs (two drivers of the phone's
# accessibility service at once would break the flow), so it only covers the installs, which come before every flow.
( while ! pgrep -f 'maestro' >/dev/null; do node $HERE/../../AP-2/tools/drive.mjs tap "Don’t send" >/dev/null 2>&1 || node $HERE/../../AP-2/tools/drive.mjs tap "Don't send" >/dev/null 2>&1; sleep 4; done ) &
WATCH=$!
cd $REPO && node scripts/journeys/run.mjs --serial $S --only AC38 --stack-dir $STACK --results $RESULTS "$@"
