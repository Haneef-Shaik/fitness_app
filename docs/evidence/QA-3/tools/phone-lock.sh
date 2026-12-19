#!/bin/zsh
# QA-3: runs any command that uses the shared phone (OnePlus CPH2381) under the phone lock, the way phone-run.sh does for the journey suite:
# takes /private/tmp/fitlog-phone.lock (queues with sleep 240 while another agent holds it), keeps the screen awake while plugged in
# (restored afterwards), refuses a locked phone, and always uninstalls this goal's own benchmark apps and releases the lock when the
# command ends. Only the application ids named below are ever uninstalled; com.fitlog.app and com.fitlog.app.bench are never touched.
#   zsh phone-lock.sh <command and arguments...>
S=f24d6dbc
ME=qa-3-implementer-a02906719b6280fd9
until mkdir /private/tmp/fitlog-phone.lock 2>/dev/null; do echo "phone lock held by $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null); retrying in 240 s"; sleep 240; done
echo $ME > /private/tmp/fitlog-phone.lock/owner
STAY=$(adb -s $S shell settings get global stay_on_while_plugged_in | tr -d '\r')
restore() {
  adb -s $S shell svc power stayon false 2>/dev/null
  [[ $STAY != 0 && $STAY != null ]] && adb -s $S shell settings put global stay_on_while_plugged_in $STAY
  adb -s $S uninstall com.fitlog.app.tapbench >/dev/null 2>&1
  adb -s $S uninstall com.fitlog.app.journeys >/dev/null 2>&1
  [[ $(cat /private/tmp/fitlog-phone.lock/owner 2>/dev/null) == $ME ]] && rm -rf /private/tmp/fitlog-phone.lock
  echo "phone settings restored (stay_on $STAY); benchmark apps removed; lock released"
}
trap restore EXIT INT TERM
while (( $(echo "$(uptime | sed 's/.*averages: //' | cut -d' ' -f1 | tr -d ',') >= 8" | bc) )); do echo "host load too high; waiting"; sleep 20; done
adb -s $S shell svc power stayon usb; adb -s $S shell input keyevent KEYCODE_WAKEUP
adb -s $S shell dumpsys window | grep -q "mDreamingLockscreen=true\|isKeyguardShowing=true" && { echo "phone is locked: not ready"; exit 3; }
"$@"
