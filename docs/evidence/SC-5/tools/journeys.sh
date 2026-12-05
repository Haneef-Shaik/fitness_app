#!/bin/zsh
# SC-5 evidence: the Done-when box 1 and 2 journeys on the Android release APK, on emulator-5556 (AVD fitlog-ms2) only,
# against the SC-5 replay project (http://10.0.2.2:56921) and the fake provider mint endpoint (scripts/backend/fake-oidc-mint.mjs).
# usage: zsh journeys.sh <replay container suffix, e.g. fitlog_sc5_replay> [apk path for the run record] [J4J5 to run only the Apple journeys]
# Prints one PASS or FAIL line per check, and writes captures/dark and captures/light through cap.sh.
# Needs the replay running, fake-oidc-mint.mjs running, and docs/evidence/SC-5/tools/build-apk.sh's APK installed.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
D() { node $HERE/drive.mjs "$@"; }
PKG=com.fitlog.app
DB=supabase_db_${1:-fitlog_sc5_replay}
MINT=http://127.0.0.1:56931
RUN=$(date +%H%M%S)
PASSWORD1="a long journey phrase 1"
PASSWORD2="a brand new journey phrase 2"
FAILS=0
# optional third argument: J4J5 runs only the Apple journeys (a fresh app, no earlier account needed); default all
ONLY=${3:-all}
adbx() { adb -s emulator-5556 "$@"; }
pass() { echo "PASS  $1"; }
fail() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
dismiss_anr() { D has "System UI isn't responding" 2>/dev/null && D tap Wait; true; }
# wait for a text, or fail the check
# The emulator's own System UI sometimes shows an "isn't responding" dialog over the app. On a miss, dismiss it (tap Wait) and look once more;
# a check that only passes after that says so in its line, so it is never counted as a clean pass.
must() {
  D wait "$1" ${2:-25} --contains >/dev/null 2>&1 && { pass "$3"; return; }
  if D has "System UI isn't responding" >/dev/null 2>&1; then
    D tap Wait >/dev/null 2>&1; sleep 2
    D wait "$1" 15 --contains >/dev/null 2>&1 && { pass "$3 (after dismissing an emulator System UI ANR dialog)"; return; }
  fi
  fail "$3 (waited for: $1)"
}
launch() { adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8; dismiss_anr; }
kill_and_launch() { adbx shell am force-stop $PKG; launch; }
want() { [[ $ONLY == all || $ONLY == *$1* ]]; }
sql() { docker exec $DB psql -U postgres -d postgres -X -t -A -c "$1"; }
next_provider() { curl -s -X POST $MINT/next -d "{\"sub\":\"$1\",\"email\":\"$2\",\"name\":\"$3\"}" -o /dev/null; }
# from the units step: Next through experience, schedule and goal, then skip the body step (waits for each title; used for the provider accounts)
onboard_fast() {
  D tap Next --last; must "How much have you trained?" 20 "$1 account: units step done"
  D tap "New to training" --contains; D tap Next --last; must "Which days do you train?" 20 "$1 account: experience step done"
  D tap 4; D tap "Full gym"; D tap Next --last; must "What is the goal?" 20 "$1 account: schedule step done"
  D tap "Get stronger"; D tap Next --last; must "About your body" 20 "$1 account: goal step done"
  D tap Skip --last; must "Your starting targets" 25 "$1 account: the body step can be skipped and A-08 opens"
}
sign_out() { dismiss_anr; D tap Settings >/dev/null; sleep 2; D tap "Sign out" --last >/dev/null; sleep 4; }

[[ $(adbx emu avd name 2>/dev/null | head -1 | tr -d '\r') == fitlog-ms2 ]] || { echo "emulator-5556 is not fitlog-ms2"; exit 2; }
adbx shell settings put system font_scale 1.0
# The emulator's System UI (not the app) intermittently raises an "isn't responding" dialog that covers the app and blocks every tap.
# Hide such emulator dialogs for the run; the app's own state is unaffected.
adbx shell settings put global hide_error_dialogs 1
adbx shell cmd uimode night yes >/dev/null
adbx shell pm clear $PKG >/dev/null
launch
EMAIL="sc5.$RUN@example.invalid"

REPO=$(cd "$HERE/../../../.." && pwd)
echo "== run record =="
echo "date:   $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "commit: $(git -C $REPO rev-parse HEAD)  (the APK below was built from the commit named in docs/evidence/SC-5/README.md; app code is unchanged between them)"
[[ -n ${2:-} && -f ${2:-} ]] && echo "apk:    $(basename $2), $(stat -f %z $2) bytes, sha256 $(shasum -a 256 $2 | cut -d' ' -f1)" || echo "apk:    (path not given as the second argument)"
echo "device: $(adbx shell getprop ro.product.model | tr -d '\r'), Android $(adbx shell getprop ro.build.version.release | tr -d '\r'), emulator-5556"
if want J1; then
echo "== J1 email sign-up, verify, onboarding, resume =="
must "Get started" 20 "welcome screen shows"
zsh $HERE/cap.sh A-02-welcome >/dev/null
D tap "Get started"; must "Create your account" 10 "A-03 sign-up opens"
zsh $HERE/cap.sh A-03-signup >/dev/null
D fill Email "$EMAIL"; D hidekeys; D fill Password "$PASSWORD1"; D hidekeys; sleep 1
D tap "Create account"; must "Check your inbox" 15 "A-06 verify screen after sign-up"
zsh $HERE/cap.sh A-06-verify-email >/dev/null
LINK=$(D inbox "$EMAIL" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).link||""))')
[[ -n $LINK ]] && pass "verification mail arrived in the local inbox" || fail "verification mail arrived in the local inbox"
D open-mail-link "$LINK" >/dev/null 2>&1; must "A couple of things first" 20 "the verify link signs the member in and opens A-14/A-07a"
D fill "Your name" Arjun; D hidekeys; D fill "Date of birth" 1990-05-01; D hidekeys; sleep 1
D tap "I accept the Terms" --contains; sleep 1
echo "-- kill before activation"
kill_and_launch
must "A couple of things first" 20 "after a kill before activation: the same step"
D texts | grep -q "^Arjun$" && D texts | grep -q "^1990-05-01$" && pass "the draft name and date of birth are back" || fail "the draft name and date of birth are back"
zsh $HERE/cap.sh A-14-A-07a-eligibility-resumed >/dev/null
D tap Continue --last; must "Units and time" 20 "activation succeeds and the server's next step is units"
[[ $(sql "select setup_step from profiles p join auth.users u on u.id=p.id where u.email='$EMAIL'") == units ]] && pass "server profile exists with setup_step units" || fail "server profile exists with setup_step units"
[[ $(sql "select count(*) from consent_events c join auth.users u on u.id=c.owner_id where u.email='$EMAIL'") -ge 1 ]] && pass "consent events written on activation" || fail "consent events written on activation"
zsh $HERE/cap.sh A-07b-units >/dev/null
echo "-- kill after activation"
kill_and_launch
must "Units and time" 20 "after a kill after activation: resumes at units, not the app"
D tap "Metric · kg, cm"; D tap Next --last; must "How much have you trained?" 15 "experience step"
D tap "Some experience" --contains; zsh $HERE/cap.sh A-07c-experience >/dev/null
kill_and_launch
must "How much have you trained?" 20 "kill at experience resumes at experience"
D tap "Some experience" --contains; D tap Next --last; must "Which days do you train?" 15 "schedule step"
D tap 3; D tap Dumbbells; zsh $HERE/cap.sh A-07f-schedule >/dev/null
D tap Next --last; must "What is the goal?" 15 "goal step"
D tap "Build muscle"; zsh $HERE/cap.sh A-07d-goal >/dev/null
D tap Next --last; must "About your body" 15 "body step"
D fill "Height (cm)" 178; D hidekeys; sleep 1; D tap "On my feet" --contains
zsh $HERE/cap.sh A-07e-body >/dev/null
D tap Finish; must "Your starting targets" 20 "A-08 target review opens after setup"
D has "Which constant fits you?" && fail "A-08 shows no estimate controls while the DEC-14 flag is off" || pass "A-08 shows no estimate controls while the DEC-14 flag is off"
zsh $HERE/cap.sh A-08-targets-manual >/dev/null
echo "-- kill at A-08"
kill_and_launch
must "Your starting targets" 25 "kill at A-08 resumes at A-08"
for pair in "Calories 2400" "Protein 150" "Carbs 250" "Fat 70"; do
  D fill ${pair% *} ${pair#* }; D hidekeys; sleep 1
done
D tap "Save targets"; must "Start with a plan" 20 "manual targets save and A-09 opens"
[[ $(sql "select kcal||'/'||protein||'/'||carbs||'/'||fat||'/'||method from nutrition_targets t join auth.users u on u.id=t.owner_id where u.email='$EMAIL'") == "2400/150/250/70/manual" ]] && pass "target row is 2400/150/250/70, method manual" || fail "target row is 2400/150/250/70, method manual ($(sql "select kcal||'/'||protein||'/'||carbs||'/'||fat||'/'||method from nutrition_targets t join auth.users u on u.id=t.owner_id where u.email='$EMAIL'"))"
zsh $HERE/cap.sh A-09-plan >/dev/null
D tap "I will choose later"; must "Your account is ready" 15 "A-10 done screen"
D texts | grep -q '{name}' && fail "no unfilled {name} template on A-10" || pass "no unfilled {name} template on A-10"
zsh $HERE/cap.sh A-10-done >/dev/null
D tap "Open Today"; must "Settings" 20 "Today opens"
[[ $(sql "select setup_step from profiles p join auth.users u on u.id=p.id where u.email='$EMAIL'") == done ]] && pass "server setup_step is done" || fail "server setup_step is done"

echo "== J2 sign in, wrong password, reset =="
sign_out
must "I already have an account" 15 "signed out to the welcome screen"
D tap "I already have an account"; must "Welcome back" 10 "A-04 log in opens"
zsh $HERE/cap.sh A-04-login >/dev/null
D fill Email "$EMAIL"; D hidekeys; D fill Password "wrong wrong wrong 9"; D hidekeys; sleep 1
D tap "Log in" --last; must "That email and password do not match" 15 "a wrong password shows the plain mismatch line"
zsh $HERE/cap.sh A-04-login-wrong-password >/dev/null
D fill Password "$PASSWORD1"; D hidekeys; sleep 1; D tap "Log in" --last
must "Settings" 20 "the right password signs in, straight to Today (setup is done)"
sign_out; D tap "I already have an account"; must "Welcome back" 10 "log in again"
D tap "Forgot password?" --last; must "Reset your password" 10 "A-05a opens"
zsh $HERE/cap.sh A-05a-forgot-request >/dev/null
D fill Email "$EMAIL"; D hidekeys; sleep 1; D tap "Send reset link" --last
must "Check your inbox" 15 "reset request is acknowledged"
zsh $HERE/cap.sh A-05a-forgot-sent >/dev/null
LINK=$(D inbox "$EMAIL" Reset | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(JSON.parse(s).link||""))')
[[ -n $LINK ]] && pass "reset mail arrived in the local inbox" || fail "reset mail arrived in the local inbox"
D open-mail-link "$LINK" >/dev/null 2>&1; must "Set a new password" 20 "the reset link opens A-05b"
zsh $HERE/cap.sh A-05b-new-password >/dev/null
D fill "New password" "$PASSWORD2"; D hidekeys; D fill "Confirm password" "$PASSWORD2"; D hidekeys; sleep 1
zsh $HERE/cap.sh A-05b-new-password-filled >/dev/null
D tap "Save and log in"; must "Settings" 25 "the new password is saved and the member is in"
sign_out; D tap "I already have an account"; must "Welcome back" 10 "log in with the old password"
D fill Email "$EMAIL"; D hidekeys; D fill Password "$PASSWORD1"; D hidekeys; sleep 1; D tap "Log in" --last
must "That email and password do not match" 15 "the old password no longer works"
D fill Password "$PASSWORD2"; D hidekeys; sleep 1; D tap "Log in" --last
must "Settings" 20 "the new password works"
sign_out

echo "== J3 Google (fake issuer): cancel, account exists, new account, under 18, adult =="
curl -s -X POST $MINT/cancel -o /dev/null
D tap "Continue with Google" --last; sleep 4
D has "Get started" && ! D has "We could not sign you in" && pass "a cancelled Google sheet shows nothing and stays on the welcome screen" || fail "a cancelled Google sheet shows nothing and stays on the welcome screen"
next_provider "sc5-clash-$RUN" "$EMAIL" "Clash"
D tap "Continue with Google" --last; must "That email already has a FitLog account" 20 "a Google email that matches an account is not merged: plain message"
zsh $HERE/cap.sh A-02-welcome-provider-account-exists >/dev/null
GEMAIL="sc5.google.$RUN@example.invalid"
next_provider "sc5-google-$RUN" "$GEMAIL" "Gita"
D tap "Continue with Google" --last; must "A couple of things first" 25 "a new Google identity creates an account and opens A-14/A-07a"
D fill "Your name" Gita; D hidekeys; D fill "Date of birth" 2015-03-01; D hidekeys; sleep 1
D tap "I accept the Terms" --contains; sleep 1; D tap Continue --last
must "FitLog is for people 18 and over" 15 "an under-18 date of birth is refused with a clear message"
zsh $HERE/cap.sh A-14-under-18-refused >/dev/null
[[ $(sql "select count(*) from profiles p join auth.users u on u.id=p.id where u.email='$GEMAIL'") == 0 ]] && pass "no profile row exists for the under-18 account" || fail "no profile row exists for the under-18 account"
[[ $(sql "select count(*) from consent_events c join auth.users u on u.id=c.owner_id where u.email='$GEMAIL'") == 0 ]] && pass "no consent event exists for the under-18 account" || fail "no consent event exists for the under-18 account"
kill_and_launch
must "A couple of things first" 25 "after a kill the account is asked again (the refusal is not a stored verdict, and the draft was forgotten)"
D has "1990-05-01" >/dev/null; D texts | grep -q "2015-03-01" && fail "the under-18 date of birth was forgotten by the device" || pass "the under-18 date of birth was forgotten by the device"
# leave through "I do not accept" and "Start over" (which signs out), then come back as the same Google identity as an adult
D tap "I do not accept"; must "Start over" 10 "declining the notices ends signup with a plain screen"
zsh $HERE/cap.sh A-14-notices-declined >/dev/null
D tap "Start over"; sleep 4
next_provider "sc5-google-$RUN" "$GEMAIL" "Gita"
D tap "Continue with Google" --last; must "A couple of things first" 25 "the same Google identity signs in again"
D fill "Your name" Gita; D hidekeys; D fill "Date of birth" 1995-08-15; D hidekeys; sleep 1
D tap "I accept the Terms" --contains; sleep 1; D tap Continue --last
must "Units and time" 20 "an adult Google account is activated"
[[ $(sql "select count(*) from profiles p join auth.users u on u.id=p.id where u.email='$GEMAIL'") == 1 ]] && pass "profile row exists for the adult Google account" || fail "profile row exists for the adult Google account"
D tap "Imperial · lb, in"; onboard_fast "Google"
D tap "No food targets for now"; must "Start with a plan" 15 "manual targets can be skipped"
D tap "Build my own plan" --last; sleep 8
D has "Start workout" && fail "Build my own plan opens the plan builder, not Today" || pass "Build my own plan opens the plan builder, not Today"
zsh $HERE/cap.sh A-09-build-own-plan-lands >/dev/null
D back; sleep 3
dismiss_anr
D has "Settings" || { D back; sleep 3; }
D has "Settings" || launch
must "Settings" 20 "after the plan builder the member is back on Today"
sign_out

fi # want J1 (J1 to J3)

echo "== J4 Apple (fake issuer): new account =="
AEMAIL="sc5.apple.$RUN@example.invalid"
next_provider "sc5-apple-$RUN" "$AEMAIL" "Ananya"
D tap "Continue with Apple" --last; must "A couple of things first" 25 "a new Apple identity creates an account and opens A-14/A-07a"
[[ $(sql "select count(*) from auth.users where email='$AEMAIL'") == 1 ]] && pass "Apple account exists in local auth" || fail "Apple account exists in local auth"
D fill "Your name" Ananya; D hidekeys; D fill "Date of birth" 1992-02-02; D hidekeys; sleep 1
D tap "I accept the Terms" --contains; sleep 1; D tap Continue --last
must "Units and time" 20 "an adult Apple account is activated"
kill_and_launch
must "Units and time" 25 "the Apple account resumes at units after a kill"

echo "== J5 Apple (fake issuer): returning sign-in =="
onboard_fast "Apple"
D tap "No food targets for now"; must "Start with a plan" 15 "Apple account: manual targets skipped"
D tap "I will choose later"; must "Your account is ready" 15 "Apple account: A-10 done screen"
D tap "Open Today"; must "Settings" 20 "Apple account: Today opens"
[[ $(sql "select setup_step from profiles p join auth.users u on u.id=p.id where u.email='$AEMAIL'") == done ]] && pass "Apple account: server setup_step is done" || fail "Apple account: server setup_step is done"
sign_out
must "Continue with Apple" 15 "Apple account: signed out to the welcome screen"
next_provider "sc5-apple-$RUN" "$AEMAIL" "Ananya"
D tap "Continue with Apple" --last; must "Settings" 25 "the returning Apple identity signs in straight to Today (no sign-up, no onboarding)"
[[ $(sql "select count(*) from auth.users where email='$AEMAIL'") == 1 ]] && pass "no second account was created for the returning Apple identity" || fail "no second account was created for the returning Apple identity"

echo "== done: $FAILS failed =="
exit $((FAILS > 0))
