#!/bin/zsh
# G13.test box 3: the sign-in journeys on the Android release APK, on emulator-5690 only, against the G13 replay
# (fitlog_g13_replay, http://10.0.2.2:60721 from the emulator) with fixed TEST numbers.
# Refuses to start above a one-minute load of G13_MAX_LOAD (8): a run under load loses taps, and a FAIL line means rerun the whole run.
# The blind tap on A-12 assumes a 1080x2400 screen (the AVD in the run record).
# usage: zsh journeys.sh <replay project dir> [apk path for the run record] [J1J2... to run only those journeys]
# A-12 re-labels its resend button every second for 60 s, and uiautomator cannot dump a screen that never idles, so every wait for
# A-12 is 75 s plus 25 s of slack and the one step that must be inside the 60 s uses a blind tap.
# Prints one PASS or FAIL line per check, and NEVER a test number, a code or a password: the driver types them from the replay's
# own config.toml and the database is asked only for counts. Captures are taken only on screens that show none of them.
# Settings, each an environment variable with the G13 replay's value as its default, so another session can point this at its own
# emulator and replay: G13_SERIAL (emulator-5690), G13_PROJECT (fitlog_g13_replay), G13_MAX_LOAD (8); drive.mjs also reads G13_MAIL_PORT
# (60724) and build-apk.sh G13_API_PORT (60721).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
REPLAY=$1
export G13_REPLAY=$REPLAY
D() { node $HERE/drive.mjs "$@"; }
PKG=com.fitlog.app
DB=supabase_db_${G13_PROJECT:-fitlog_g13_replay}
FAILS=0
ONLY=${3:-all}
want() { [[ $ONLY == all || $ONLY == *$1* ]]; }
SERIAL=${G13_SERIAL:-emulator-5690}
adbx() { adb -s $SERIAL "$@"; }
pass() { echo "PASS  $1"; }
fail() {
  local fg; fg=$(adbx shell dumpsys window 2>/dev/null | grep -m1 mCurrentFocus | grep -c $PKG)
  echo "FAIL  $1 [app in the foreground: $([[ $fg == 1 ]] && echo yes || echo no)]"; FAILS=$((FAILS + 1))
}
dismiss_anr() { D has "System UI isn't responding" 2>/dev/null && D tap Wait; true; }
must() {
  local t=${2:-25}; t=$((t + 25)); D wait "$1" $t --contains >/dev/null 2>&1 && { pass "$3"; return; }
  if D has "System UI isn't responding" >/dev/null 2>&1; then
    D tap Wait >/dev/null 2>&1; sleep 2
    D wait "$1" 15 --contains >/dev/null 2>&1 && { pass "$3 (after dismissing an emulator System UI ANR dialog)"; return; }
  fi
  fail "$3 (waited for: $1)"
}
cap() { zsh $HERE/cap.sh "$1" >/dev/null || fail "capture $1 was refused: the screen shows a test number or code, or could not be read"; }
absent() { D has "$1" --contains >/dev/null 2>&1 && fail "$2" || pass "$2"; }
launch() { adbx shell am start -W -n $PKG/.MainActivity >/dev/null; sleep 8; dismiss_anr; }
fresh() { adbx shell pm clear $PKG >/dev/null; launch; }
sql() { docker exec $DB psql -U postgres -d postgres -X -t -A -c "$1"; }
# the national digits of the n-th test number, only inside SQL, never printed
phone_of() { node --input-type=module -e "import {testNumbers} from '$HERE/../../../../scripts/backend/signin-harness.mjs'; process.stdout.write(testNumbers('$REPLAY').numbers[$1-1])"; }
confirmed() { [[ $(sql "select count(*) from auth.users where phone='$(phone_of $1)' and phone_confirmed_at is not null") == 1 ]]; }
age() { sql "update auth.users set confirmation_sent_at=confirmation_sent_at-interval '120 seconds', recovery_sent_at=recovery_sent_at-interval '120 seconds' where phone='$(phone_of $1)'" >/dev/null; }
wipe() { sql "delete from auth.users where phone in ($(for n in 1 2 3 4 5 6 7 8 9; do printf "'%s'," $(phone_of $n); done | sed 's/,$//')) or email like 'g13.%@example.invalid'" >/dev/null; }

LOAD=$(uptime | sed "s/.*load averages*: *//" | awk "{print \$1}" | tr , .)
(( LOAD < ${G13_MAX_LOAD:-8} )) || { echo "host load $LOAD is above ${G13_MAX_LOAD:-8}: not starting"; exit 3; }
[[ $(adbx emu avd name 2>/dev/null | head -1 | tr -d '\r') != "" ]] || { echo "$SERIAL is not running"; exit 2; }
adbx shell settings put system font_scale 1.0
adbx shell settings put global hide_error_dialogs 1
adbx shell cmd uimode night yes >/dev/null
wipe
RUN=$(date +%H%M%S)
EMAIL="g13.$RUN@example.invalid"
hi_on() { D tap "Change language" --contains >/dev/null 2>&1 || D tap "English · हिन्दी"; }
echo "== run record =="
echo "date:   $(date -u +%Y-%m-%dT%H:%M:%SZ)"
echo "commit: $(git -C $HERE rev-parse HEAD)"
[[ -n ${2:-} && -f ${2:-} ]] && echo "apk:    $(basename $2), $(stat -f %z $2) bytes, sha256 $(shasum -a 256 $2 | cut -d' ' -f1)"
echo "load:   $LOAD (one-minute average at the start)"
echo "screen: $(adbx shell wm size | tr -d '\r' | sed 's/.*: //')"
echo "device: $(adbx shell getprop ro.product.model | tr -d '\r'), Android $(adbx shell getprop ro.build.version.release | tr -d '\r'), $SERIAL"

if want J1; then
echo "== J1 phone + code sign-up, wrong code, right code, under 18 (English) =="
fresh
must "Get started" 20 "welcome screen shows"
D tap "Get started"; must "Create your account" 10 "sign-up screen opens"
D tap "Use phone"; D tap "Use a one-time code"; must "Send me a code" 10 "phone and code form shows"
cap J1-A11-phone-number
D fill "Phone number" 12345; D hidekeys; sleep 1; D tap "Send me a code" --last
must "Enter your 10-digit mobile number." 10 "a malformed number is refused with its own line"
cap J1-A11-invalid-number
D fill-phone "Phone number" 1; D hidekeys; sleep 1; D tap "Send me a code" --last
must "Enter your code" 75 "A-12 opens after the code is sent"
D has "••••••" --contains && pass "A-12 shows the number masked" || fail "A-12 shows the number masked"
cap J1-A12-code-screen
D fill Code 123; D hidekeys; sleep 1; D tap Verify --last
must "Enter the 6 digits of the code." 15 "a code of the wrong length is refused on the screen"
cap J1-A12-code-format
D fill Code 000000; D hidekeys; sleep 1; D tap Verify --last
must "That code is wrong or has expired" 15 "a wrong code shows the wrong-or-expired line"
must "4 tries left" 5 "and the tries left"
cap J1-A12-wrong-code
D fill-code Code; D hidekeys; sleep 1; D tap Verify --last
must "A couple of things first" 25 "the fixed code signs the new member in (A-14 opens)"
confirmed 1 && pass "the server marks the phone verified" || fail "the server marks the phone verified"
D fill "Your name" Arjun; D hidekeys; D fill "Date of birth" "$(date -v-17y +%Y-%m-%d)"; D hidekeys; sleep 1
D tap "I accept the Terms" --contains; sleep 1; D tap Continue --last
must "FitLog is for people 18 and over" 20 "a phone-verified member under 18 is refused"
[[ $(sql "select count(*) from profiles p join auth.users u on u.id=p.id where u.phone='$(phone_of 1)'") == 0 ]] && pass "no profile was written for the under-18 member" || fail "no profile was written for the under-18 member"
cap J1-under-18

fi
if want J2; then
echo "== J2 phone + code sign-in of an existing member; rate-limited state; lock after five wrong codes =="
fresh
age 1
D tap "I already have an account"; must "Welcome back" 10 "log-in screen opens"
D tap "Use phone"; D tap "Use a one-time code"
D fill-phone "Phone number" 1; D hidekeys; sleep 1; D tap "Send me a code" --last
must "Enter your code" 75 "an existing member is sent a code"
D fill-code Code; D hidekeys; sleep 1; D tap Verify --last
must "A couple of things first" 25 "the fixed code signs the existing member in on a new install"
fresh
D tap "I already have an account"; D tap "Use phone"; D tap "Use a one-time code"
D fill-phone "Phone number" 2; D hidekeys; sleep 1; D tap "Send me a code" --last
# A-12 counts its resend wait down in a button label once a second, so uiautomator never sees the screen idle for those 60
# seconds. To be inside the wait, change number is pressed blind (1080x2400 screen) and the form is read once it is static.
sleep 4; D tapxy 540 1487; must "Send me a code" 20 "change number goes back to the form (blind tap, A-12 is counting down)"
D tap "Send me a code" --last
must "Too many tries" 15 "a second request inside the 60 seconds shows the rate-limited line"
D blank "Phone number"; D hidekeys; sleep 1
cap J2-rate-limited
D fill-phone "Phone number" 2; D hidekeys; sleep 1
age 2
D tap "Send me a code" --last; must "Enter your code" 75 "after the wait a new code is sent"
for i in 1 2 3 4 5; do D fill Code 11111$i; D hidekeys; sleep 1; D tap Verify --last; sleep 3; done
must "Too many wrong codes" 10 "five wrong codes lock the screen"
cap J2-A12-locked
D wait "Send a new code" 90 >/dev/null 2>&1 && pass "the resend becomes available after 60 seconds" || fail "the resend becomes available after 60 seconds"
D tap "Send a new code" --last; must "A new code is on its way" 75 "a new code clears the lock"
D fill-code Code; D hidekeys; sleep 1; D tap Verify --last
must "A couple of things first" 25 "the new code signs in"

fi
if want J3; then
echo "== J3 phone + password: sign-up, confirm by code, sign in =="
fresh
D tap "Get started"; D tap "Use phone"
D fill-phone "Phone number" 3; D hidekeys; D fill Password "a long journey phrase 1"; D hidekeys; sleep 1; D tap "Create account" --last
must "Enter your code" 75 "phone and password sign-up opens the code screen"
fresh; age 3
D tap "I already have an account"; D tap "Use phone"
D fill-phone "Phone number" 3; D hidekeys; D fill Password "a long journey phrase 1"; D hidekeys; sleep 1; D tap "Log in" --last
must "Verify your phone first. We are sending you a code." 75 "an unverified phone that logs in by password is told to verify and is sent a code"
cap J3-phone-not-verified
D fill-code Code; D hidekeys; sleep 1; D tap Verify --last
must "A couple of things first" 25 "the code confirms the phone and signs in"
fresh
D tap "I already have an account"; D tap "Use phone"
D fill-phone "Phone number" 3; D hidekeys; D fill Password "a wrong phrase for sure 9"; D hidekeys; sleep 1; D tap "Log in" --last
must "That number and password do not match" 15 "a wrong password is worded for a number"
D blank "Phone number"; D hidekeys; sleep 1
cap J3-wrong-password
D fill-phone "Phone number" 3; D hidekeys; D fill Password "a long journey phrase 1"; D hidekeys; sleep 1; D tap "Log in" --last
must "A couple of things first" 25 "phone + password signs in after the phone is verified"

fi
if want J4; then
echo "== J4 email + code =="
fresh
D tap "I already have an account"; D tap "Use a one-time code"; must "Send me a code" 10 "email and code form shows"
D fill Email "$EMAIL"; D hidekeys; sleep 1; D tap "Send me a code" --last
must "Enter your code" 75 "A-12 opens for an email code"
cap J4-A12-email-code
D fill-mail-code Code "$EMAIL"; D hidekeys; sleep 1; D tap Verify --last
must "A couple of things first" 25 "the emailed code signs the new member in"
[[ $(sql "select count(*) from auth.users where email='$EMAIL' and email_confirmed_at is not null") == 1 ]] && pass "the server marks the address verified" || fail "the server marks the address verified"

fi
if want J5; then
echo "== J5 Hindi =="
fresh
D tap "Change language" --contains >/dev/null 2>&1 || D tap "English · हिन्दी"
must "शुरू करें" 10 "the welcome screen is in Hindi"
D tap "शुरू करें"; D tap "फ़ोन से"; D tap "वन-टाइम कोड से"
must "मुझे कोड भेजें" 10 "the phone and code form is in Hindi"
cap J5-hi-A11
D fill "फ़ोन नंबर" 12345; D hidekeys; sleep 1; D tap "मुझे कोड भेजें" --last
must "अपना 10 अंकों का मोबाइल नंबर लिखें।" 10 "Hindi: a malformed number is refused"
D fill-phone "फ़ोन नंबर" 4; D hidekeys; sleep 1; D tap "मुझे कोड भेजें" --last
must "अपना कोड डालें" 75 "Hindi: A-12 opens"
D fill "कोड" 123; D hidekeys; sleep 1; D tap "जाँचें" --last
must "कोड के 6 अंक लिखें।" 15 "Hindi: a code of the wrong length is refused on the screen"
cap J5-hi-A12-code-format
D fill "कोड" 000000; D hidekeys; sleep 1; D tap "जाँचें" --last
must "वह कोड ग़लत है या पुराना हो गया है" 15 "Hindi: a wrong code is refused"
must "4 कोशिशें बाकी" 5 "Hindi: tries left"
cap J5-hi-A12-wrong
for i in 2 3 4 5; do D fill "कोड" 22222$i; D hidekeys; sleep 1; D tap "जाँचें" --last; sleep 3; done
must "बहुत ग़लत कोड डाले गए" 10 "Hindi: five wrong codes lock the screen"
cap J5-hi-A12-locked

fi
if want J7; then
echo "== J7 Hindi: the rate-limited line, and a code that expires after five minutes =="
fresh; hi_on
must "शुरू करें" 10 "the welcome screen is in Hindi"
D tap "शुरू करें"; D tap "फ़ोन से"; D tap "वन-टाइम कोड से"
D fill-phone "फ़ोन नंबर" 6; D hidekeys; sleep 1; D tap "मुझे कोड भेजें" --last
# no wait for A-12 here: it would run past the 60 s window; the rate-limited line below proves the first code was sent
sleep 6; D tapxy 130 232; must "मुझे कोड भेजें" 20 "Hindi: back to the form (blind tap on Back, A-12 is counting down)"
D tap "मुझे कोड भेजें" --last
must "बहुत ज़्यादा कोशिशें हुईं" 15 "Hindi: a second request inside the 60 seconds shows the rate-limited line"
D blank "फ़ोन नंबर"; D hidekeys; sleep 1
cap J7-hi-rate-limited
D fill-phone "फ़ोन नंबर" 6; D hidekeys; sleep 1
age 6
D tap "मुझे कोड भेजें" --last; must "अपना कोड डालें" 75 "Hindi: after the wait a new code is sent"
sleep 310
must "इस कोड का समय पूरा हो गया" 15 "Hindi: after five minutes the app says the code expired"
cap J7-hi-expired

fi
if want J8; then
echo "== J8 Hindi: phone and password, an unverified phone is told to verify, a wrong password =="
fresh; hi_on
D tap "शुरू करें"; D tap "फ़ोन से"
D fill-phone "फ़ोन नंबर" 7; D hidekeys; D fill "पासवर्ड" "a long journey phrase 1"; D hidekeys; sleep 1; D tap "खाता बनाएँ" --last
must "अपना कोड डालें" 75 "Hindi: phone and password sign-up opens the code screen"
fresh; hi_on; age 7
D tap "मेरे पास पहले से खाता है"; D tap "फ़ोन से"
D fill-phone "फ़ोन नंबर" 7; D hidekeys; D fill "पासवर्ड" "a long journey phrase 1"; D hidekeys; sleep 1; D tap "लॉग इन करें" --last
must "पहले अपना फ़ोन पक्का करें" 75 "Hindi: an unverified phone that logs in by password is told to verify and is sent a code"
cap J8-hi-phone-not-verified
D fill-code "कोड"; D hidekeys; sleep 1; D tap "जाँचें" --last
must "पहले कुछ बातें" 25 "Hindi: the code confirms the phone and signs in"
fresh; hi_on
D tap "मेरे पास पहले से खाता है"; D tap "फ़ोन से"
D fill-phone "फ़ोन नंबर" 7; D hidekeys; D fill "पासवर्ड" "a wrong phrase for sure 9"; D hidekeys; sleep 1; D tap "लॉग इन करें" --last
must "वह नंबर और पासवर्ड मेल नहीं खाते" 15 "Hindi: a wrong password is worded for a number"
D blank "फ़ोन नंबर"; D hidekeys; sleep 1
cap J8-hi-wrong-password

fi
if want J6; then
echo "== J6 the app ends a code after five minutes =="
fresh
D tap "Get started"; D tap "Use phone"; D tap "Use a one-time code"
D fill-phone "Phone number" 5; D hidekeys; sleep 1; D tap "Send me a code" --last
must "Enter your code" 75 "a code is sent to the fifth number"
sleep 310
must "This code has expired. Send a new one." 15 "after five minutes the app says the code expired"
cap J6-A12-expired
D tap "Send a new code" --last; must "A new code is on its way" 75 "a new code replaces the expired one"
fi
if want J9; then
echo "== J9 phone sign-in switched off in Auth, in English and Hindi (a disposable copy of the replay with [auth.sms.twilio] enabled = false) =="
# The committed config is never touched: the replay is stopped, a fresh copy is created, its own config.toml is edited, and it is
# started on the same 607xx ports, so the same APK reaches it. It is stopped again at the end (and on any exit). Always the last journey.
REPO=$(cd $HERE/../../../.. && pwd)
OFF=$(mktemp -d /private/tmp/g13-off.XXXXXX)
off_cleanup() { node $REPO/scripts/backend/replay-g13.mjs stop $OFF >/dev/null 2>&1; rm -rf $OFF; }
trap off_cleanup EXIT
node $REPO/scripts/backend/replay-g13.mjs stop $REPLAY >/dev/null 2>&1
node $REPO/scripts/backend/replay-g13.mjs create $OFF >/dev/null
perl -0pi -e 's/(\[auth\.sms\.twilio\]\s*\nenabled = )true/${1}false/' $OFF/supabase/config.toml
grep -A1 '^\[auth.sms.twilio\]' $OFF/supabase/config.toml | grep -q 'enabled = false' && pass "the disposable copy has the placeholder provider switched off" || fail "the disposable copy has the placeholder provider switched off"
node $REPO/scripts/backend/replay-g13.mjs start $OFF >/dev/null 2>&1 && pass "the disposable copy started on the 607xx ports" || fail "the disposable copy started on the 607xx ports"
fresh
D tap "Get started"; D tap "Use phone"; D tap "Use a one-time code"
D fill-phone "Phone number" 8; D hidekeys; sleep 1; D tap "Send me a code" --last
must "Phone sign-in is not available right now. Use email instead." 30 "English: phone sign-in switched off in Auth is said in words"
D blank "Phone number"; D hidekeys; sleep 1
cap J9-phone-off
fresh; hi_on
D tap "शुरू करें"; D tap "फ़ोन से"; D tap "वन-टाइम कोड से"
D fill-phone "फ़ोन नंबर" 8; D hidekeys; sleep 1; D tap "मुझे कोड भेजें" --last
must "फ़ोन से साइन-इन अभी उपलब्ध नहीं है। ईमेल इस्तेमाल करें।" 30 "Hindi: phone sign-in switched off in Auth is said in words"
D blank "फ़ोन नंबर"; D hidekeys; sleep 1
cap J9-hi-phone-off
off_cleanup
trap - EXIT

fi
want J9 || wipe
echo "== done: $FAILS failure(s) =="
exit $FAILS
