#!/bin/zsh
# DS-2 captures: dark and light, 100% and 200%, small scroll steps so every box edge is seen.
# usage: FITLOG_ANDROID_LOCK=<dir> zsh capture-specimen.sh <out dir>   (APK already installed)
set -u
OUT=$1
# Only ever the shared emulator: a phone plugged into the host must never be driven by this script.
export ANDROID_SERIAL=${FITLOG_EMULATOR_SERIAL:-emulator-5554}
[[ $(adb emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-test ]] || { echo "$ANDROID_SERIAL is not the fitlog-test emulator"; exit 2; }
PKG=${FITLOG_APP_ID:-com.fitlog.app}  # app.config.ts android.package
# Shared-emulator lock directory; set FITLOG_ANDROID_LOCK to the path your other sessions use.
LOCK=${FITLOG_ANDROID_LOCK:?set FITLOG_ANDROID_LOCK}
mkdir -p $OUT
echo "waiting for lock $(date)"
until mkdir $LOCK 2>/dev/null; do sleep 20; done
NIGHT_BEFORE=$(adb shell cmd uimode night | awk '{print $NF}')
trap 'adb shell settings put system font_scale 1.0; adb shell cmd uimode night $NIGHT_BEFORE >/dev/null; rmdir $LOCK; echo "restored font_scale 1.0 and night mode $NIGHT_BEFORE; lock released $(date)"' EXIT
echo "lock taken $(date); night mode was $NIGHT_BEFORE"
adb shell getprop ro.build.version.release
adb shell getprop ro.build.version.sdk
adb shell dumpsys package $PKG | grep -E "versionName|lastUpdateTime" | head -2
for theme in dark light; do
  if [[ $theme == dark ]]; then adb shell cmd uimode night yes; else adb shell cmd uimode night no; fi
  for scale in 1.0 2.0; do
    adb shell settings put system font_scale $scale
    adb shell am force-stop $PKG
    sleep 2
    adb shell am start -W -n $PKG/.MainActivity >/dev/null
    sleep 8
    echo "$theme font_scale=$(adb shell settings get system font_scale)"
    prev=""
    for page in $(seq -w 1 90); do
      f=$OUT/$theme-scale${scale}-p$page.png
      adb exec-out screencap -p > $f
      adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb exec-out cat /sdcard/ui.xml > ${f%.png}.xml
      sum=$(md5 -q $f)
      if [[ "$sum" == "$prev" ]]; then rm $f ${f%.png}.xml; echo "$theme $scale: end at page $page"; break; fi
      prev=$sum
      adb shell input swipe 540 1900 540 1000 1500
      sleep 1.5
    done
  done
done
adb shell am force-stop $PKG
echo "ANR events for $PKG since boot:"; adb logcat -d -b events | grep am_anr | grep -c $PKG
