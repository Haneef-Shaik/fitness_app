#!/bin/zsh
# G17.app evidence: sign one seeded test user in on emulator-5558 through the app's real sign-in screen (the SC-5 screen:
# "I already have an account", then Email and Password, then "Log in"; the earlier MS-2 version of this script tapped the old
# screen and no longer works). A new account then meets the member onboarding: run onboard.sh next.
# usage: zsh signin.sh <credentials file> <owner|ownerhi|manager|frontdesk|tester>
# Clears the app's data first, so each run starts signed out; the password is typed, never printed. Run from anywhere.
set -eu
CREDS=$1 LABEL=$2
HERE=$(cd "$(dirname "$0")" && pwd)
PKG=com.fitlog.app
adbx() { adb -s emulator-5558 "$@"; }
EMAIL=$(node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(c.users[process.argv[2]].email)' $CREDS $LABEL)
PASSWORD=$(node -e 'const c=JSON.parse(require("fs").readFileSync(process.argv[1]));process.stdout.write(c.users[process.argv[2]].password)' $CREDS $LABEL)
tap() { adbx shell input tap ${=1}; }
adbx shell settings put system font_scale 1.0
adbx shell pm clear $PKG >/dev/null
adbx shell am start -W -n $PKG/.MainActivity >/dev/null
sleep 9
tap "$(node $HERE/ui.mjs find 'I already have an account' | head -1)"
sleep 3
tap "540 790"  # the input under the Email label
sleep 1
typeit() { local t=$1; while [[ -n $t ]]; do adbx shell input text "'${t[1,8]}'"; t=${t[9,-1]}; sleep 0.4; done; }
typeit "$EMAIL"
tap "540 1078"  # the input under the Password label
sleep 1
typeit "$PASSWORD"
adbx shell input keyevent KEYCODE_BACK  # hides the soft keyboard
sleep 1
tap "$(node $HERE/ui.mjs find 'Log in' | head -1)"
sleep 10
node $HERE/ui.mjs texts | head -12
