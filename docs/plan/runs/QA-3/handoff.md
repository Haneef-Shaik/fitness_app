# Handoff — QA-3 · Member core verified on Android release builds        attempt 1 · plan/qa-3 · HEAD see the final message

**Outcome claimed (partial).** Five of the nine boxes are met (DEC-13, PRD, SC-1, D17 parking, flows). The a11y audit and the
keyboard box are met in jest with device evidence only for the logger; the member scenarios of box 1 beyond AC01, AC14 and
AC38, and the perf measurements (p95, cold start), are **not done**. Status: partial.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| 1 Every member scenario M3 owns passes on an Android release build (AC01-03, 05, 14-19, 38, 42, AC04 manual, AC29-32 member parts) | **no** (3 of the set) | Passing on the CPH2381 journey release build: AC01 (run2), AC14 (4 flows), AC38 (run1): `docs/evidence/QA-3/README.md`, `runs/run1-0305Z/`, `runs/run2-0340Z/`. Not written or run: AC02, AC03, AC05, AC15-19, AC42, AC04 manual, AC29-32 member parts |
| 2 a11y-audit.md dated section | **partial** | `docs/evidence/a11y-audit.md` (19 Dec section, findings settled, device rows listed as open); jest audits `auth-a11y`, `today-a11y`, `logger-a11y` (role, name, 48 dp, 200% text, Hindi, Reduce Motion); mutation files `a11y-*-mutations.txt`; contrast by `theme/__tests__/contrast.test.ts`. No TalkBack/200%/Reduce Motion device pass (the system font scale cannot be set on the shared phone; a `--font-scale 2` journey build exists but was not run) |
| 3 p95, cold start, download size (<=60 MB) on the reference device | **no** (size partial) | Journey release APK, arm64: 55,291,311 bytes (55.3 MB), an upper bound not the store download (`README.md`). p95 and cold start not measured |
| 4 No sample or invented data, DEC-13 ledger pass | **yes** | `apps/mobile/src/data/__tests__/no-invented-data.test.ts` (17 tests), `docs/evidence/QA-3/no-invented-data.md`, `dec13-mutations.txt` (4/4), ledger row DEC-13 (MS-3) written `pass · 2026-12-19`; `node scripts/plan/build.mjs --check` ok |
| 5 PRD matches the 18 Dec defaults | **yes** | commit df3632d3: `docs/PRD.md` section 23.1 and the DEC-12 row |
| 6 SC-1 first-set weight | **yes** | Test-first: `logger-first-set-weight.test.tsx` (7 tests, red `sc1-weight-red.txt`, 7/7 mutants), `set-pad-typing.test.tsx` (red `set-pad-typing-red.txt`, 2/2 mutants). On the phone: AC01 run2 passes with 8x60, 8x60, 8x20 on the server. Root cause: see "Traps hit" |
| 7 D17 park unsynced sets on a refused session | **yes** (jest; no phone journey) | `refusal-parking.test.ts` (10), `cache-native.test.ts` (9 park tests), `cache-web.test.ts` (6), `use-account-session-erasure.test.tsx` (7); mutants 10/10, web 3/3, erasure wiring 4/4 (`d17-*.txt`, `cache-web-mutations.txt`, `erasure-wiring-mutations.txt`) |
| 8 Soft keyboard never covers the input or its action on any sign-in/sign-up screen, at normal and 200% text | **partial** | Jest: `keyboard-avoidance.test.tsx` (13), `auth-keyboard.test.tsx` (10, five screens at 100% and 200%), `logger-a11y.test.tsx` keyboard test; mutants 7/7 and 2/2. Phone: the live logger fault was seen and fixed on the device (AC01 screenshots); the sign-in screens were walked by all three journeys with the keyboard open but no `keyboardCheck` geometry capture and no 200% capture were taken |
| 9 Journey flows match the screens, drifted flows listed and fixed, one full run passes | **yes** | `docs/evidence/QA-3/journey-drift.md`; all flows in `journeys/flows` ran on the release build: AC01 run2, AC14 and AC38 run1 |

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| DEC-13 (member scope, MS-3) | jest source scan and screen tests, 19 Dec 2026 | pass | `docs/evidence/QA-3/no-invented-data.md` | yes (QA-3 is the last prover) |
| AC01, AC14, AC38 | CPH2381 journey release build, replay `fitlog_qa3_replay`, 19 Dec | pass on device; the ledger rows need Android and iOS release builds of one main commit | `runs/` | no |
| AC02, 03, 05, 15-19, 42, AC04, AC29-32 | not run | open | | no |
| NF rows (p95, cold start, download size) | not measured | open | | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Everything | `pnpm check` | exit 0 at the last commits (273+ suites, 5038 tests, domain 97.5% lines, ratchet verified, plan:build --check ok) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `Exported: .expo/export-native` |
| Journey harness | `node --test scripts/journeys/*.test.mjs` | 78 pass, 0 fail |
| Device | `docs/evidence/QA-3/tools/phone-run.sh` (lock, Play Protect watcher, restore) | AC01 pass, AC14 pass, AC38 pass |
| Backend | `pnpm backend:test` | **not run**: no migration or domain change in this goal; `apps/mobile/src/data` changed (parking). The integrator should run it |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| QA-11 | Journey harness runs on a release build | Yes, with env overrides for a port block and project id added here (560-654 only) |
| MB-1.offline / AP-2.relink | Keyboard covered the sign-in fields; AC01 failed at the second exercise | The second was a below-the-fold wait (fixed); the first extended to the live logger (fixed) |
| SC-6 | settings a11y notes | Referenced, not repeated |

## Mutation checks
Each is a file in `docs/evidence/QA-3/` produced by `tools/mutate.mjs <spec>`: D17 10/10; SC-1 7/7; keyboard 7/7; logger keyboard 2/2; web cache 3/3; erasure wiring 4/4; DEC-13 4/4; a11y logger 4/4, auth 3/3, Today 4/4; font-scale 3/3; set pad typing 2/2; port block regexp (stack test). One mutant (the timer clear in Screen) is an equivalent mutant and was removed from the spec with the test kept.

## Review findings left open
All three reviewers ran (code, security, tdd) before the last commits; the findings below were fixed: Screen broke 19 suites (safe-area mock, full jest now green), web `park` lost earlier parked sets (merged, tested), erasure wiring untested, 48 dp audit vacuous for buttons, port block range, stepper/set-type, Screen insets, font-scale wiring. Commits after the review (shared `useKeyboardScroll` hook and the logger fix, the pad's own text, act-settling in tests) were self-reviewed with mutation checks, not re-reviewed by an agent.
- MEDIUM · `session-outcome.ts isErasure`, `session-actions.ts` · only `user_not_found` clears a refused account's parked sets; on the real server a deleted account reads `refresh_token_not_found` and a `deletion_pending` account is parked, so parked sets (encrypted, hidden, never sent) can remain on the phone until the same account is admitted or the app data goes. Needs a server-side erasure signal or a retention rule (owner decision).
- LOW · parking keeps already-synced operations as well as unsynced ones (security reviewer L2).
- LOW · `ui/keyboard.ts` `useKeyboardScroll` also runs for screens that are mounted but hidden and assumes a window that the keyboard does not resize (edge-to-edge; the manifest still says adjustResize, and the scroll uses `windowHeight - keyboard`). On the CPH2381 (Android 14) it measured correctly.
- LOW · `docs/evidence/QA-3/tools/phone-run.sh` uses raw adb (`svc power stayon`, `settings put global stay_on_while_plugged_in` restored from the value read, key wake-up, Play Protect "Don't send" tap); it holds the phone lock and restores the setting. It contains the adb serial of the shared phone.
- LOW · `EXPO_PUBLIC_JOURNEY_FONT_SCALE` could be inlined by a non-journey build whose shell sets it; a test now pins it to one reader (`ThemeProvider.tsx`) but a release check of the build environment is not added.

## Left undone, and why
- Box 1 member scenarios other than AC01/14/38, perf (p95, cold start), the store-build download size, device TalkBack/200%/Reduce Motion pass, keyboard and D17 journeys: the phone was behind a secure lock screen for most of the session (nothing an agent may bypass) and unlocked late; time went to the AC01 failures (keyboard on the logger, lost first key) and review fixes.
- No migration is needed.

## Found for other goals
- A server-side erasure signal so a device can tell "account erased" from "token revoked" (D17 follow-up).
- The journey driver drops the first key after a tap on this phone; a `typeText` helper flow shared by all journeys would remove the per-flow retype blocks.

## Requests for other lanes' files
- Integrator: the owner has uncommitted edits to `docs/PRD.md` in the main checkout; QA-3 changes `docs/PRD.md` section 23.1 and the DEC-12 row, so the fast-forward may be refused until the owner's edits are committed or set aside.
- `apps/mobile/app.config.ts` was not touched.

## Decisions forced (for the tracker decision log)
- Refused-account sets are parked (OD19-D17) inside the same per-account encrypted file, in a separate table `member_parked`; restored only after the same account is admitted; cleared outright only on `user_not_found`.
- The journey suite accepts `JOURNEY_PORT_BLOCK` 560-654 and `JOURNEY_PROJECT_ID` `fitlog_<name>_replay`, so another goal's runs never meet the default block.

## Traps hit
- The weight typed "60" arrived as "0" on the phone even after the React fix: the pad now keeps exactly what the keyboard hands it and the field still held "0", so the first key is lost between the driver and the keyboard on this phone. The jest model of a lost update (a tap before React renders) is also real, so both stay; the flow retypes once and asserts.
- The live logger's own scroll view was not covered by the sign-in keyboard fix; the AC01 screenshot showed the Weight field behind the keyboard.
- Making `useSafeAreaInsets` part of `Screen` broke 19 screen suites whose safe-area mock had only `SafeAreaView`; targeted runs hid it, only the full suite showed it.
- A `git diff`-based revert produced no output under the RTK hook and lost edits once; scripted edits were used instead.
- Replay left stopped (`fitlog_qa3_replay`), phone lock released, no app left on the phone.
