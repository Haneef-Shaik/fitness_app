#!/bin/zsh
# MS-2 captures, one shell, both themes, on the fitlog-ms2 emulator (emulator-5556). The user must already be signed
# in (signin.sh). For each theme it relaunches the app, then screenshots the first tab and taps through the others
# (found by their visible label), saving a PNG and the on-screen text of each tab.
# usage: zsh capture-shell.sh <out dir> <file prefix> <start link or -> <tab label>...
#   start link   an app link opened at launch (fitlog://gym/<gym id>/today for the staff shell), or - for the member shell
# Text size is reset to 100% first. Ends by restoring night mode.
set -u
OUT=$1 PREFIX=$2 LINK=$3
shift 3
TABS=("$@")
HERE=$(cd "$(dirname "$0")" && pwd)
PKG=com.fitlog.app
adbx() { adb -s emulator-5556 "$@"; }
[[ $(adb -s emulator-5556 emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
mkdir -p $OUT
NIGHT_BEFORE=$(adbx shell cmd uimode night | awk '{print $NF}')
trap 'adbx shell cmd uimode night $NIGHT_BEFORE >/dev/null' EXIT
adbx shell settings put system font_scale 1.0
for theme in dark light; do
  if [[ $theme == dark ]]; then adbx shell cmd uimode night yes >/dev/null; else adbx shell cmd uimode night no >/dev/null; fi
  adbx shell am force-stop $PKG
  sleep 2
  if [[ $LINK == - ]]; then adbx shell am start -W -n $PKG/.MainActivity >/dev/null
  else adbx shell am start -W -a android.intent.action.VIEW -d "$LINK" $PKG >/dev/null; fi
  sleep 12
  first=1
  for tab in $TABS; do
    if [[ $first -eq 0 ]]; then
      xy=$(node $HERE/ui.mjs find "$tab" --last) || { echo "$theme: tab '$tab' not found on screen"; continue; }
      adbx shell input tap ${(s: :)xy}
      sleep 4
    fi
    first=0
    name=${tab:l}
    adbx exec-out screencap -p > $OUT/$PREFIX-$theme-$name.png
    node $HERE/ui.mjs texts > $OUT/$PREFIX-$theme-$name.txt
    echo "$theme: $tab (night mode $(adbx shell cmd uimode night | tr -d '\r'))"
  done
done
