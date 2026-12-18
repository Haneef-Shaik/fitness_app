#!/bin/zsh
# SC-5.staff evidence: run journey.sh on the shared attached phone, politely.
# usage: zsh run-on-phone.sh <apk> <credentials file> <capture dir>
# Takes /private/tmp/fitlog-phone.lock (mkdir; retries every 60 s), keeps the screen on while plugged in, forwards the replay port with
# `adb reverse`, installs the journey build under its own application id (com.fitlog.app.sc5s) and never touches com.fitlog.app or
# com.fitlog.app.bench. Everything is put back on exit, also on error. If the phone is not ready it stops and says so.
set -u
APK=$1 CREDS=$2 CAPS=$3; export APK
HERE=$(cd "$(dirname "$0")" && pwd)
PHONE=f24d6dbc; export PHONE
LOCK=/private/tmp/fitlog-phone.lock
adbp() { adb -s $PHONE "$@"; }
until mkdir $LOCK 2>/dev/null; do echo "phone lock held, waiting 60 s"; sleep 60; done
ME="SC-5.staff implementer (plan/sc-5-staff) pid $$"
echo "$ME" > $LOCK/owner
PRIOR_STAY=$(adbp shell settings get global stay_on_while_plugged_in 2>/dev/null | tr -d '\r')
cleanup() {
  adbp reverse --remove tcp:62021 >/dev/null 2>&1
  adbp shell pm uninstall com.fitlog.app.sc5s >/dev/null 2>&1
  [[ -n $PRIOR_STAY && $PRIOR_STAY != null ]] && adbp shell settings put global stay_on_while_plugged_in $PRIOR_STAY >/dev/null 2>&1
  # only a lock that is ours: another agent's is never removed
  [[ $(cat $LOCK/owner 2>/dev/null) == $ME ]] && { rm -f $LOCK/owner; rmdir $LOCK; }
}
trap cleanup EXIT INT TERM
adbp get-state >/dev/null 2>&1 || { echo "PHONE NOT READY: not attached or not authorised"; exit 3; }
echo "== device: $(adbp shell getprop ro.product.model | tr -d '\r') (OnePlus), Android $(adbp shell getprop ro.build.version.release | tr -d '\r'), apk sha256 $(shasum -a 256 $APK | cut -d' ' -f1)"
adbp shell svc power stayon usb
adbp shell input keyevent KEYCODE_WAKEUP
sleep 1
adbp shell dumpsys window 2>/dev/null | grep -q "isStatusBarKeyguard=true\|mShowingLockscreen=true" && { echo "PHONE NOT READY: locked"; exit 3; }
adbp reverse tcp:62021 tcp:62021 >/dev/null
adbp install -r $APK 2>&1 | tail -1
# An OS install-verification prompt, if one shows: the conservative button.
sleep 3; node $HERE/drive.mjs has "Don't send" >/dev/null 2>&1 && node $HERE/drive.mjs tap "Don't send" >/dev/null 2>&1
zsh $HERE/journey.sh $CREDS $CAPS
