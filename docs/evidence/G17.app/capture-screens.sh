#!/bin/zsh
# G17.app captures, on the fitlog-mb3 emulator (emulator-5558) only. The user must already be signed in (signin.sh).
# For each theme it relaunches the app on the first link, then opens every other link as a warm app link and screenshots it.
# usage: GYM=<gym id> OUT=<dir> PREFIX=<file prefix> zsh capture-screens.sh <name:path>...
#   a link is <file name>:<path under fitlog://gym/<gym id>/ (never name a variable `path` in zsh: it is tied to PATH)>, for example dues:dues or member-requests:requests?memberId=<id>
# THEMES="light" runs one theme only. Text size is reset to 100% first. Night mode is restored at the end.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
PKG=com.fitlog.app
adbx() { adb -s emulator-5558 "$@"; }
unstick() { for _ in 1 2 3; do xy=$(node $HERE/ui.mjs find Wait 2>/dev/null) && { echo "dismissed a system-not-responding dialog"; adbx shell input tap ${(s: :)xy}; sleep 3; }; done; }
[[ $(adb -s emulator-5558 emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-mb3 ]] || { echo "emulator-5558 is not fitlog-mb3"; exit 2; }
mkdir -p $OUT
NIGHT_BEFORE=$(adbx shell cmd uimode night | awk '{print $NF}')
trap 'adbx shell cmd uimode night $NIGHT_BEFORE >/dev/null' EXIT
adbx shell settings put system font_scale 1.0
for theme in ${=THEMES:-dark light}; do
  if [[ $theme == dark ]]; then adbx shell cmd uimode night yes >/dev/null; else adbx shell cmd uimode night no >/dev/null; fi
  sleep 5; unstick
  adbx shell am force-stop $PKG
  sleep 2
  first=1
  for item in "$@"; do
    name=${item%%:*}
    link=${item#*:}
    adbx shell am start -W -a android.intent.action.VIEW -d "fitlog://gym/$GYM/$link" $PKG >/dev/null
    if [[ $first -eq 1 ]]; then sleep 16; first=0; else sleep 6; fi
    unstick
    adbx exec-out screencap -p > $OUT/$PREFIX-$theme-$name.png
    echo "$theme: $name (night mode $(adbx shell cmd uimode night | tr -d '\r'))"
  done
done
