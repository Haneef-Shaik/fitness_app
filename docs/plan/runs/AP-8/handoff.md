# Handoff — AP-8 · Home-screen widgets        attempt 2 · plan/ap-8-home-widgets · code at 47d32be1

**Outcome claimed.** Android home screen shows today's workout and protein, redraws after a committed set or meal and
never presents an earlier day as today; the lock-screen choice and the widget's deep links work; the iOS widget is
written and tested on the Mac but has never run.

**Attempt 2.** Attempt 1 passed both boxes and failed `docs/23` §9 rule 4: the iOS layout had literal font sizes. The
layout now takes every size from `props.sizes`, filled from `typeScale` in `ios/timeline.ts` (the extension cannot
import the theme). Only `ios/FitLogWidget.tsx`, `ios/timeline.ts` and `ios.test.ts` changed in code; no Android code, and
the phone was not used, so the device evidence is attempt 1's.

| iOS line | Was | Now (role) |
|----------|-----|------------|
| notice title | 17 | 16 `titleMedium` |
| notice hint, workout detail | 12 | 12 `bodySmall` |
| stale time, status and protein labels | 11 | 11 `labelSmall` |
| protein note, date stamp | 10 | 11 `labelSmall` (the scale has nothing smaller) |
| workout name, home / lock | 19 / 15 | 16 `titleMedium` / 14 `titleSmall` |
| protein figure, home / lock | 24 / 15 | 22 `numberSmall` / 16 `numberXS` |

Why these roles: the protein figure takes `numberSmall` (22), a figures role as on Android, not `headlineSmall` (24),
which is a words role. 19 and 15 each sat halfway between two title roles; the workout name takes the smaller one at
home (16) and on the lock screen (14) so that a one-line name is cut less. How it fits is unproven until OW-17.

**Rebased onto `main` 1fadee70** (old head 46b82698; the commit hashes above and below are from before it). Conflicts in
`app/_layout.tsx`, `root-shell.test.tsx` and `root-layout-gate.test.tsx` kept both sides. AP-6's
`offline-cache-inventory.test.ts` then failed until `features/widgets/store.ts` was listed (an S3 edit to another
goal's test file; one entry added). After that, at 4ccd11e4: `pnpm check` exit 0, 396 suites, 7048 tests; statements
91.69%, branches 87.99%, functions 87.01%, lines 93.14%. The native export passed on the same tree.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Android widgets refresh after a committed set or meal and never show stale figures as live (device recording); the iOS widget proof is OW-17 | yes | [device.md](../../../evidence/AP-8/device.md): `set.webp` (1 set, then 2 sets), `meal.webp` (32 g, then 77 g), `midnight.png` (after the member's midnight: the old date and "As of", then "A new day" with no figure, app process started by Android). Tests: `upkeep.test.tsx`, `view.test.ts` "stale figures", `android-widgets.test.tsx` "shows no figure from the day before" and "drops yesterday's figures when Android redraws after midnight" |
| The lock-screen privacy choice and the deep links work (tests) | yes | `view.test.ts` "lock screen privacy"; `android-widgets.test.tsx` "lock widget" and "draws the lock widget private by default, with the app closed too"; `settings-screen.test.tsx` (starts off, per account, saved, save failure); `links.test.ts` (signed in, offline, signed out then back); `ios.test.ts` "keeps the lock screen private until chosen". Taps also run on the phone (`taps.webp`) |

All tests are under `apps/mobile/src/features/widgets/__tests__/`.

**Read box 1 with this limit.** With the app closed, the day before stays on screen until Android's next half-hourly
alarm. In the run that was about 8 minutes; the alarm's window allows up to about 52. It is dated "Wed 23 Dec, As of
11:46 pm" throughout, which is why I count it as not shown "as live". An exact midnight redraw needs an alarm the
widget library does not offer. The date and "As of" were seen on the phone at about 146 dp and 185 dp high; at the
declared 110 dp minimum only a test of the drawn tree covers them.

**Read box 2 with this.** On this phone the first tap on a newly added widget opens nothing: the library redraws it at
its true size and drops that tap. Taps 2 to 6, each with the app's process killed, all opened the app. See the open
finding below and [device.md](../../../evidence/AP-8/device.md).

## Acceptance evidence

`status.mjs show AP-8` lists no ledger row. No row written.

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` at `47d32be1` | exit 0; 386 suites, 6866 tests; statements 91.4%, branches 87.57%, functions 86.59%, lines 92.85%; `plan.json and board.html match GOALS.md` |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` at `47d32be1` | exit 0, `Exported: .expo/export-native` |
| Android release build | `node scripts/journeys/build-apk.mjs` at `c3ba4dce` | `BUILD SUCCESSFUL`; installed and driven on the phone |
| iOS project | `expo prebuild --platform ios --no-install --clean` at `f98ae3ec` | `ExpoWidgetsTarget` with `FitLogWidget.swift` (small, medium, accessory rectangular), app group `group.com.fitlog.app`. Not compiled: no Xcode here |
| Backend | not run | nothing under `supabase/`, `packages/domain/` or `scripts/backend/` changed. Under `src/data/` the only change is one entry in a Jest inventory test, which runs in `pnpm check`; no runtime data code and no SQL, so no contract or migration |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| MS-3 | Done | yes (`status.mjs show AP-8`) |
| QA-11 journeys harness | release APK under `com.fitlog.app.journeys`, fault proxy, seeding on a disposable replay | yes, run as `fitlog_ap8_replay` on ports 628xx; stopped afterwards |
| Route gate (`shell/deep-link`) | tab routes allow offline and signed-out return | yes (`links.test.ts`) |

## Mutation checks

42 guards broken and caught (eight of them added in attempt 2, for the type sizes); the table with each break and failing test is in
[mutations.md](../../../evidence/AP-8/mutations.md) (41 rows), plus the lock row: restoring `space-between` in
`LockWidget.tsx` failed `lets only the name give way to a long name, never the figure`.

## Review findings left open

`code-reviewer` (twice), `security-reviewer` and `tdd-guide` ran on Sonnet in attempt 1. On attempt 2's diff
`code-reviewer` and `tdd-guide` ran: no critical or high finding. `security-reviewer` was not rerun, because the diff
adds only constant numbers to the widget's props. Every critical and high finding is fixed.

- low · `ios/FitLogWidget.tsx` · `weight: 'bold'` and `design: 'rounded'` are still written in the layout, and it draws in
  the system face rather than the theme's fonts. Only the sizes come from the theme.
- low · `eslint.config.js` · the design guard matches `fontSize` keys, not the `size` that SwiftUI's `font()` takes. The
  widget's tests cover this file; lint was not changed (not this goal's to change).
- low · `ios.test.ts` · a fallback written around a size (`props.sizes.label ?? 10`) and reading `props.sizes` above the
  nothing-published guard would not fail a test.

- medium · `react-native-android-widget` `RNWidgetProvider.onReceive` · the first tap after the widget is added is
  dropped on a launcher that reports the wrong size (seen on the OnePlus), and can be again after a configuration
  change. It is the library's deliberate guard against mismatched touch areas. Left: changing it means patching the
  library's Java, and it costs one tap. Worth an upstream report.
- low · `android/HomeWidget.tsx` `ringSize` · assumes the normal font size; at about 1.3x system text and a short
  widget the lines under the ring can clip.
- low · `WidgetUpkeep.tsx` · an identical update arriving while a failing write is pending is skipped until the next
  change or app switch.
- low · `android/HomeWidget.tsx` `ProteinPanel` · longer than 50 lines.
- low · `features/auth/session-actions.ts` `forgetAccount` · does not clear the widget itself; it relies on
  `SIGNED_OUT` and on the signed-out screens mounting.
- low · `task-handler.ts` · draws the stored copy without asking who is signed in; an account disabled remotely while
  the app is closed keeps today's figures until the app opens or the day ends.
- low · `ios/timeline.ts` · WidgetKit keeps the timeline in app-group `UserDefaults`, not the keychain (needed for a
  widget; noted in the code).
- low · `react-native-android-widget` · exports an image provider with no permission; names are random 256-bit and it
  lists nothing.
- low · `publisher.ts` · on Android a failed native draw is swallowed by the library, so a clear cannot see it.
- low · `use-widget-lock.ts` · the per-account yes/no preference stays after account deletion (no figure in it).
- low · tests · write-then-notify is proven for sets in the store's tests, not for meals there (the widget side tests
  both).

## Left undone, and why

- **iOS on a device:** OW-17. Check there that small and medium sizes redact in Today View and StandBy with the
  choice off, and that the layout fits, including the lock rectangle with the sizes above.
- **Lock-screen widget on a device:** the phone is Android 14, which has none.
- **Dark theme, Hindi, account deletion and account switching on the launcher:** tests only.
- **Widget picker preview image:** none provided; the picker shows the app icon.
- **Hindi copy:** unreviewed (OW-13).

## Found for other goals

- `apps/mobile/src/features/today/use-local-today.ts` throws on the eve of a day with no midnight (Cairo, 23 April 2026;
  Santiago, 5 September 2026): `instantAtLocalTime(addDays(date, 1), zone, 0, 0)`. It is on `main` today through the
  Today screen. `localDayRange(date, zone).end` handles it (as `ios/timeline.ts` now does).
- The generated Android release manifest declares `SYSTEM_ALERT_WINDOW` (Expo's template, not added by this goal).
  Worth a `blockedPermissions` entry in a release-hardening goal.

## Requests for other lanes' files

These edits are **in the diff**, because the box cannot work without them. Please judge them at integration.

| File | Lane | Edit and why |
|------|------|--------------|
| `features/settings/SettingsScreen.tsx` | S5 | one row opening the widget settings (the privacy choice needs a way in) |
| `data/__tests__/offline-cache-inventory.test.ts` | AP-6 (added after the rebase) | one entry for `features/widgets/store.ts`: AP-6's guard requires every file that writes to the device to be listed |
| `features/settings/account-device.ts` and its test | S5 | account deletion clears the widget |
| `lib/i18n/en.ts`, `hi.ts`, new `widget-copy.ts` | S4 | the new strings, spread in with one line each |
| `app.config.ts`, `lib/__tests__/app-config.test.ts` | not listed in §5 | the two widget plugins |
| `docs/architecture/004-minimum-os-and-native-versions.md` | not listed | regenerated version table (its test requires it) |
| `apps/mobile/package.json`, `pnpm-lock.yaml` | shared | `react-native-android-widget`, `expo-widgets`, `@expo/ui` declared, `main` is now `index.js`, `expo-widgets` left out of Android autolinking |

Inside S3: `app/_layout.tsx`, `shell/routes.ts`, `features/auth/AuthFlow.tsx`, the new `features/widgets/`,
`app/widgets.tsx` and `index.js`.

## Decisions forced (for the tracker decision log)

1. Widgets come from two MIT libraries: `react-native-android-widget` 0.26.1 (Android) and `expo-widgets` 57 (iOS).
   No openGym code.
2. Android has two widgets: the home one is declared `not_keyguard`; a separate "lock screen" one follows the member's
   choice, per account, hidden by default. `not_keyguard` is a declaration, not a guarantee: the security review
   believes it arrived with API 36 and did not confirm which versions or makers honour it, and no lock-screen widget
   host was available to try. On iOS the accessory size follows the choice and the home sizes are marked
   for redaction while it is off.
3. The widget is drawn from a one-day summary in the keystore-backed store, not from the encrypted member store, which
   cannot be opened with the app closed.
4. The app entry is `apps/mobile/index.js`, so Android can redraw a widget with no screen mounted.
5. Freshness: every figure carries its date and time; once the member's date moves on, no figure is drawn. Android
   redraws on its half-hourly alarm; no exact-alarm permission was added.
6. A partial protein total is drawn as a floor ("≥42 g") with no ring.

## Traps hit

- `adb shell screenrecord` segfaults on the OnePlus CPH2381; recordings are `screencap` loops.
- The widget library turns `flex` into an Android weight over the space left after content, and `space-between` into
  one more weighted child. Give panels explicit widths.
- `expo prebuild` rewrites `apps/mobile/package.json`; restore it.
- Under coverage, a serialized `'widget'` function carries `cov_*` counters; the iOS layout test stubs them.
- `am kill` does nothing while the process is not yet cached; check `pidof` before calling a tap "cold".
- Jest resolves `platform.ts` imports to `platform.ios.ts`; test the Android file by name.
- With a hoisted linker, config plugin font paths are `../../node_modules/...`.
