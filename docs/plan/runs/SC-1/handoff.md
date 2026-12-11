# Handoff — SC-1 · Live logger hero loop        attempt 1 · plan/sc-1-logger-loop · see the commit that adds this file

**Outcome claimed.** The Momentum logger loop (E-03 set pad, E-04 rest, E-11 record, E-08 complete) runs over the real
member store with a durable write before any feedback, and the sync centre lists review items with Keep server
everywhere and Keep mine where the MB-3 review API can honour it. Boxes 1, 2 and 5 are met. Box 3 is measured but over
the bar on the attached phone. Box 4 is met for the cases the store supports; Keep mine for a stale-base conflict needs
work in the store (S8).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Screen tests cover data, empty, offline, pending, durable, synced and rejected states, and every string goes through `t()` | yes | `apps/mobile/src/features/training/logger/__tests__/logger-screen.test.tsx` (20 tests, one per state plus rest, double tap, superset double tap, records, finish, Hindi, not found), `logger-model.test.ts`, `live-record.test.ts`, `set-draft.test.ts`, `tap-timing.test.ts`, `apps/mobile/src/states/__tests__/sync-review*.ts(x)`. `npx jest src/features/training/logger src/motion src/states` → 207 passed. All copy is in `lib/i18n/logger-copy.ts` (en and hi); the copy-literal scan in `pnpm check` passes and the SC-1 baseline entries were removed. The Hindi is unreviewed (OW-13). |
| AC01 and AC14 pass through the UI on an Android release build (journey runs linked in the handoff) | yes (emulator) | `docs/evidence/SC-1/journeys/run.log` and its PNGs. Release APK (`docs/evidence/SC-1/tools/build-journey-apk.sh`) on emulator-5590 (AVD fitlog-test, Android 14) against the disposable replay `fitlog_sc1_replay` (58521). J1 (AC01): sets logged, rest, record, finish; server 2 sets, 2 mutations. J2 (AC14): double tap offline, kill after feedback, relaunch, one set; J2b double tap online and kill 0.3 s later (lost response), one set per double tap on the server; J2c repeated on the rebuilt APK (ef4087c). Driven by `drive.mjs` plus coordinates, because uiautomator cannot dump the logger while its clock ticks. Not on a physical phone, and not through the QA-11 suite. |
| Tap-to-durable p95 through the UI is under 100 ms on the reference device (at least 200 commits in 20 sessions), recorded in `docs/evidence/SC-1/` | **no** | `docs/evidence/SC-1/tap-p95-CPH2381.md`: release benchmark build (`com.fitlog.app.tapbench`), OnePlus CPH2381, Android 14, 200 commits in 20 sessions, heavy member. touch→durable **p95 170.6 ms** (p50 76.4). The store write alone (handler→durable) is p95 111.8 ms; touch→handler p95 59.9 ms. The phone is also not named as the reference device (`docs/evidence/devices.md` does not exist). Tool: `docs/evidence/SC-1/tools/tap-p95.mjs`. |
| A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep mine and Keep server, never silently blocks Finish, and clears once decided (uses the MB-3 outbox review API; journey on an Android release build) | **partly** | Journey J3a (`run.log`): a workout started offline while another device had one active; the item appears with Keep mine and Keep server, Finish works while it waits (`j3-02-finish-not-blocked.png`), Keep mine clears it and the server gets the workout. J3c: a set made stale by another device's set appears with Keep server only plus a hint (`j3-07`), confirm dialog, clears, the logger shows the server's version. Rejected items: `sync-review-screen.test.tsx`. **Not met:** Keep mine for a stale-base conflict. `retryOperation` resends the same base revision and fails again; the store has no rebase (S8's `member-store.ts`). |
| Each screen in both themes sits beside its Figma frame in `docs/evidence/SC-1/` | yes, with a gap | `docs/evidence/SC-1/sheets/*.png` (E-03, E-03 offline, E-03 review, E-04, E-11, E-08, L-07): Figma Dark (archive export, `docs/figma-archive/png/`), Build Dark, Build Light. The Figma file has no Light E-xx frames, so the Light panels are checked against the Momentum Light tokens: `docs/evidence/SC-1/light-token-check.txt`, exit 0, with a Dark negative control that fails. SC-5's owner acceptance of this method covered SC-5 only. |

**Count: 3 of 5 met** (1, 2, 5). Boxes 3 and 4 are not fully met.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC01 | release APK on emulator, replay, 12 Dec 2026 | pass | `journeys/run.log` J1 | no (QA-4 is the last prover) |
| AC14 | same | pass | `journeys/run.log` J2, J2b, J2c | no (QA-4) |
| NF-01 | tapbench release, CPH2381, 12 Dec 2026 | fail (p95 170.6 ms) | `tap-p95-CPH2381.md` | no (QA-4) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0 at dcb8de0: 3419 tests passed, statements 80.94%, plan build check ok |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0, "Exported: .expo/export-native" at dcb8de0 |
| tool tests | `node --test docs/evidence/SC-1/tools/tap-p95-lib.test.mjs` | 6 pass (evidence-only, not in `pnpm test`) |
| backend:test | not run | no change in `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-3 | `logSet` resolves only after the durable write; double-tap guard; review API | yes; the store notifies before resolving, so the UI re-renders before the handler resumes (visible in the box 3 table) |
| MB-3 | `retryOperation` works for an external cause | yes (J3a); no for stale base (documented in `review-api.md`) |
| MB-4 | history and records | yes |

## Mutation checks
`docs/evidence/SC-1/mutations.txt` (script `tools/mutate.sh`): 14 of 14 killed. These cover the ref double-tap guard, mutation-id reuse on retry, mutation-id renewal after a write, durable-before-feedback, draft validation, Keep mine only for another-active, review first in the sync line, warm-ups counted, every record celebrated, Finish blocked by review, Finish with no sets, the footer double-tap window (Log set and End rest), and sets left in sync order. Red runs for the journey and review findings: `red-journey-findings.txt`, `red-superset-double-tap.txt`.

## Review findings left open
- tdd-guide, high · test order: the screens (8fc1f87) came before their screen tests (fc87582), and two guards had no test until 3c5be6b. Only cb78c6d, ef4087c and eb07b71 are test-first. This is stated here and not claimed otherwise.
- code-reviewer, medium · `live-record.ts:117` / `RecordCelebration.tsx`: for a max-load record with lower reps, the e1RM delta can be negative and the bars reversed.
- code-reviewer, medium · `LoggerView.tsx`: `status !== 'in_progress'` also shows a discarded workout as complete.
- security, medium · `apps/mobile/metro.config.js` `cacheVersion` does not include `EXPO_PUBLIC_TAP_BENCHMARK` (or the older `EXPO_PUBLIC_COMMIT_BENCHMARK`). A cached tapbench transform could leak into a build made without `--reset-cache`. A clean export has no benchmark code. Not my lane: see the requests below.
- tdd-guide, medium · no screen tests for the error and destructive paths (action failure, discard, delete or undo, pause), or for the offline→synced transition.
- Low: lb prefill drifts by about 0.0002 kg; Keep mine double tap shows a failure; the exercise index is not clamped after Keep server; a problem text stays after the draft is fixed; Keep server copy says "workout" for every item kind; `LoggerView` is long; `mutate.sh` restores files with `git checkout`.

## Left undone, and why
- Box 3: the write path is over the budget on this phone, and the reference device is not named. Needs MB-3.perf (S8) and the owner.
- Box 4, Keep mine for a stale base: needs a rebase or keep-mine operation in the store (S8).
- The medium review findings above.

## Found for other goals
- **MB-3.perf / S8:** on CPH2381 the store's `logSet` (validation, outbox and SQLCipher write) is p95 111.8 ms through the UI with the heavy member, so NF-01 cannot pass from the UI side alone. The store also notifies listeners before resolving, so React renders (about 90 ms here) before the caller resumes.
- **S8:** the server raises 40001 on any workout revision mismatch, including `set.commit` with a new set id. PRD §20.3 says different new set ids may merge. A merge or rebase would let Keep mine work for this case.
- **QA-11:** uiautomator cannot dump the logger ("could not get idle state"): the elapsed clock updates every second and the wavy progress animates. Journeys on this screen need coordinates or another driver.
- **DS-4 / owner:** `docs/evidence/devices.md` (the reference device) does not exist.

## Requests for other lanes' files
- S4 (`lib/i18n/en.ts`, `hi.ts`, `plurals.ts`): spread `loggerEn` / `loggerHi`, plus the `repCount` plural.
- S5 (`features/settings/SyncScreen.tsx`): minimal wiring of Keep mine and Keep server with the confirm dialog. The card names the sync centre.
- DS-3 (`motion/__tests__/set-commit-feedback.test.tsx`): selectors updated to the new chip label and the catalog error. The assertions are stricter.
- Platform (`apps/mobile/metro.config.js`): add `EXPO_PUBLIC_TAP_BENCHMARK` (and `EXPO_PUBLIC_COMMIT_BENCHMARK`) to `cacheVersion`.
- Uses S8's `data/commit-benchmark-seed.ts` and the `data/__tests__/outbox-world` helper, read-only.

## Decisions forced
- Keep mine is offered only where `retryOperation` can succeed (another workout active). Everything else gets Keep server with a hint. Faking Keep mine (discard and relog) would lose `performedAt`.
- No Share action on E-11, and no coach suggestion or streak and "+6%" figures on E-08 that the data does not back.
- A footer press within 1 s of a commit is ignored (the store's double-tap window).

## Traps hit
- The phone's logcat ring buffer drops lines in a long run. The driver now streams logcat.
- In zsh, `local path=` overwrites `$PATH`.
- `prettier --write <dir>` reformats other lanes' files. Format only the files you touch.
