#!/bin/zsh
# SC-1 evidence: capture the current screen of emulator-5590 in both themes without leaving it.
# usage: zsh cap.sh <name>      -> captures/dark/<name>.png and captures/light/<name>.png
# The app follows the system theme; flipping night mode keeps the React state, so the same screen is shot twice.
set -eu
NAME=$1
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$HERE/../captures
mkdir -p $OUT/dark $OUT/light
adb -s emulator-5590 shell cmd uimode night yes >/dev/null
sleep 2
node $HERE/drive.mjs shot $OUT/dark/$NAME.png
adb -s emulator-5590 shell cmd uimode night no >/dev/null
sleep 2
node $HERE/drive.mjs shot $OUT/light/$NAME.png
adb -s emulator-5590 shell cmd uimode night yes >/dev/null
sleep 1
echo "captured $NAME"
