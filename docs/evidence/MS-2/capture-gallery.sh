#!/bin/zsh
# MS-2 captures, kit gallery: dark and light on the fitlog-ms2 emulator (emulator-5556), paged by scrolling until
# the screen stops changing. Adapted from docs/evidence/DS-4/capture-gallery.sh (own emulator, so no shared lock).
# The gallery APK (EXPO_PUBLIC_KIT_GALLERY=1) must already be installed.
# usage: zsh capture-gallery.sh <out dir>
set -u
OUT=$1
adbx() { adb -s emulator-5556 "$@"; }
[[ $(adb -s emulator-5556 emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
PKG=com.fitlog.app
mkdir -p $OUT
NIGHT_BEFORE=$(adbx shell cmd uimode night | awk '{print $NF}')
trap 'adbx shell settings put system font_scale 1.0; adbx shell cmd uimode night $NIGHT_BEFORE >/dev/null; echo "restored night mode $NIGHT_BEFORE"' EXIT
echo "android $(adbx shell getprop ro.build.version.release | tr -d '\r') (sdk $(adbx shell getprop ro.build.version.sdk | tr -d '\r')), $(adbx shell wm size | tr -d '\r')"
adbx shell dumpsys package $PKG | grep -E "versionName|lastUpdateTime" | head -2
for theme in dark light; do
  if [[ $theme == dark ]]; then adbx shell cmd uimode night yes; else adbx shell cmd uimode night no; fi
  adbx shell settings put system font_scale 1.0
  adbx shell am force-stop $PKG
  sleep 2
  adbx shell am start -W -n $PKG/.MainActivity >/dev/null
  sleep 8
  echo "$theme: night mode now $(adbx shell cmd uimode night | tr -d '\r')"
  prev=""
  for page in $(seq -w 1 60); do
    f=$OUT/gallery-$theme-p$page.png
    adbx exec-out screencap -p > $f
    sum=$(md5 -q $f)
    if [[ "$sum" == "$prev" ]]; then rm $f; echo "$theme: end at page $page"; break; fi
    prev=$sum
    adbx shell input swipe 540 1900 540 1000 800
    sleep 1.5
  done
done
adbx shell am force-stop $PKG
echo "ANR events for $PKG since boot: $(adbx logcat -d -b events | grep am_anr | grep -c $PKG)"
