#!/bin/zsh
# G13.test evidence: capture the current screen of emulator-5690 in both themes without leaving it.
# usage: zsh cap.sh <name>      -> ../captures/dark/<name>.png and ../captures/light/<name>.png
# Images are never scanned, so this script reads the screen's own text first (drive.mjs assert-clean) and refuses to capture a screen
# that shows a test number or the test code, or that it cannot read. The caller blanks a typed number before capturing.
# The emulator is G13_SERIAL (default emulator-5690).
set -eu
SERIAL=${G13_SERIAL:-emulator-5690}
NAME=$1
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$HERE/../captures
node $HERE/drive.mjs assert-clean || { echo "capture $NAME refused" >&2; exit 1; }
mkdir -p $OUT/dark $OUT/light
adb -s $SERIAL shell cmd uimode night yes >/dev/null
sleep 2
node $HERE/drive.mjs shot $OUT/dark/$NAME.png
adb -s $SERIAL shell cmd uimode night no >/dev/null
sleep 2
node $HERE/drive.mjs shot $OUT/light/$NAME.png
adb -s $SERIAL shell cmd uimode night yes >/dev/null
sleep 1
echo "captured $NAME"
