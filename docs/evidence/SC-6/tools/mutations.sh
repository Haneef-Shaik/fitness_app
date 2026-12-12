#!/bin/zsh
# SC-6 evidence: mutation checks on the settings guards. Each mutation breaks one guard in the source, runs the test file
# that should catch it, and restores the file from a copy. A mutation "is caught" when that test run fails.
# usage (from the repository root): zsh docs/evidence/SC-6/tools/mutations.sh > docs/evidence/SC-6/mutations/guards.txt
set -u
REPO=$(cd "$(dirname "$0")/../../../.." && pwd)
S=$REPO/apps/mobile/src/features/settings
T=src/features/settings/__tests__
TMP=$(mktemp -d)
CAUGHT=0 MISSED=0
CURRENT=''
restore() { [[ -n $CURRENT ]] && cp $TMP/orig $CURRENT; }
trap 'restore; rm -rf $TMP' EXIT INT TERM
echo "SC-6 guard mutations, $(date -u +%Y-%m-%dT%H:%MZ), commit $(git -C $REPO rev-parse --short HEAD)"
# mutate <name> <file> <perl substitution> <test file>
mutate() {
  local name=$1 file=$2 expr=$3 test=$4
  cp $file $TMP/orig; CURRENT=$file
  perl -0pi -e "$expr" $file
  if cmp -s $file $TMP/orig; then
    echo "NOT APPLIED  $name (the pattern did not match; fix the script)"; MISSED=$((MISSED + 1)); return
  fi
  if (cd $REPO/apps/mobile && pnpm exec jest $test >$TMP/out 2>&1); then
    echo "MISSED       $name ($test still passes)"; MISSED=$((MISSED + 1))
  elif grep -q 'Test suite failed to run' $TMP/out; then
    echo "INVALID      $name (the suite did not run)"; MISSED=$((MISSED + 1))
  else
    echo "caught       $name: $(grep -E '^Tests:' $TMP/out | tail -1)"
    grep -E '✕' $TMP/out | head -3 | sed 's/^/               /'
    CAUGHT=$((CAUGHT + 1))
  fi
  cp $TMP/orig $file; CURRENT=''
}

mutate 'L9: the device notifier lists every scheduled item, not only workout reminders' \
  $S/device-notifier.ts 's/if \(kind !== WORKOUT_REMINDER \|\| /if (/' $T/device-notifier.test.ts
mutate 'L9: the device notifier accepts an item without a string time' \
  $S/device-notifier.ts "s/ \|\| typeof at !== 'string'\) return null;/) return null;/" $T/device-notifier.test.ts
mutate 'K-07b: deletion is ready without the typed word' \
  $S/DeleteAccountScreen.tsx 's/const ready = typed === word && /const ready = /' $T/delete-account-screen.test.tsx
mutate 'K-07b: deletion is ready while reauthentication is required' \
  $S/DeleteAccountScreen.tsx 's/ && !needsReauth && / && /' $T/delete-account-screen.test.tsx
mutate 'K-07b: deletion is ready for a sole gym owner' \
  $S/DeleteAccountScreen.tsx 's/ && !soleOwner;/;/' $T/delete-account-screen.test.tsx
mutate 'K-07b: the phone keeps the account data after the request' \
  $S/DeleteAccountScreen.tsx 's/await Promise\.allSettled\(\[store\.clear\(\), forgetAccountOnDevice\(profile\.id\)\]\);//' $T/delete-account-screen.test.tsx
mutate 'K-07b: a retry makes a new deletion operation id' \
  $S/DeleteAccountScreen.tsx 's/requestDeletion\(operationId\)/requestDeletion(Crypto.randomUUID())/' $T/delete-account-screen.test.tsx
mutate 'K-01: sign-out goes ahead with unsynced work' \
  $S/SettingsScreen.tsx 's/    if \(pending\) \{\n      setError\(t\(.signOutPending.\)\);\n      return;\n    \}\n//' $T/settings-screen.test.tsx
mutate 'Exports: a retry after a failure makes a new operation id' \
  $S/ExportsScreen.tsx 's/requestExport\(operationId\)/requestExport(Crypto.randomUUID())/' $T/data-privacy-screens.test.tsx
mutate 'Exports: the operation id is not renewed after a success' \
  $S/ExportsScreen.tsx 's/      setOperationId\(Crypto\.randomUUID\(\)\);\n//' $T/data-privacy-screens.test.tsx
mutate 'Export bundle: any file name is accepted' \
  $S/export-bundle.ts 's/const SAFE_NAME = \/\^\[a-z0-9_\]\+\\\.json\$\/;/const SAFE_NAME = \/.\/;/' $T/export-bundle.test.ts
mutate 'K-06: reminders save with no day chosen' \
  $S/NotificationSettingsScreen.tsx 's/if \(draft\.reminders && draft\.days\.length === 0\)/if (false)/' $T/notification-settings-screen.test.tsx
mutate 'K-06: a bad reminder time is saved' \
  $S/NotificationSettingsScreen.tsx 's/if \(!reminderTimeSchema\.safeParse\(draft\.time\)\.success\)/if (false)/' $T/notification-settings-screen.test.tsx
mutate 'K-06: the permission primer shows with reminders off' \
  $S/NotificationSettingsScreen.tsx "s/\{draft\.reminders && primer\.phase === 'primer' &&/{primer.phase === 'primer' \&\&/" $T/notification-settings-screen.test.tsx
mutate 'K-06: the denied fallback (open settings) is not shown' \
  $S/NotificationSettingsScreen.tsx "s/primer\.phase === 'manual'/primer.phase === 'never'/" $T/notification-settings-screen.test.tsx
mutate 'K-03: an invalid time zone is saved' \
  $S/UnitsLanguageScreen.tsx 's/if \(!isTimeZone\(timezone\)\)/if (false)/' $T/units-language-screen.test.tsx
mutate 'K-02: a new password is sent without the strength check' \
  $S/AccountSecurityScreen.tsx 's/const problem = passwordProblem\(password\);/const problem = null;/' $T/account-security-screen.test.tsx
mutate 'Errors: a reauthentication failure is not told apart' \
  $S/account-api.ts "s/if \(code === '42501' && \/reauthenticat\/i\.test\(text\)\) return 'reauth';//" $T/account-api.test.ts
mutate 'Errors: an expired export is not told apart' \
  $S/account-api.ts "s/if \(code === 'PT410'\) return 'expired';//" $T/account-api.test.ts
mutate 'K-02: the password changes without the current password' \
  $S/AccountSecurityScreen.tsx 's/if \(!current \|\| !identity\.email\) \{/if (false) {/' $T/account-security-screen.test.tsx
mutate 'K-02: a revoke the server no longer knows is a failure' \
  $S/AccountSecurityScreen.tsx "s/if \(failureKind\(failure\) !== 'notFound'\) throw failure;/throw failure;/" $T/account-security-screen.test.tsx
mutate 'K-07b: a failed device clean-up is not reported' \
  $S/DeleteAccountScreen.tsx "s/cleared\.every\(\(result\) => result\.status === 'fulfilled'\)/true/" $T/delete-account-screen.test.tsx
mutate 'Export detail: a non-UUID id is fetched' \
  $S/ExportDetailScreen.tsx 's/UUID\.test\(/Boolean(/' $T/data-privacy-screens.test.tsx
mutate 'Export bundle: the zip stays on the phone after sharing' \
  $S/export-bundle.ts 's/await deps\.remove\(uri\)\.catch\(\(\) => undefined\);//' $T/export-bundle.test.ts
mutate 'Device forget: reminders are not cancelled' \
  $S/account-device.ts 's/    deps\.cancelReminders\(\),\n//' $T/account-device.test.ts
mutate 'Sign-out: reminders and export zips are left behind' \
  $S/SettingsScreen.tsx 's/await Promise\.allSettled\(\[cancelWorkoutReminders\(\), clearExportFiles\(\)\]\);//' $T/settings-screen.test.tsx
mutate 'Upkeep: a blocked plan is not retried' \
  $S/ReminderUpkeep.tsx "s/if \(outcome !== 'blocked'\) last\.current/last.current/" $T/reminder-upkeep.test.tsx
mutate 'K-06: a grant does not schedule the saved reminders' \
  $S/NotificationSettingsScreen.tsx 's/\.then\(\(\) => applyReminders\(prefs, timeZone\)\)//' $T/notification-settings-screen.test.tsx
mutate 'Exports list: a ready job past its expiry still opens' \
  $S/ExportsScreen.tsx 's/Date\.parse\(([^)]*)\) > now/true/' $T/data-privacy-screens.test.tsx
mutate 'RPC: rpc is called detached from the client (failed on the phone)' \
  $S/account-api.ts 's/=> call\.call\(backend, name, args\)/=> call(name, args)/' $T/account-api.test.ts
mutate 'RPC: Postgres microseconds reach Hermes uncut' \
  $S/account-api.ts 's/return hermesTimestamps\(await rpcRaw\(backend, name, args\)\);/return rpcRaw(backend, name, args);/' $T/account-api.test.ts
mutate 'RPC: the export file is cut for Hermes too (the member data changes)' \
  $S/account-api.ts "s/await rpcRaw\(backend, 'account_export_file_v1'/await rpc(backend, 'account_export_file_v1'/" $T/account-api.test.ts
mutate 'RPC: a client that throws on the call escapes as a raw error' \
  $S/account-api.ts 's/await Promise\.resolve\(\)\n\s*\.then\(\(\) => call\.call\(backend, name, args\)\)/await call.call(backend, name, args)/' $T/account-api.test.ts
mutate 'RPC: a short fraction is not padded to milliseconds' \
  $S/account-api.ts "s/\\.padEnd\\(3, '0'\\)//" $T/account-api.test.ts
mutate 'RPC: a short offset (+00, +0530) is left as Postgres wrote it' \
  $S/account-api.ts 's/const offset = hours \? /const offset = false ? /' $T/account-api.test.ts
mutate 'Sessions: an unreadable time escapes as a raw RangeError' \
  $S/account-api.ts 's/  if \(Number\.isNaN\(millis\)\) throw [^\n]*\n//' $T/account-api.test.ts
echo "caught $CAUGHT, missed or not applied $MISSED"
echo "source after the run: $(git -C $REPO diff --quiet -- apps/mobile/src && echo unchanged || echo CHANGED)"
