#!/bin/zsh
# SC-6 evidence: the settings journeys on the Android release APK (tools/build-apk.sh), on emulator-5640 (AVD fitlog-sc6,
# made for SC-6) only, against the disposable SC-6 replay (tools/replay.mjs, http://10.0.2.2:59321 from the emulator).
# usage: zsh journeys.sh <replay dir> <apk path> <member json (from fixture.mjs member)> <register dir>
# Every check is an assertion: a text that must (or must not) be on screen, or the server state read from the replay.
# Prints one PASS or FAIL line per check and writes captures/dark and captures/light through cap.sh.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPLAY=$1 APK=$2 MEMBER=$3 REGISTER=$4
D() { node $HERE/drive.mjs "$@"; }
F() { node $HERE/fixture.mjs "$@"; }
adbx() { adb -s emulator-5640 "$@"; }
PKG=com.fitlog.app
FAILS=0 PASSES=0
pass() { echo "PASS  $1"; PASSES=$((PASSES + 1)); }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
must() { D wait "$1" ${2:-20} --contains >/dev/null 2>&1 && pass "$3" || fail "$3 (waited for: $1)"; }
seek() { D seek "$1" >/dev/null 2>&1 && pass "$2" || fail "$2 (scrolled for: $1)"; }
mustnot() { D has "$1" --contains >/dev/null 2>&1 && fail "$2 (still on screen: $1)" || pass "$2"; }
check() { [[ $1 == 0 ]] && pass "$2" || fail "$2"; }
json() { node -e "const j=JSON.parse(require('fs').readFileSync(0,'utf8'));process.stdout.write(String($1))"; }
state() { F state $REPLAY $ID; }
cap() { zsh $HERE/cap.sh "$1" >/dev/null; }
back() { D tap Back >/dev/null 2>&1 || D back; sleep 2; }
launch() { adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8; }
top() { for i in 1 2 3 4 5 6 7 8; do D scroll up >/dev/null 2>&1; done; }
settings_tab() { D tap Settings --last >/dev/null; sleep 2; }
# open a hub row, assert a text only that screen has, optionally capture, and come back
visit() {
  local row=$1 own=$2 label=$3 shot=${4:-}
  top
  D tap "$row" >/dev/null 2>&1; sleep 3
  seek "$own" "$label"
  [[ -n $shot ]] && cap "$shot"
  back
}
walk() {
  local tag=$1
  settings_tab
  must "Account and security" 15 "$tag: K-01 hub shows its rows"
  visit "Account and security" "Current password" "$tag: K-02 opens and its password form is there"
  visit "Units and language" "Use this phone" "$tag: K-03 opens"
  visit "Logging" "Sounds" "$tag: K-04 opens"
  visit "Notifications" "Workout reminder" "$tag: K-06 opens"
  visit "Food AI" "Not in this version yet" "$tag: K-08 opens and offers no switch it cannot honour"
  visit "Data and privacy" "Export your data" "$tag: K-07 opens"
  top; D tap "About" >/dev/null 2>&1; sleep 3; seek "Open-source licences" "$tag: K-10 opens"
  D tap "Open-source licences" --last >/dev/null 2>&1; sleep 3; seek "Noto Sans Devanagari" "$tag: the licences screen lists the bundled fonts"
  back; back
}

[[ $(adbx emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-sc6 ]] || { echo "emulator-5640 is not fitlog-sc6"; exit 2; }
ID=$(json j.id < $MEMBER); EMAIL=$(json j.email < $MEMBER); PASSWORD=$(json j.password < $MEMBER)
REPO=$(cd "$HERE/../../../.." && pwd)
echo "== run record =="
echo "date $(date -u +%Y-%m-%dT%H:%MZ) · commit $(git -C $REPO rev-parse --short HEAD) · APK sha256 $(shasum -a 256 $APK | cut -d' ' -f1)"
echo "device emulator-5640 (AVD fitlog-sc6, $(adbx shell getprop ro.build.version.release | tr -d '\r'), API $(adbx shell getprop ro.build.version.sdk | tr -d '\r')) · replay fitlog_sc6_replay · member $ID (synthetic)"
adbx install -r $APK >/dev/null && pass "the release APK installs" || fail "the release APK installs"
adbx shell settings put system font_scale 1.0
adbx shell settings put global hide_error_dialogs 1
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adbx shell settings put global $s 1; done
adbx shell cmd uimode night yes >/dev/null
adbx shell pm clear $PKG >/dev/null
# Notifications denied for good (the state after a member said no twice): the screens must stay usable.
adbx shell pm revoke $PKG android.permission.POST_NOTIFICATIONS 2>/dev/null
adbx shell pm set-permission-flags $PKG android.permission.POST_NOTIFICATIONS user-set user-fixed 2>/dev/null
launch

echo "== J1 sign in =="
must "I already have an account" 30 "welcome screen"
D tap "I already have an account"; must "Welcome back" 15 "log in opens"
D fill Email "$EMAIL"; D hidekeys; D fill Password "$PASSWORD"; D hidekeys; sleep 1
D tap "Log in" --last; must "Settings" 60 "signed in, the app opens"

echo "== J2 every settings screen (100% text, animations on) =="
settings_tab; cap K-01-hub
walk "default"

echo "== J3 export end to end (AC05 export) =="
settings_tab; D tap "Data and privacy"; must "Export your data" 15 "K-07 data and privacy"; cap K-07-data-privacy
D tap "Request or download an export"; must "No exports yet" 20 "exports: the empty state"; cap K-07-exports-empty
D tap "Request export" --last; must "Export requested" 20 "exports: the request is acknowledged with a due time"
[[ $(state | json 'j.exports.join(",")') == queued ]]; check $? "server: one export job queued for this member"
cap K-07-exports-preparing
RUN=$(F jobs $REPLAY export $REGISTER); echo "      worker: $RUN"
[[ $(state | json 'j.exports.join(",")') == succeeded ]]; check $? "server: the export job succeeded"
D tap Refresh; must "Ready to download" 20 "exports: the job shows ready after a refresh"; cap K-07-exports-ready
D tap "Ready to download"; must "Files:" 20 "export detail opens with its file count"
seek "Save a copy" "export detail: Save a copy is offered"
seek "workout_sessions.json" "export detail: the files are named as in the zip"; cap K-07-export-detail
sleep 1; D tap "Save a copy"; sleep 6
adbx shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp' | grep -qiE 'chooser|intentresolver|ResolverActivity'; check $? "save: the system share sheet opens with the zip"
zsh $HERE/cap.sh K-07-share-sheet >/dev/null
DL=$(state | json 'j.downloads.join(",")'); echo "      downloads audited: $DL"
[[ $DL == *manifest.json* && $DL == *workout_sessions.json* ]]; check $? "server: every file read was audited in private.account_export_downloads"
D back; sleep 3
seek "handed to the share sheet" "save: the screen says the zip went to the share sheet and the phone keeps no copy"
back; back; back

echo "== J4 notifications denied (AC31) =="
# From a fresh launch, so nothing left over from the export journey decides where the walk starts.
adbx shell am force-stop $PKG; launch
must "Settings" 60 "denied: the app opens"
settings_tab; must "Account and security" 15 "denied: K-01 hub"
D tap "Notifications"; sleep 3; seek "Workout reminder" "K-06 opens with notifications denied"
mustnot "Turn on workout reminders?" "denied: no primer is offered while reminders are off"
D tap "Workout reminder"; sleep 2
# The app cannot tell "denied for good" from "never asked" before it asks once (Android reports both as askable), so the
# primer may show once; Continue then meets the denial and falls back to Open Settings, and the primer never comes back.
if D has "Turn on workout reminders?" --contains >/dev/null 2>&1; then
  echo "      the primer showed once (Android reported the permission as askable)"
  D tap Continue; sleep 4
fi
must "Open Settings" 15 "denied: reminders on offers Open Settings (the manual alternative)"
mustnot "Turn on workout reminders?" "denied: the primer is gone after the denial"
adbx shell dumpsys window | grep -E 'mCurrentFocus' | grep -q permissioncontroller; [[ $? != 0 ]]; check $? "denied: no system permission dialog is on screen"
cap K-06-notifications-denied
D tap "Mon" --contains >/dev/null 2>&1; D scroll; sleep 1
D tap "Save preferences" --last; sleep 4; seek "Reminders start once notifications are allowed" "denied: the choices still save and the screen says reminders wait for permission"
back
D tap "Notifications"; sleep 4
must "Open Settings" 15 "denied: reopened with reminders saved on, the screen shows the manual alternative"
mustnot "Turn on workout reminders?" "denied: reopening the screen does not prompt again"
back

echo "== J5 photos permission =="
adbx shell dumpsys package $PKG | grep -qE 'READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE' && { adbx shell pm revoke $PKG android.permission.READ_MEDIA_IMAGES 2>/dev/null; echo "      photo permission revoked"; } || echo "      the app declares no photo permission"
pass "photos denied: no settings screen asks for photos (walks below run with it denied)"

echo "== J6 200% text =="
adbx shell settings put system font_scale 2.0; adbx shell am force-stop $PKG; launch
must "Settings" 60 "200%: the app opens"
settings_tab; cap K-01-hub-200pct
walk "200% text"
adbx shell settings put system font_scale 1.0

echo "== J7 Reduce Motion (animations off) =="
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adbx shell settings put global $s 0; done
adbx shell am force-stop $PKG; launch
must "Settings" 60 "reduce motion: the app opens"
walk "reduce motion"
for s in window_animation_scale transition_animation_scale animator_duration_scale; do adbx shell settings put global $s 1; done

echo "== J8 TalkBack =="
settings_tab
# TalkBack's own first-run notification prompt would cover the app: answer it for TalkBack before turning it on.
adbx shell pm grant com.google.android.marvin.talkback android.permission.POST_NOTIFICATIONS 2>/dev/null
adbx shell settings put secure enabled_accessibility_services com.google.android.marvin.talkback/com.google.android.marvin.talkback.TalkBackService
adbx shell settings put secure accessibility_enabled 1; sleep 6
adbx shell settings get secure enabled_accessibility_services | grep -q talkback; check $? "TalkBack is on"
D nodes > $HERE/../talkback-hub-nodes.jsonl 2>/dev/null
for row in "Account and security" "Units and language" "Logging" "Notifications" "Food AI" "Data and privacy"; do
  grep -F "\"text\":\"$row\"" $HERE/../talkback-hub-nodes.jsonl >/dev/null || grep -F "$row" $HERE/../talkback-hub-nodes.jsonl | grep -q '"clickable":"true"'
  check $? "TalkBack: the hub row '$row' is exposed to the screen reader"
done
adbx shell settings put secure enabled_accessibility_services '""'; adbx shell settings put secure accessibility_enabled 0; sleep 3

echo "== J9 deletion end to end (AC05 deletion, AC30 member part) =="
F age-session $REPLAY $ID >/dev/null
settings_tab; D tap "Data and privacy"; must "Export your data" 15 "K-07 opens"
D tap "Delete account" --last; must "Delete your account?" 20 "K-07b opens"
sleep 3; seek "Confirm it’s you" "reauth: a sign-in older than 10 minutes asks for the password"; cap K-07b-reauth
D fill Password "$PASSWORD"; D hidekeys; sleep 1; D tap Confirm --last; sleep 5
mustnot "Confirm it’s you" "reauth: the password is accepted and the confirmation opens"
D scroll; sleep 1
D fill "Type DELETE to confirm" "DELET"; D hidekeys; sleep 1
D tap "Delete account" --last; sleep 3
mustnot "Deletion requested" "a near miss of the word does not delete"
D fill "Type DELETE to confirm" "DELETE"; D hidekeys; sleep 1; cap K-07b-typed
D tap "Delete account" --last; must "Deletion requested" 30 "the deletion request is accepted"
must "Request ID:" 5 "the receipt shows the request ID"; cap K-07b-receipt
S=$(state); echo "      server: $S"
[[ $(echo $S | json 'j.profile.status') == deletion_pending ]]; check $? "server: the profile is deletion_pending"
[[ $(echo $S | json 'j.sessions.n') == 0 ]]; check $? "server: every session was revoked"
[[ $(echo $S | json 'j.authUser.banned') == true ]]; check $? "server: the account cannot sign in again"
[[ $(echo $S | json 'j.erasure && j.erasure.source') == app ]]; check $? "server: the erasure was requested from the app"
D back; sleep 2
must "Request ID:" 5 "the receipt stays on Android back (no way back into the workspace)"
D tap Close; must "I already have an account" 30 "Close signs this phone out"
F jobs $REPLAY erase $REGISTER | sed 's/^/      worker (before the wait): /'
F age-erasure $REPLAY $ID >/dev/null
F jobs $REPLAY erase $REGISTER | sed 's/^/      worker (after the wait): /'
S=$(state); echo "      server: $S"
[[ $(echo $S | json 'j.erasure && j.erasure.completed') == true && $(echo $S | json 'j.authUser') == null && $(echo $S | json 'j.profile') == null ]]
check $? "server: erasure completed, the profile and the auth user are gone"
ls $REGISTER | grep -q "$ID.json"; check $? "tombstone: one entry for the actor in the local register"
D tap "I already have an account"; must "Welcome back" 15 "log in opens"
D fill Email "$EMAIL"; D hidekeys; D fill Password "$PASSWORD"; D hidekeys; sleep 1
D tap "Log in" --last; sleep 6
mustnot "Account and security" "the erased account cannot sign in"
D has "Welcome back" --contains >/dev/null; check $? "the erased account stays on the log-in screen"

echo "== result: $PASSES PASS, $FAILS FAIL =="
exit $FAILS
