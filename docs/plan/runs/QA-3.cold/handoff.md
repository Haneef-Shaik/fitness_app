# Handoff — QA-3.cold · Cold start to Today within budget        attempt 1 · plan/qa-3-cold · HEAD in the final message

**Outcome claimed.** The probe is replaced and the shell start-up work is done and measured, but the 3.5 s p95 budget is **not met**: on the final clean build the reference profile reads p50 4.19 s / p95 4.41 s and direct p50 3.75 s / p95 4.01 s (n=30 each, 0 failures, 0 lost taps). Box 1 is not met, box 2 is only partly evidenced (the cold-start taps, not the journey suite), box 3 needs the owner's decision, which the coordinator records.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The start-up work in the shell is reduced (test first, mutation-checked, offline and sign-out paths unchanged) so that on a clean build of the final commit, n >= 30 cold starts on the phone show Today drawn with p95 <= 3.5 s on the reference network profile, and "Checking your account" never shows longer than its 10 s bound in any measured start. Figures and method go in `docs/evidence/QA-3.cold/` | **no** (work done and bound held; budget missed) | Work: test first and mutation-checked, `docs/evidence/QA-3.cold/*-mutations.txt`; offline and sign-out paths covered by `offline-cold-start.test.tsx`, `use-account-session-early.test.tsx`. Budget: final build `cc72dfaf` (`dirty:false`, sha256 `5c46df06...`), reference n=30 p50 4.19 s, **p95 4.41 s**, max 4.46 s (`docs/evidence/QA-3.cold/final/reference/`); direct p95 4.01 s (`final/direct/`). Baseline on current main code: reference p95 4.77 s, direct 4.02 s. The 10 s bound: every start reached Today by 4.46 s at the latest, and Today only draws after the gate admits, so the panel showed under 4.5 s in all 60 starts; the bound itself is unchanged and tested ("never shows 'Checking your account' for longer than ten seconds ... whatever the early read does"). Method and the 0.8 s of harness overhead in `docs/evidence/QA-3.cold/README.md` |
| The first tab tap after launch registers in the same runs, and every QA-3 and QA-3.rest journey still passes on the phone (the flows listed in the evidence) | **partly: taps yes, journeys not run on the final build** | Taps: 30 of 30 registered on the reference and 30 of 30 on direct (`tapFailures: 0`, `final/*/CS/actions.json`; p50 1.04 s, p95 1.08 s including about 1.0 s of tooling). Journeys: only `CS` was completed on the final build. The suite was stopped at the turn limit (see Left undone) |
| If the budget cannot be met after the shell work, record the measured figures and the remaining cause. The owner's decision to accept them is recorded in the tracker, with the budget restated in the card | **figures and cause recorded; owner decision NOT recorded, and I do not tick it** | `docs/evidence/QA-3.cold/README.md` (results table, stage profile, "Remaining cause"). The coordinator records the owner's decision and restates the budget |

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| NF cold-start budget rows this goal helps prove | CPH2381, `cc72dfaf`, 20 Dec 2026 | **not met** on the harness figure; app-side phone-clock figure (trace build) p95 3.07 s to "Today committed" | `docs/evidence/QA-3.cold/` | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Everything | `pnpm check` | exit 0 on `cc72dfaf` (coverage ratchet, typecheck, lint, jest with thresholds unchanged, `plan:build --check`: 129 goals) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir /private/tmp/fitlog-qa3cold/export-final` | `Exported: /private/tmp/fitlog-qa3cold/export-final`, exit 0 |
| Node tests | `node --test scripts/backend/*.test.mjs scripts/journeys/*.test.mjs` | 494 tests, 494 pass, 0 fail |
| Auth config | `node scripts/backend/check-auth-config.mjs` | `auth config ok: 9 test numbers, only in supabase/config.toml; none in the production settings` |
| Phone, cold start | `zsh docs/evidence/QA-3.cold/tools/phone-run.sh <dir> --apk <final apk> --stack-dir /private/tmp/fitlog-qa3cold/replay --only CS [--network direct]` | reference and direct: PASS, n=30, 0 failures, 0 lost taps |
| Phone, journeys | same wrapper, `--only AC01,AC14,...` | **not completed on the final build** |
| `pnpm backend:test` | not run | no backend, migration or domain change |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| QA-3.rest | the old probe (screenshot size >= 100,000 bytes) fires on the DS-6 splash (105,811 bytes) | yes, confirmed from its saved frame, and fixed: the visual probe refuses the splash (test on the real PNG) |
| QA-3.rest | `3a472a9e` reference p95 4.69 s, direct p95 4.26 s | roughly: on main's current code with the new probe the baseline is reference 4.77 s, direct 4.02 s |
| QA-3 | `useAccountSession`, the gate and the workspace keep a refused account's cache out (D17) and the offline path opens from the cache | yes, and tests added for the early reads (refusal, sign-out, stale, 10 s) |

## Mutation checks
Files: `docs/evidence/QA-3.cold/probe-mutations.txt` (the probe: band dropped, tolerance, splash as reference, and so on), `cold-start-mutations.txt` (probe required, tap, failure counts), `app-mutations.txt` (early read age, keys, once only, discards on sign-out and refusal, 10 s bound with an early read, no consent early, tab bar only for Train, `tabTarget` lowest match, `freshAfterFailure`, the gate dropping the profile for a member in setup, the p95 rank). Every mutant failed a named test. Survivors found along the way were closed with new tests (begin without a backend; any `input` subcommand allowed; Train probe compares header; sign-out keeping the early gym roles; the early cold-start age limit, which only a clock read at call time could expose; floor against ceil in the p95).

## Review findings left open
- Medium (code-reviewer 10) `root-screen-options.ts` / `_layout.tsx`: `animation: 'none'` on `index` and `(member)` also removes the push animation for any later navigation to the member tabs. Left: it is what removed the mid-slide first frame; narrowing it to the first navigation needs a navigator change in another lane.
- Low (code-reviewer 4, 5) the "Today" reference is whatever steady screen the sign-in flow ends on, and the probe checks only the header and tab bar bands, so "drawn" means the shell is drawn, not that Today's data is. The Train-versus-Today comparison guards the first; the second is the definition used and stated in the README.
- Low (code-reviewer 6) the `input tap` shape is not scoped to the app and allows 4 digit coordinates. Left: digits only, exact shape, the coordinates come from the view tree.
- Low (code-reviewer 8) each probe call decodes the whole PNG (about 80 ms) in the process that also runs the fault proxy. Left: the cost is inside the reported upper bound; documented.
- Low (security 1, 2, 3) `PHONE_LOGCAT` capture: now filtered to `FLTRACE` and launch lines before writing (done after the review); the tools commit the test phone's adb serial as earlier goals' tools do; the trace flag is off by default and `build-apk.mjs` strips inherited `EXPO_PUBLIC_*`, but a hand-made release build with the flag exported would log stage timings only (no PII).
- Low (tdd-guide 4, 6) no 10 s bound on the workspace profile read (it had none before, not a regression); trace-summary edge cases partly covered (empty log added).

Fixed after the reviews: the early cold-start verdict could expire after 15 s and lose a refusal (D17); a rejected early read was handed over instead of looked at again; the gate did not drop the early profile and gym roles on its own refusal; `tabTarget` took the first match instead of the lowest; stale comments; and, found by the full jest run, a member who finished setup within 15 s opened the workspace on the profile read before activation.

## Left undone, and why
- **The QA-3 and QA-3.rest journeys on the final build.** I ran out of turns. Not run on `cc72dfaf`: `AC01, AC14, AC38, D17, SW, WK, SN, CK, CC, RL, CL, PERM, CT, MST, MSG, MSF, KB` (normal build), `RM, AC01` with `DS_MODES=reduce-motion`, `MST, MSG, MSF` with `DS_MODES=timezone=Pacific/Kiritimati`, and `LT, RC, KB` on `apk-final-fs2` (the 200% text build, also built from `cc72dfaf`; `RC` also at 100%). On the earlier build `c9a2d75b` AC01 passed and AC14's first flow passed before that run was stopped (not evidence). Each journey takes 10 to 20 minutes on the phone. To resume: start the replay (`node docs/evidence/QA-3.cold/tools/replay.mjs start /private/tmp/fitlog-qa3cold/replay`, if the scratch dir is gone, make a new replay and rebuild with `JOURNEY_PORT_BLOCK=640`), build `apk-final` and `apk-final-fs2` from `cc72dfaf` or a later code-identical commit, and run `zsh docs/evidence/QA-3.cold/tools/phone-run.sh <dir> --apk <apk> --stack-dir <replay> --only <IDS>` (`/private/tmp/fitlog-qa3cold/chain.sh` has the full chain).
- The budget (box 1 and box 3), see Remaining cause below.
- The mutation checks were not re-run in full at the end (they are recorded; the tested modules are unchanged since, and the node and jest suites pass at HEAD).

## Remaining cause (for box 3)
Final clean build, n=30, 0 failures: reference p50 4.19 s, **p95 4.41 s**; direct p50 3.75 s, **p95 4.01 s**; baseline 4.77 s and 4.02 s. About 0.8 s of each figure is the harness (command to launch, screenshot latency); on the phone's own clock Today is committed at median 2.99 s, p95 3.07 s (trace build). What is left is (a) the device's JavaScript start-up (bundle running at 0.8 s, fonts and splash at 1.1 s) and (b) on the reference profile the account check's network chain of about 1.2 s on a 256 kbps uplink. Shell reordering cannot shorten (b); one backend call returning the whole cold-start read would, and it is outside this lane. The coordinator records the owner's decision and the restated budget. **I have not recorded it and have not ticked box 3.** A suggestion for the restatement: say whether the budget is "drawn" by the harness (an upper bound that includes about 0.8 s of tooling) or "committed" on the phone clock.

## Found for other goals
- A backend RPC that returns account status, profile and gym roles in one call (a migration, backend lane): about one round trip and four requests less on the 256 kbps profile.
- A cheaper bundle start (Hermes bytecode size, fonts loaded in parallel with the first render) is a platform/performance goal; it is the larger part of the direct figure.
- The 15 s in-memory early reads of a refused account stay in memory until aged out or the sign-out event arrives (the hook and the gate now drop them; the cold-start verdict itself is held until taken). Memory only, no persistence.

## Requests for other lanes' files
Edited outside the QA-3.cold lane, each needed for the start-up work and covered by tests: `apps/mobile/src/data/` (early-read, profile-prefetch, cold-start-session, use-account-session), `apps/mobile/src/features/auth/` (snapshot-prefetch, OnboardingGate), `apps/mobile/src/shell/` (access-prefetch, root-screen-options, ShellProvider), `apps/mobile/app/_layout.tsx` and trace marks in `MemberProvider`, `WorkspaceReady`, `StartScreen`, `TodayScreen`, `apps/mobile/metro.config.js` (cache key adds the trace flag), `apps/mobile/src/lib/i18n/__tests__/root-language.test.tsx` (drops the import-time cold start). Please accept these as part of this goal's diff.

## Decisions forced (for the tracker decision log)
- Early reads are per account, once, 15 s, dropped on sign-out and refusal; the cold-start verdict is held until taken (a refusal must never be lost).
- The profile read before setup is dropped when the gate shows anything but the app.
- The cold-start probe is visual and requires both the header and tab bar bands; Train is told by its tab bar only.

## Traps hit
- The user reported the script "stuck in a loop of closing the app and going to Train". That is the cold-start measurement by design: 30 times force-stop, start, wait for Today, tap the Train tab, so the app opens, goes to Train and is stopped again.
- The harness figure is an upper bound with about 0.8 s of tooling in it; compare like with like.
- `createEarlyRead` captured `Date.now` when created, so a fake clock could not age it; it now reads the clock at call time.
- A module-scope start (`beginColdStart`) resolves before a test sets its session; tests that import the layout must drop it (`takeColdStart()`).
- Narrow jest runs missed the failing real-root-layout test; run the full suite before building.
- `build2.sh` passes `$2` as one word, so `--font-scale 2` must go to `build-apk.mjs` directly.
- `pm clear` is denied: reinstall; the wrapper uninstalls the app after each run.
