#!/bin/zsh
# MS-2 captures, one shell, both themes, on the fitlog-ms2 emulator (emulator-5556). The user must already be signed
# in (signin.sh). For each theme it relaunches the app, then screenshots the first tab and taps through the others
# (found by their visible label), saving a PNG of each tab.
# usage: zsh capture-shell.sh <out dir> <file prefix> <start link or -> <tab label>...
#   start link   an app link opened at launch (fitlog://gym/<gym id>/today for the staff shell), or - for the member shell
# THEMES="light" re-runs one theme only. Text size is reset to 100% first. Ends by restoring night mode.
set -u
OUT=$1 PREFIX=$2 LINK=$3
shift 3
TABS=("$@")
HERE=$(cd "$(dirname "$0")" && pwd)
PKG=com.fitlog.app
adbx() { adb -s emulator-5556 "$@"; }
# The host can be so loaded that Android shows "Process system isn't responding" after a theme switch: choose Wait.
unstick() { for _ in 1 2 3; do xy=$(node $HERE/ui.mjs find Wait 2>/dev/null) && { echo "dismissed a system-not-responding dialog"; adbx shell input tap ${(s: :)xy}; sleep 3; }; done; }
[[ $(adb -s emulator-5556 emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
mkdir -p $OUT
NIGHT_BEFORE=$(adbx shell cmd uimode night | awk '{print $NF}')
trap 'adbx shell cmd uimode night $NIGHT_BEFORE >/dev/null' EXIT
adbx shell settings put system font_scale 1.0
for theme in ${=THEMES:-dark light}; do
  if [[ $theme == dark ]]; then adbx shell cmd uimode night yes >/dev/null; else adbx shell cmd uimode night no >/dev/null; fi
  sleep 6; unstick
  adbx shell am force-stop $PKG
  sleep 2
  # Cold start through the link lands on the member shell (see README, finding 1), so the app is launched normally
  # and the link is delivered to the running app, which does open the staff workspace.
  adbx shell am start -W -n $PKG/.MainActivity >/dev/null
  sleep 10
  if [[ $LINK != - ]]; then adbx shell am start -W -a android.intent.action.VIEW -d "$LINK" $PKG >/dev/null; sleep 6; fi
  first=1
  index=0
  for tab in $TABS; do
    if [[ $first -eq 0 ]]; then
      # The tab bar spreads its tabs evenly over the 1080 px width, icons at y 2230 (an inactive tab shows no label,
      # and a uiautomator dump is unreliable on a loaded host, so the taps are by position).
      adbx shell input tap $(( (2 * index + 1) * 1080 / (2 * ${#TABS}) )) 2230
      sleep 6
    fi
    index=$(( index + 1 ))
    unstick
    first=0
    name=${tab:l}
    adbx exec-out screencap -p > $OUT/$PREFIX-$theme-$name.png
    echo "$theme: $tab (night mode $(adbx shell cmd uimode night | tr -d '\r'))"
  done
done
