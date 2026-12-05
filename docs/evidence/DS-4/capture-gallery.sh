#!/bin/zsh
# DS-4 captures: the component kit gallery, dark and light, on the fitlog-test emulator (Android 14, arm64),
# paged by scrolling until the screen stops changing. The release APK is already installed and was built
# with EXPO_PUBLIC_KIT_GALLERY=1 (see README.md), so the app opens on the gallery.
# usage: FITLOG_ANDROID_LOCK=<dir> zsh capture-gallery.sh <out dir>
set -u
OUT=$1
ADB=${ADB:-adb}
# Only ever the shared emulator: a phone plugged into the host must never be driven by this script.
export ANDROID_SERIAL=${FITLOG_EMULATOR_SERIAL:-emulator-5554}
[[ $($ADB emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-test ]] || { echo "$ANDROID_SERIAL is not the fitlog-test emulator"; exit 2; }
PKG=${FITLOG_APP_ID:-com.fitlog.app}  # app.config.ts android.package
# Shared-emulator lock directory: other sessions that drive this emulator take the same directory.
LOCK=${FITLOG_ANDROID_LOCK:?set FITLOG_ANDROID_LOCK}
mkdir -p $OUT
until mkdir $LOCK 2>/dev/null; do sleep 20; done
NIGHT_BEFORE=$($ADB shell cmd uimode night | awk '{print $NF}')
SCALE_BEFORE=$($ADB shell settings get system font_scale | tr -d '\r')
trap '$ADB shell settings put system font_scale ${SCALE_BEFORE:-1.0}; $ADB shell cmd uimode night $NIGHT_BEFORE >/dev/null; rmdir $LOCK; echo "restored font_scale ${SCALE_BEFORE:-1.0} and night mode $NIGHT_BEFORE; lock released"' EXIT
echo "lock taken; night mode was $NIGHT_BEFORE, font_scale was $SCALE_BEFORE"
echo "android $($ADB shell getprop ro.build.version.release | tr -d '\r') (sdk $($ADB shell getprop ro.build.version.sdk | tr -d '\r')), $($ADB shell wm size | tr -d '\r')"
$ADB shell dumpsys package $PKG | grep -E "versionName|lastUpdateTime" | head -2
for theme in dark light; do
  if [[ $theme == dark ]]; then $ADB shell cmd uimode night yes; else $ADB shell cmd uimode night no; fi
  $ADB shell settings put system font_scale 1.0
  $ADB shell am force-stop $PKG
  sleep 2
  $ADB shell am start -W -n $PKG/.MainActivity >/dev/null
  sleep 8
  echo "$theme: night mode now $($ADB shell cmd uimode night | tr -d '\r')"
  prev=""
  for page in $(seq -w 1 60); do
    f=$OUT/gallery-$theme-p$page.png
    $ADB exec-out screencap -p > $f
    $ADB shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && $ADB exec-out cat /sdcard/ui.xml > ${f%.png}.xml
    sum=$(md5 -q $f)
    if [[ "$sum" == "$prev" ]]; then rm $f ${f%.png}.xml; echo "$theme: end at page $page"; break; fi
    prev=$sum
    $ADB shell input swipe 540 1900 540 1000 800
    sleep 1.5
  done
done
$ADB shell am force-stop $PKG
echo "ANR events for $PKG since boot: $($ADB logcat -d -b events | grep am_anr | grep -c $PKG)"
