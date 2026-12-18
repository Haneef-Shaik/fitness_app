#!/bin/zsh
# G13.test evidence: capture the current screen of emulator-5690 in both themes without leaving it.
# usage: zsh cap.sh <name>      -> ../captures/dark/<name>.png and ../captures/light/<name>.png
# Capture only a screen that shows no test number and no code (a typed number or code would put it in a public file): take it
# before typing, or after the app has cleared or masked the field.
set -eu
NAME=$1
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$HERE/../captures
mkdir -p $OUT/dark $OUT/light
adb -s emulator-5690 shell cmd uimode night yes >/dev/null
sleep 2
node $HERE/drive.mjs shot $OUT/dark/$NAME.png
adb -s emulator-5690 shell cmd uimode night no >/dev/null
sleep 2
node $HERE/drive.mjs shot $OUT/light/$NAME.png
adb -s emulator-5690 shell cmd uimode night yes >/dev/null
sleep 1
echo "captured $NAME"
