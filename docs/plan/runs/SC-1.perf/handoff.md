# Handoff — SC-1.perf · Logger tap-to-durable p95 on the reference device        attempt 1 · plan/sc-1-perf · 12fa1bae (this file is the commit after it)

**Outcome claimed.** Tap-to-durable p95 through the UI is 36.8 ms (worst of three runs, 200 commits in 20 sessions each) on the OnePlus CPH2381 release build, down from 119.2 ms on main; touch-to-handler p95 is reported separately (22.2 ms worst) and a device stall trace shows the 1 s clock and wavy progress do not delay the press handler.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Tap-to-durable p95 through the UI is under 100 ms on the OnePlus CPH2381, at least 200 commits in 20 sessions, release build, recorded in `docs/evidence/SC-1.perf/` | yes | `docs/evidence/SC-1.perf/tap-p95-CPH2381.md` (summary), runs `tap-p95-CPH2381-run1.md` 36.4 ms, `-run2.md` 36.8 ms (worst), `-run3.md` 35.2 ms. Each run: 200 commits, 20 sessions, release APK `com.fitlog.app.tapbench` (sha 9ac9b081…b0f1) built from commit ca725bcd. Baseline before the work: `baseline-before.md` 119.2 ms. Bar and sample were not moved. |
| Touch-to-handler p95 is reported separately, and the logger's JS-thread work during a commit (the 1 s clock, the wavy progress) has a test or trace showing it does not delay the press handler | yes | Touch-to-handler p95 per run: 22.2 / 20.9 / 21.8 ms (same files, own column and headline row). Trace: `probe-trace-CPH2381.md` + `stall-report-probe-trace.txt` (tool `tools/stall-report.py`): JS blocked before the handler p95 10.6 ms, max 27.1 ms; of 668 stalls of 20 ms or more only 6 overlap a touch-to-handler span (five of 3 ms or less, one of 19 ms on the first press); none is a clock tick or a wave frame. Before the fixes: blocked-before-handler p95 43.8 ms, max 75.4 ms (`probe-timeline.md`). Render-count tests (`logger-clock.test.tsx`) assert the tick does not re-render the logger, including while the rest wave runs. No unit test can measure handler delay; the device trace is the proof. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| NF-01 | Release tap-bench build on the CPH2381, 18 Dec 2026 | 36.8 ms p95 worst of three | `docs/evidence/SC-1.perf/tap-p95-CPH2381.md` | No. QA-3 and QA-4 follow, so this is not the last prover. `ACCEPTANCE.md` untouched. |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard gates | `pnpm check` (final tree, 12fa1bae) | passes: coverage ratchet, touched-format, typecheck, lint, tests, `plan.json and board.html match GOALS.md` |
| Focused tests | `pnpm exec jest src/features/training src/data` (apps/mobile) | 777 tests pass |
| Harness lib | `node --test docs/evidence/SC-1/tools/tap-p95-lib.test.mjs` | 7 pass |
| Native export | `pnpm exec expo export --platform ios --platform android --output-dir .expo/export-native` (apps/mobile) | `Exported: .expo/export-native` |
| Device run 1 | `node docs/evidence/SC-1/tools/tap-p95.mjs … --at 540,2172`, 20 sessions x 10 | p95 36.4 ms; host load 1.83 before / 3.62 after |
| Device run 2 | same | p95 36.8 ms; load 3.68 / 2.26 |
| Device run 3 | same | p95 35.2 ms; load 2.32 / 1.39 |
| Probe build | probe APK (`EXPO_PUBLIC_TAP_PROBE=1`, sha 70054dd8…8342f) | p95 34.6 ms, stall trace as above; load 5.83 / 1.80 |

All runs under host load 8, no lost taps; run starts 20:22:57Z, 20:32:34Z, 20:41:42Z. Phone cleaned up afterwards: bench package uninstalled, `stay on` restored to 0, phone lock released.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-3.perf | Store-level commit 34.5 ms on the heavy member, harness and procedure | Held. Same heavy member (238 exercises, 120 workouts); UI total 36.8 ms is only slightly above the store-level figure. |
| SC-1 | Tap bench screen, `tap-p95.mjs`, `build-tap-apk.sh`, app id `com.fitlog.app.tapbench` | Held; extended with optional probe fields (tests added). |
| QA-11 | Reference device named in `docs/evidence/devices.md` | Held (serial f24d6dbc). |

## Mutation checks
Full list with outputs in `docs/evidence/SC-1.perf/mutations.txt`. Each was killed by a named test:
- 1 s tick moved back into the logger -> `logger-clock.test.tsx` (SetPad/SetChips re-render count).
- Stale rest total (`useClockAt` keeps the mount reading) -> `logger-clock.test.tsx` "rest total after a 5-minute wait"; red output in `red-rest-total-stale-clock.txt`.
- Rest panel clock frozen, elapsed chip clock frozen, rest never ends (no refresh at deadline), Undo window never closes -> the matching `logger-clock` tests.
- `useClockAt` cleanup removed, early-reading guard removed, `useTick` interval not cleared -> `use-tick.test.tsx`.
- `AUTO_SYNC = {}` and no sync after a press -> `logger-sync-backoff.test.tsx`.
- Whole-history scan in `liveRecord` / `completedRecords` -> `live-record.test.ts` throwing-getter tests.
- `restTotal` ignoring the deleted-set filter: first survived, then a deleted-set assertion was added and it was killed.
- Stall probe tolerance -> `js-lag-probe.test.ts`.
- `member-store` Sync now joining an in-flight backoff-keeping run -> `outbox-faults.test.ts` "Sync now during a sync that kept the backoff still sends".

## Review findings left open
Reviews run on the diff by code-reviewer, security-reviewer and tdd-guide (sonnet). No critical or high finding is open.
- medium · `apps/mobile/src/features/training/logger/LoggerView.tsx` (AUTO_SYNC) · the logger's automatic sync no longer forces a retry, so after a network blip server sync can lag up to about 5 min (the backoff) plus the 15 s `MemberProvider` timer. Local durability is unaffected. Left on purpose: forcing the retry is what caused the render and write storm. A product decision on the lag belongs to a later sync goal.
- low · release pipeline · nothing fails a release build if an `EXPO_PUBLIC_TAP_*` or commit-benchmark flag is set. The probe itself is gated by `TAP_BENCHMARK`. Request below.
- medium (tdd) · `logger-clock.test.tsx` counts only SetPad/SetChips renders and does not prove the React Compiler runs in jest. The device trace covers the real build.
- low (tdd) · not covered: a mixed probed/non-probed sample in the tap-p95-lib test, the exact 12 ms tolerance edge in the probe test, `completedRecords` with an empty or swapped instances list, a paused-time elapsed test.

## Left undone, and why
- NF-01 row in `ACCEPTANCE.md`: not the last prover (QA-3 and QA-4 follow).
- `member-store.ts` is still 924 lines (over 800). The goal said not to grow it; changed by one line only. Splitting it is a separate goal.

## Found for other goals
- Post-commit JS work (render, `onDurable`, `liveRecord`) still gives stalls of about 100 ms right after a press (longest 100-476 ms, near End rest / Log set). It is after the durable acknowledgement so outside this measure, but it matters for fast consecutive taps.
- `WorkoutComplete` and history screens still scan the whole history on render.
- `member-store.ts` over the file limit (924 lines).

## Requests for other lanes' files
- `docs/evidence/devices.md` (QA lane), "Measurements on it so far": add "SC-1.perf, 18 Dec 2026, tap-to-durable p95 36.8 ms worst of three, release tap-bench build (`docs/evidence/SC-1.perf/tap-p95-CPH2381.md`)".
- Release pipeline owner: optional check that fails a release build when any `EXPO_PUBLIC_TAP_*` or commit-benchmark flag is set.
- Status for SC-1.perf is the orchestrator's; not touched.

## Decisions forced (for the tracker decision log)
- The logger's automatic syncs (after a commit, after an action, on the session list change) keep the retry backoff (`respectBackoff: true`). A member's own "Sync now" still forces a retry and never joins a backoff-keeping in-flight run (one line in `apps/mobile/src/data/member-store.ts`, file size unchanged at 924).
- The JS stall probe is compiled in only when `EXPO_PUBLIC_TAP_BENCHMARK` and `EXPO_PUBLIC_TAP_PROBE` are both `1`; the Metro cache key includes the probe flag.

## Traps hit
- The 1 s clock and wavy progress were not the cause: a clock-only fix measured 111.5 ms (`after-run1.md`). The tail came from `sendPending()` re-sending and re-marking every older workout's queue head on each automatic sync (a cache write plus a render each, growing with sessions) and from `trainingRecords` scanning all 120 sessions on each render (about 55 ms on the phone).
- A first `useClockAt` kept the mount-time clock, so the rest total showed stale values after a long wait. Caught in review, red test, fixed with `restTotal` plus a clamp in RestPanel.
- The first sync-backoff test was a false green (a second press never committed because of the double-tap guard). Rewritten to wait on commit counts and escalate the backoff first.
- `startWorkout` returns the existing in-progress workout, so test fixtures need `finishWorkout(id, true)` between sessions; `deleteWorkout` needs a completed workout.
- React Compiler lint rejects `Date.now()` in render and `setState` in an effect; clocks live in leaf components or the timer hook.
- Never run prettier on the evidence `.md` files; it rewrites the measurement tables.
- Phone lock was contended by MB-1.offline and AP-2; waited with a loop, released between runs.
