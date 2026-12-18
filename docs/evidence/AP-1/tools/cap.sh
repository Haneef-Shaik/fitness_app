#!/bin/zsh
# AP-1 evidence: capture the current screen of emulator-5790 in both themes without leaving it.
# usage: zsh cap.sh <name>      -> captures/dark/<name>.png and captures/light/<name>.png
# The app follows the system theme; flipping night mode keeps the React state, so the same screen is shot twice.
set -eu
NAME=$1
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$HERE/../captures
mkdir -p $OUT/dark $OUT/light
# Under load the theme flip can land after the shot, so a shot is retaken until the page background (sampled at a
# margin point, or at the middle of a dialog or sheet that sits under a scrim) has the wanted theme: dark below luma 64, light above 192.
shoot() {
  local file=$1 want=$2
  for i in 1 2 3 4 5; do
    sleep 2; node $HERE/drive.mjs shot $file
    python3 -I -c "import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); ok=lambda p: ((lambda l: l<64 if sys.argv[2]=='dark' else l>192)((p[0]*299+p[1]*587+p[2]*114)/1000)); sys.exit(0 if (ok(im.getpixel((8,2250))) or ok(im.getpixel((540,1150)))) else 1)" $file $want && return 0
  done
  echo "the $want theme never showed for $NAME" >&2; return 1
}
adb -s emulator-5790 shell cmd uimode night yes >/dev/null
shoot $OUT/dark/$NAME.png dark
adb -s emulator-5790 shell cmd uimode night no >/dev/null
shoot $OUT/light/$NAME.png light
adb -s emulator-5790 shell cmd uimode night yes >/dev/null
sleep 1
echo "captured $NAME"
