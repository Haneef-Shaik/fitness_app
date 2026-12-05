#!/bin/zsh
# MS-2 evidence: sign one seeded test user in on emulator-5556 through the app's real sign-in screen.
# usage: zsh signin.sh <credentials file> <member|owner|manager|frontdesk>
# Clears the app's data first, so each run starts signed out; the password is typed, never printed.
set -eu
CREDS=$1 LABEL=$2
HERE=$(cd "$(dirname "$0")" && pwd)
PKG=com.fitlog.app
adbx() { adb -s emulator-5556 "$@"; }
EMAIL=$(node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(c.users[process.argv[2]].email)' $CREDS $LABEL)
PASSWORD=$(node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(c.users[process.argv[2]].password)' $CREDS $LABEL)
tap() { adbx shell input tap ${(s: :)1}; }
[[ $(adb -s emulator-5556 emu avd name 2>/dev/null | head -1 | tr -d "\r") == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
adbx shell settings put system font_scale 1.0
adbx shell pm clear $PKG >/dev/null
adbx shell am start -W -n $PKG/.MainActivity >/dev/null
sleep 8
tap "540 1139"  # the input under the Email label (the label itself is not focusable)
sleep 1
adbx shell input text "'$EMAIL'"
tap "540 1425"
sleep 1
adbx shell input text "'$PASSWORD'"
adbx shell input keyevent KEYCODE_BACK  # hides the soft keyboard (the field is focused by now)
sleep 1
tap "540 1636"  # the Sign in button, once the keyboard is hidden
sleep 10
texts=$(node $HERE/ui.mjs texts) || { echo "could not read the screen"; exit 1; }
if [[ $texts == *"Forgot password?"* || $texts != *Today* ]]; then echo "no Today tab after sign-in: sign-in failed"; exit 1; fi
echo "signed in as $LABEL ($EMAIL)"
