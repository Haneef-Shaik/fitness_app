#!/bin/zsh
# G19.cold (copy of the G19.app tools/phone-run.sh, own lock owner id, own replay fitlog_g19cold_replay 642xx): runs the gym journeys
# on the shared phone (OnePlus CPH2381, adb f24d6dbc) under the phone lock, with the suite's own application id
# (com.fitlog.app.journeys; never com.fitlog.app or com.fitlog.app.bench), against this goal's disposable replay. Google Play
# Protect's "Send app for a security check?" is answered "Don't send" while the runner installs. No phone setting is changed: the
# phone is only woken. The app is uninstalled afterwards and the lock released.
#   zsh phone-run.sh <results dir> <replay dir> <run.mjs arguments...>      (give --apk <apk> and --only ...)
RESULTS=$1; shift
REPLAY=$1; shift
mkdir -p $RESULTS
S=f24d6dbc
ME=g19-cold-implementer-a7906f4dad25dbb83
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../../../.." && pwd)
export JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=$HOME/Library/Android/sdk
export JOURNEY_PORT_BLOCK=642 JOURNEY_PROJECT_ID=fitlog_g19cold_replay JOURNEY_STACK_DIR=$REPLAY
busy() { (( $(echo "$(uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ',') >= 8" | bc) )); }
# The load is waited for before the lock is taken, so a busy host never holds the phone from another agent.
while busy; do echo "host load too high; waiting"; sleep 20; done
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
# The window in which this run held the lock, and every 5 s the lock's owner and the host's 1-minute load, kept beside the results
# (lock.txt): a start outside the window, at a LOST line, or at a load of 8 or more, is not evidence.
stamp() { date '+%s %F %T'; }
load() { uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ','; }
echo "$(stamp) taken by $ME" >> $RESULTS/lock.txt
( while true; do [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && echo "$(stamp) held load $(load)" >> $RESULTS/lock.txt || echo "$(stamp) LOST load $(load)" >> $RESULTS/lock.txt; sleep 5; done ) &
GUARD=$!
WATCH=
restore() {
  [[ -n $WATCH ]] && kill $WATCH 2>/dev/null
  adb -s $S uninstall com.fitlog.app.journeys >/dev/null 2>&1
  kill $GUARD 2>/dev/null
  echo "$(stamp) released; host load $(uptime | sed 's/.*averages: //')" >> $RESULTS/lock.txt
  [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock
  echo "app removed; lock released"
}
trap restore EXIT
trap "exit 130" INT TERM
echo "host load at start: $(uptime | sed 's/.*averages: //')"
adb -s $S shell input keyevent KEYCODE_WAKEUP
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
( until adb -s $S shell pm list packages com.fitlog.app.journeys 2>/dev/null | grep -q 'package:com.fitlog.app.journeys'; do node $HERE/../../AP-2/tools/drive.mjs tap "Don’t send" >/dev/null 2>&1 || node $HERE/../../AP-2/tools/drive.mjs tap "Don't send" >/dev/null 2>&1; sleep 4; done ) &
WATCH=$!
cd $REPO && node scripts/journeys/run.mjs --serial $S --results $RESULTS --stack-dir $REPLAY "$@"
