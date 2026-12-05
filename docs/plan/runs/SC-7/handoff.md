# Handoff — SC-7 · System states        attempt 1 · plan/sc-7-system-states · last code commit bb680dc (the APK was built from it; only documentation commits follow)

**Outcome claimed.** The eleven system states exist once each in `apps/mobile/src/states/` (and the kit's `StatePanel` and `Banner` they build on), each with tests, the permission primer follows its once-only rule under test, and every state is captured in both themes on an Android release build. Adopted so far by the Sync screen and the not-found route; the other real screens do not use them yet (see Left undone).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Each state component has tests, including cached content kept with "Last updated" and a support reference without stack traces | yes | `pnpm --filter @fitlog/mobile exec jest src/states src/ui/__tests__/state-panel` passes (part of `pnpm check`: 75 suites, 1845 tests). Per state: `error-state.test.tsx` (L-03), `cached-content.test.tsx` (L-02a), `not-found-and-session.test.tsx` (L-04, L-05), `permission-primer-store.test.ts` and `permission-gate.test.tsx` (L-06), `conflict-and-maintenance.test.tsx` (L-07, L-08), `sync-centre.test.tsx` and `sync-screen.test.tsx` (L-02b), `states-gallery.test.tsx` (all), and DS-4's `state-panel.test.tsx` for empty, filtered empty, loading. **Cached content:** `CachedContent` keeps both rows, adds the offline or refresh-failed banner above them with `Last updated <time in the account zone>`, never shows a progress bar in place of the rows, says only "Showing saved data." when the time is unknown or unreadable (`keeps the saved rows and says when they were last updated, offline`, `keeps the saved rows after a failed refresh`, `keeps the rows beside a refresh bar and never swaps them for a spinner`, `never claims a time it does not have`, `does not crash or print "Invalid Date"`, `shows the time on the account's own day, a day apart in two zones`). **Support reference:** `supportReference(id)` is `FL-` plus 8 hex digits of a hash of an opaque id; tests give it a secret and a stack as input and assert they are absent (`never repeats its input`), and `ErrorState` is handed an `Error` whose message is SQL with a token and whose stack is real and asserts neither is drawn (`shows no stack trace and no raw error message`); `SyncCentre` never draws `item.error` (`shows a rejected change as needing attention with a support reference, not the server's words`, also through `SyncScreen`). `ErrorState` title and body are `CopyKey`s, so an error message cannot be passed by mistake. |
| A permission primer appears once before the native prompt and never again after denial (test) | yes | `permission-primer-store.test.ts` (18 tests) and `permission-gate.test.tsx` (14 tests). Gate level: `shows the primer before anything else ... and no native prompt yet`, `asks the system only after Continue`, `after a denial shows the manual alternative, and never the primer again, even after a remount` (same storage, new mount, system fake would grant: no primer, `request` not called, content hidden), the same for `camera` and `photos`, `asks the system once when Continue is pressed twice`, `asks the system once even when the caller builds its gateway inline on every render`. Store level: denied and blocked both persist; "Not now" persists; a saved `prompting` (died during the system prompt) counts as answered; an unreadable saved choice or a throwing permission module goes to the manual alternative, never the primer; an OS grant always wins. Only one word per permission is stored (`stores only the choice, nothing about the member`). |
| Every state is captured in both themes in `docs/evidence/SC-7/` | yes, with limits | `docs/evidence/SC-7/README.md`: release APK (`assembleRelease`, `NODE_ENV=production`, `EXPO_PUBLIC_KIT_GALLERY=states`, JDK 17), SHA-256 `4507be91...19e5`, built from `bb680dc`, emulator `fitlog-test` (Android 14, 1080 x 2400) on `emulator-5554`; `captures/states-{dark,light}-p01..p11.png` plus the `uiautomator` dump of each page; `capture-run.txt` shows night mode yes then no, 11 pages per theme, 0 ANR events. The README maps each of L-01a, L-01b, loading, L-02a, L-02b, L-03, L-04, L-05, L-06 (before and after a denial), L-07 and L-08 to its pages. Limits (README): emulator, 100% text, English, fake data in a gallery, not compared with the Figma frames, no real native permission module. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC31 (M) Denied permissions, push off, large text, Reduce Motion and screen reader keep member flows usable | Jest, and Android release build on emulator `fitlog-test`, 5 Dec 2026 | partial contribution only: denied-permission path proved (above); Reduce Motion for the loading bar and banners and 200% text proved in the kit tests (DS-4); no TalkBack or real push run | the tests above and `docs/evidence/SC-7/` | no: *Proved by* is SC-6, SC-7, QA-3, QA-4, so SC-7 is not the last prover |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` (coverage ratchet, touched-format, typecheck, lint, test, plan build check) | exit 0, re-run on head `c77ea17` after the documentation commits. `Test Suites: 75 passed, 75 total`, `Tests: 1845 passed, 1845 total`. Coverage 54.17% statements, 51.39% branches, 69.89% lines against floors of 36.19 / 31.17 / 49.96; the thresholds file is unchanged |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 on the final head; Android and iOS `.hbc` produced |
| Gallery absent from a normal bundle | `LC_ALL=C grep -a -c 'new row violates' <hbc>` (a string only `StatesGallery.tsx` holds) | normal Android 0, normal iOS 0; positive control with `EXPO_PUBLIC_KIT_GALLERY=states` Android 1 |
| Backend | `pnpm backend:test` | not run: nothing under `supabase/`, `packages/domain/`, `scripts/backend/` or `apps/mobile/src/data/` changed, and I did not start any local stack (MB-5 uses the backend) |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| DS-4 | `StatePanel` covers loading, empty, filtered empty, error, unauthorized with a heading, words, own icon, and an announced error | yes; read the code and its tests, reused. I added two optional props (`icon`, `announce`) and tests for them, and let `testID`, `actionLabel`, `onAction` accept an explicit `undefined` (`exactOptionalPropertyTypes`) |
| DS-4 | `Banner` has offline, warning and error kinds that announce assertively for warning and error | yes; `CachedContent` and `MaintenanceBanner` build on it |
| DS-4 | The kit test harness (`renderKit`, both schemes, 200% text, Reduce Motion) and the gallery gate with `cacheVersion` keyed on the flag | yes; reused, and extended the gate with the value `states` (`root-layout-gate.test.tsx`) |
| DS-4 | Android release capture method on `fitlog-test` | yes; script adapted and every adb call now names `-s emulator-5554`. JDK 17 was at `/opt/homebrew/opt/openjdk@17`, not on the PATH |
| DS-5 | shell and navigation, `shellScreenLayout` | not relied on; the gallery build replaces the whole app tree, so no shell, member or network call runs |

## Mutation checks
Full list with the failing test names in `docs/evidence/SC-7/mutation-checks.txt` (13 breaks). Highlights:
- Error shows `error.message` instead of mapped copy → `shows no stack trace and no raw error message` and `uses the error only to choose...` fail.
- `CachedContent` drops its children when stale → 5 tests fail.
- Primer ignores the saved choice → 6 fail, including the gate's `never the primer again, even after a remount`.
- `accept()` without a primer on screen → 3 fail. A denial saved as granted → `stores only the choice` fails.
- Keep-server also runs review → `runs only the one pressed` failed only after I strengthened it (the first version passed the mutation); conflict auto-resolving after a timer → `resolves nothing by itself` fails.
- Sync row prints `item.error` → the rejected-row test fails.
- Primer rebuilt on every render, `save()` rethrowing, `safeDateTime` rethrowing, `check()` throwing unhandled → one or more named tests fail each.
- Not testable, left as harmless: the "mounted" guards on `accept` and `decline` (React 19 no longer warns on a late `setState`).

## Review findings left open
Reviews run on `git diff main...HEAD` with `code-reviewer`, `security-reviewer` (with the QA-2 privacy override) and `tdd-guide`, all on the sonnet model. No critical or high finding. Fixed: a throwing `gateway.check` left the gate blank; the primer could restart on a re-render with an inline gateway; a bad date or time zone could crash the Sync screen; `ErrorState` took free strings; double offline notice in the sync centre; loose connection-error regex; seven missing tests (double press, failed write, OS grant over saved denial, unmount, per-kind, non-Error rejections, date boundaries). Left:
- medium · `states/permission-primer.ts` · "Not now" is final (see Decisions). On iOS a permission the app never asked for has no entry in Settings, so after "Not now" the member's only path is a dead end for that permission. Needs an owner or product call.
- medium · `features/settings/SyncScreen.tsx` · no `onReview`, so a conflict row cannot be opened; and `lastUpdated` is `null` because the member store keeps no last-synced time (`src/data/` is S8's). Same gap as before this goal, now visible.
- medium · outcome "every screen uses it" · `ConflictState`, `ErrorState`, `PermissionGate`, `MaintenanceBanner`, `SessionExpiredState` and `CachedContent` are used only by the gallery and tests; real screens adopt them as their own goals reach them.
- low · two `PermissionGate`s for the same kind mounted together can both show the primer (the state is per instance); share one primer per kind at module level when a screen needs two.
- low · no re-check when the app returns from Settings (needs an `AppState` listener).
- low · `supportReference` is a 32-bit hash: support cannot go back from it to an operation id unless the server records the same hash. Decide with the support tooling.
- low · `camera` and `photos` share the `photo_camera` glyph (the icon set has no other); `ConflictState` covers a same-record edit conflict, not PRD §20.3's second-offline-session "Conflict draft"; "Keep server version" has no confirmation inside the component (documented: the caller confirms).
- low · the `gallery*` sample strings ("Bench press 3 x 5 at 60 kg") are in the shared catalogue and ship in normal builds, though only the gallery draws them.
- low · the permission-gate tests log React `act()` noise from the hook's effect.

## Left undone, and why
- Adopting the states in real screens (above), because those screens belong to other goals and lanes.
- A real `PermissionGateway` (notifications, camera, photos): no native permission module is installed, and adding one drags in prebuild, export and licence checks. The primer runs against a fake in tests and the gallery.
- Hindi copy is unreviewed (OW-13): every string in `apps/mobile/src/lib/i18n/states-copy.ts` and the changed `notFoundBody` in `hi.ts`.
- A comparison of the captures with the Figma L-01 to L-08 frames, and a capture at 200% text or in Hindi.
- Notification inbox and lock-screen privacy, reminders (PRD §19.3, same paragraph): not in the card.

## Found for other goals
- The Sync screen needs a last-synced time and a conflict review route (member store, S8; a screen goal).
- `ConflictState` needs wiring to the two-device Conflict draft flow (PRD §20.3) and to a confirm dialog for "Keep server version".
- QA-3 should run these states with TalkBack and at 200% text on the reference device (AC31).

## Requests for other lanes' files
- Lane note (S4 owns `apps/mobile/src/lib/i18n/`): I added `apps/mobile/src/lib/i18n/states-copy.ts` (66 English and Hindi keys), one import and one spread line each in `en.ts` and `hi.ts`, and changed the value of `notFoundBody` in both. DS-4 and DS-5 added keys to the same files the same way. A scan found no key that another catalogue also defines.
- `apps/mobile/src/data/MemberProvider.tsx:59` shows `e.message` raw and `:20` uses a bare `ActivityIndicator`; use `ErrorState` (with a generated reference id) and `StatePanel kind="loading"`. Also tell `AuthScreen` when the session expired so it can show `SessionExpiredState` (S8 owns `src/data/`).
- `apps/mobile/src/features/gym/GymHomeScreens.tsx:47` still renders a raw outbox `o.error` (stored from `error.message` in `gym-outbox.ts:23`); show plain words and `supportReference(o.id)` as `SyncCentre` does.
- `WorkoutScreen.tsx:73` and `EditSetScreen.tsx:20` use a bare `Header title={t('notFound')}`; replace with `NotFoundState`.

## Decisions forced (for the tracker decision log)
- **"Not now" on the primer counts as a refusal.** The app never asks again for that permission and offers the manual alternative plus Open Settings (PRD §19.3: "do not repeatedly prompt after denial"). Reversible: a later goal can add a "Turn on" entry that re-runs the primer, which needs a product decision on the iOS dead end above.
- **The primer's saved choice is device-wide, not per account**, one word per permission under `@fitlog/permission-primer/<kind>/v1`, because the OS permission is device-wide too.
- **The support reference is a hash of an opaque id**, never derived from an error. Revisit with support tooling.
- **The states gallery rides on the existing flag as `EXPO_PUBLIC_KIT_GALLERY=states`**, so it reuses DS-4's Metro cache key and gate test instead of adding a second flag.

## Traps hit
- The worktree branched before DS-4 and DS-5 merged: `main` had to be merged in first (commit "merge main 83c2394").
- `expo prebuild --clean` rewrites `apps/mobile/package.json` (`android` and `ios` scripts); I restored it with `git checkout -- apps/mobile/package.json` before committing, and `apps/mobile/android/` is gitignored.
- No `java` on the PATH: use `JAVA_HOME=/opt/homebrew/opt/openjdk@17`.
- Prettier splits a long `require(...)` line, which moved an `eslint-disable-next-line` off its target; keep the require short.
- A mutation of the keep-server button passed the first version of its test, because the test pressed the review button first and never rechecked it; strengthened.
- `en.ts` keys written after the `...statesEn` spread win over mine; I scanned for collisions (none left) after my first gallery title key collided with the component gallery's intro key and showed the wrong text in the first capture run, which I rebuilt and recaptured.
- A second agent's emulator (`emulator-5556`) was running. Bare `adb devices` was used three times, twice of them after the orchestrator's instruction, only to list serials. No command targeted `emulator-5556`; every install, shell and capture step used `-s emulator-5554`. I booted `fitlog-test` on 5554 myself and left it running (no `emu kill`, `kill-server` or `pkill` was run).
