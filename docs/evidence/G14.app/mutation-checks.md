# G14.app mutation checks (attempt 2, 2 December 2026)

**Method.** `docs/evidence/G14.app/mutation/run-mutations.mjs` takes a JSON list of mutations
(`file`, exact `find` text, `replace` text, the Jest file to run). For each it checks the `find` text
occurs exactly once, writes the mutated file, runs `pnpm exec jest --runInBand --ci <test>` from
`apps/mobile`, records the Jest summary and every failing test (`✕`), and restores the original file in a
`finally` block. `git status` was clean after every run, so no mutation stayed on disk.

Reproduce: `cd apps/mobile && node ../../docs/evidence/G14.app/mutation/run-mutations.mjs . ../../docs/evidence/G14.app/mutation/<list>.json [id]`

Environment: macOS (Darwin 27.2), the repo's pinned toolchain, jest-expo preset, branch
`plan/g14.app-i18n-hindi-spine`. Unit and component tests only; no device or release build is involved in
these boxes.

Result: **every mutation was killed** (a named test failed). A surviving mutation would print
`NO FAILING TEST (mutation survived)`; none did.

## Run 1: guards inherited from attempt 1 (`mutation/inherited-guards.json`, 17 mutations)

Run on the adopted attempt-1 tree (merge `b91a34d`), before any attempt-2 change.

```
M01-parity-missing [src/lib/i18n/parity.ts] parity ignores keys missing from the translation
  exit=1 Tests:       1 failed, 6 passed, 7 total
  ✕ fails on a planted literal that only one catalog carries (2 ms)

M02-scan-jsx-text [scripts/copy-literal-scan.cjs] scan drops the JSX text rule
  exit=1 Tests:       4 failed, 22 passed, 26 total
  ✕ flags visible JSX text in either script and ignores separators (4 ms)
  ✕ has no user-facing literal beyond the shrink-only baseline (84 ms)
  ✕ fails on a planted literal in every screen directory (scratch copy only) (7 ms)
  ✕ passes a real screen as it is and fails it with one planted literal (3 ms)

M03-scan-skip-features [scripts/copy-literal-scan.cjs] scan skips src/features
  exit=1 Tests:       5 failed, 21 passed, 26 total
  ✕ has no user-facing literal beyond the shrink-only baseline (46 ms)
  ✕ covers every directory that holds a screen, including route groups (1 ms)
  ✕ fails on a planted literal in every screen directory (scratch copy only) (1 ms)
  ✕ passes a real screen as it is and fails it with one planted literal (2 ms)
  ✕ fails a real screen on a planted const, alert button or screen title, but not on a shadowed module const (1 ms)

M04-scan-skip-route-group [scripts/copy-literal-scan.cjs] scan skips the (member) route group
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ covers every directory that holds a screen, including route groups (1 ms)

M05-scan-skip-data [scripts/copy-literal-scan.cjs] scan skips src/data (MemberProvider renders screens)
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ covers every directory that holds a screen, including route groups (2 ms)

M06-baseline-kind [scripts/copy-literal-scan.cjs] baseline match ignores kind
  exit=1 Tests:       2 failed, 24 passed, 26 total
  ✕ rejects a kind swap, in the baseline and when matching findings (2 ms)
  ✕ rejects duplicate growth, including a duplicate swapped in for a removed entry

M07-baseline-stale [scripts/copy-literal-scan.cjs] stale baseline entries are not reported
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ rejects a kind swap, in the baseline and when matching findings (2 ms)

M08-baseline-subset [scripts/copy-literal-scan.cjs] baseline may gain entries not in the pinned original
  exit=1 Tests:       4 failed, 22 passed, 26 total
  ✕ rejects a new entry swapped in for a removed one, even at the same count (1 ms)
  ✕ rejects a kind swap, in the baseline and when matching findings (1 ms)
  ✕ rejects duplicate growth, including a duplicate swapped in for a removed entry
  ✕ rejects an unknown owner, G14.app as owner and a changed owner (1 ms)

M09-baseline-multiset [scripts/copy-literal-scan.cjs] baseline allowance never decrements (duplicates allowed)
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ rejects duplicate growth, including a duplicate swapped in for a removed entry (1 ms)

M10-baseline-forbidden-owner [scripts/copy-literal-scan.cjs] G14.app may own a baseline entry
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ rejects an unknown owner, G14.app as owner and a changed owner (2 ms)

M11-baseline-migrated [scripts/copy-literal-scan.cjs] migrated screens may hold baseline entries
  exit=1 Tests:       2 failed, 24 passed, 26 total
  ✕ rejects a new entry swapped in for a removed one, even at the same count (1 ms)
  ✕ rejects an entry in any screen G14.app migrated, whoever owns it

M12-scan-cycle-guard [scripts/copy-literal-scan.cjs] const following has no cycle guard
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ stops safely on cyclic and self-referencing consts (3 ms)

M13-scan-display-objects [scripts/copy-literal-scan.cjs] display-call object arguments are not read
  exit=1 Tests:       2 failed, 24 passed, 26 total
  ✕ reads display-call arrays and objects only at user-facing fields (2 ms)
  ✕ fails a real screen on a planted const, alert button or screen title, but not on a shadowed module const (2 ms)

M14-scan-setOptions [scripts/copy-literal-scan.cjs] setOptions is not a display call
  exit=1 Tests:       2 failed, 24 passed, 26 total
  ✕ reads display-call arrays and objects only at user-facing fields (2 ms)
  ✕ fails a real screen on a planted const, alert button or screen title, but not on a shadowed module const (3 ms)

M15-indian-grouping [src/lib/i18n/format.ts] thousands grouping instead of Indian lakh grouping
  exit=1 Tests:       7 failed, 16 passed, 23 total
  ✕ en groups digits the Indian way and keeps Latin digits (2 ms)
  ✕ hi groups digits the Indian way and keeps Latin digits (1 ms)
  ✕ agrees with the CLDR grouping the platform ships (8 ms)
  ✕ en shows ₹1,00,000 with Indian grouping
  ✕ hi shows ₹1,00,000 with Indian grouping (1 ms)
  ✕ agrees with CLDR currency formatting for INR
  ✕ formats counted nouns with grouped numbers

M16-hindi-plural [src/lib/i18n/plural-rules.ts] Hindi 'one' only for exactly 1
  exit=1 Tests:       2 failed, 21 passed, 23 total
  ✕ follows the CLDR one/other rules for English and Hindi (1 ms)
  ✕ formats counted nouns with grouped numbers

M17-hydration-race [src/lib/i18n/language-store.ts] hydration overwrites a choice made during the read
  exit=1 Tests:       1 failed, 10 passed, 11 total
  ✕ keeps a choice made while the old value is still being read (1 ms)
```

## Run 2: guards added in attempt 2 (`mutation/attempt-2-guards.json`, 13 mutations)

Run on `5fed2b6`. N08–N10 temporarily break other lanes' shipping code (ProfileScreen, MemberProvider) and
N12–N13 temporarily break migrations already on `main`, only to prove the box-3 tests can fail. The runner
restored each file; none of them is in this goal's diff.

```
N01-docs-rule [../../docs/23-MASTER-PLAN.md] docs/23 §9 rule 4 no longer states the catalog rule
  exit=1 Tests:       1 failed, 26 passed, 27 total
  ✕ is the guard docs/23 §9 names for the rule that every string on a screen goes through the catalog (1 ms)

N02-scan-skip-motion [scripts/copy-literal-scan.cjs] scan skips a directory not in the hard-coded list (src/motion)
  exit=1 Tests:       1 failed, 26 passed, 27 total
  ✕ covers every directory that holds a screen, including route groups (4 ms)

N03-progress-unit-in-number-face [src/features/progress/ProgressScreen.tsx] Progress draws the Hindi unit in the number face again (M1)
  exit=1 Tests:       1 failed, 2 passed, 3 total
  ✕ Progress shows body weight as a number with its Hindi unit in a Devanagari font (10 ms)

N04-today-pieces [src/features/today/TodayScreen.tsx] Today assembles the weekly count from pieces again (M2)
  exit=1 Tests:       1 failed, 2 passed, 3 total
  ✕ Today shows the weekly count as one catalog phrase and draws Devanagari in a Devanagari font (83 ms)

N05-plural-raw-count [src/lib/i18n/format.ts] plural form chosen from the raw count (L1)
  exit=1 Tests:       1 failed, 23 passed, 24 total
  ✕ chooses the plural form from the number it shows, not the raw count

N06-unsupported-throws [src/lib/i18n/locale.ts] setCurrentLocale throws on an unsupported value (L2)
  exit=1 Tests:       1 failed, 12 passed, 13 total
  ✕ follows the device when the account holds a language the catalog does not have (review L2) (5 ms)

N07-device-not-cached [src/lib/i18n/locale.ts] device language recomputed on every lookup (L3)
  exit=1 Tests:       1 failed, 12 passed, 13 total
  ✕ reads the device language once, not on every lookup (review L3) (1 ms)

N08-profile-write-drops-locale [src/features/settings/ProfileScreen.tsx] profile screen stops writing profiles.locale
  exit=1 Tests:       1 failed, 5 passed, 6 total
  ✕ is written through the profile contract and kept on the device, then restored offline after a relaunch (201 ms)

N09-profile-screen-no-apply [src/features/settings/ProfileScreen.tsx] profile screen saves but never applies the language
  exit=1 Tests:       1 failed, 5 passed, 6 total
  ✕ is written through the profile contract and kept on the device, then restored offline after a relaunch (1119 ms)

N10-provider-ignores-profile-locale [src/data/MemberProvider.tsx] MemberProvider ignores the profile (or cached profile) language
  exit=1 Tests:       2 failed, 4 passed, 6 total
  ✕ is written through the profile contract and kept on the device, then restored offline after a relaunch (1114 ms)
  ✕ applies the account language when the profile loads, so the account is the source of truth (1005 ms)

N11-store-no-mirror [src/lib/i18n/language-store.ts] device store no longer mirrors language changes made elsewhere
  exit=1 Tests:       2 failed, 4 passed, 6 total
  ✕ is written through the profile contract and kept on the device, then restored offline after a relaunch (104 ms)
  ✕ applies the account language when the profile loads, so the account is the source of truth (1 ms)

N12-contract-locale-set [../../supabase/migrations/20261017161031_member_core.sql] profiles.locale allows a language the catalog lacks
  exit=1 Tests:       1 failed, 5 passed, 6 total
  ✕ constrains profiles.locale to exactly the languages the catalog ships (4 ms)

N13-contract-grant [../../supabase/migrations/20261017162313_explicit_api_grants.sql] members lose the update grant on profiles.locale
  exit=1 Tests:       1 failed, 5 passed, 6 total
  ✕ lets a member update their own locale column, and onboarding validates the same set (2 ms)
```

## Run 3: tests added after self-review (`mutation/attempt-2-gaps.json`, 6 mutations)

Run on `bc5a5e2`.

```
R01-device-always-english [src/lib/i18n/locale.ts] device language ignored: always English
  exit=1 Tests:       1 failed, 14 passed, 15 total
  ✕ opens in Hindi on a Hindi device when nothing has been chosen (PRD §5.3) (2 ms)

R02-hydration-overwrites-profile [src/lib/i18n/language-store.ts] a device read finishing late overwrites a profile language applied meanwhile
  exit=1 Tests:       2 failed, 13 passed, 15 total
  ✕ keeps a choice made while the old value is still being read (2 ms)
  ✕ keeps a profile language applied elsewhere while the device value is still being read

R03-device-choice-beats-account [src/lib/i18n/language-store.ts] an older device choice is kept over the account language (D-G14-5 broken)
  exit=1 Tests:       2 failed, 7 passed, 9 total
  ✕ mirrors the language saved on the profile screen and restores it signed out (8 ms)
  ✕ lets the account language override an older device choice (D-G14-5) (2 ms)

R04-scan-drops-layout-files [scripts/copy-literal-scan.cjs] scan silently skips _layout files while every directory still has other files
  exit=1 Tests:       1 failed, 26 passed, 27 total
  ✕ covers every directory that holds a screen, including route groups (5 ms)

R05-measure-nan [src/lib/i18n/format.ts] a non-finite measure throws during render instead of showing a dash
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ shows a dash, never a crash or NaN, for a measure that is missing or not a finite number

R06-minimum-above-default-maximum [src/lib/i18n/format.ts] a requested minimum above 2 throws instead of raising the maximum
  exit=1 Tests:       1 failed, 25 passed, 26 total
  ✕ raises the default maximum to a requested minimum, as Intl does (1 ms)
```

## Run 4: the LanguageProvider mount and onboarding locale (`mutation/attempt-2-mount.json`, 4 mutations)

`root-language.test.tsx` was written before the change. RED on `ec2731c`, before the mount and the
onboarding fix (the third test is a control that passes either way):

```
✕ signs a Hindi device up in Hindi and keeps Hindi on the device (130 ms)
    ✕ opens signed out in the language saved on the device, over the device language (1007 ms)
    ✓ opens signed out in the device language when nothing is saved (3 ms)
    Expected: "hi"
    Received: "en"
    Unable to find an element with text: Train. Eat.
Tests:       2 failed, 1 passed, 3 total
```

GREEN on `647da88`. Mutations run on `647da88`:

```
S01-onboarding-sends-english [src/features/auth/OnboardingScreen.tsx] onboarding sends 'en' whatever the device language
  exit=1 Tests:       1 failed, 2 passed, 3 total
  ✕ signs a Hindi device up in Hindi and keeps Hindi on the device (132 ms)

S02-provider-unmounted [src/app/_layout.tsx] LanguageProvider removed from the root layout
  exit=1 Tests:       2 failed, 1 passed, 3 total
  ✕ signs a Hindi device up in Hindi and keeps Hindi on the device (1145 ms)
  ✕ opens signed out in the language saved on the device, over the device language (1007 ms)

S03-provider-inside-member [src/app/_layout.tsx] LanguageProvider moved inside MemberProvider, so the signed-out screens and the profile load sit outside it
  exit=1 Tests:       2 failed, 1 passed, 3 total
  ✕ signs a Hindi device up in Hindi and keeps Hindi on the device (1103 ms)
  ✕ opens signed out in the language saved on the device, over the device language (1009 ms)

S04-store-ignores-saved [src/lib/i18n/language-store.ts] the saved device language is read but never applied
  exit=1 Tests:       1 failed, 2 passed, 3 total
  ✕ opens signed out in the language saved on the device, over the device language (1012 ms)
```

A first attempt at run 4 used malformed S02/S03 specs: S02 broke the file's syntax (`Tests: 0 total`)
and S03 nested a second provider rather than moving it. Those results were discarded, the specs were
corrected to the ones committed, and the run above is the corrected one.

## Totals

40 mutations across four runs; 40 killed, 0 survived.
