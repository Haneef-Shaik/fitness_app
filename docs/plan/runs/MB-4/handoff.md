# Handoff — MB-4 · History, corrections and training analytics        attempt 1 · plan/mb-4-history-analytics · see HEAD in the final message

**Outcome claimed.** Training records, summaries, adherence and the previous occurrence are computed the same way in TypeScript (`packages/domain/src/training.ts`) and in SQL (`20261213090000_mb4_training_history.sql`) from one shared fixture. The member reads them through three new RPCs. The explicit `session.correct` operation is the only way to move a completed session's times, on the phone and on the server. All of this was proved on a disposable replay of main plus MB-4. **The migration was not applied to the shared 55321 stack**; that is the integrator's step (see "Shared stack").

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Shared formula vectors (volume, versioned e1RM, PR, frequency, adherence) pass in TypeScript and SQL from one fixture file, including AC03: 1,920 kg·reps and e1RM 101.333… | yes | **One file:** `packages/domain/fixtures/ac03-training.v1.json` (fixtureVersion 2, sha256 `9a8e952f…90d4e3`). It holds 16 set vectors, 3 session vectors, 5 record, 5 summary, 8 previous and 4 adherence vectors. **TypeScript:** `packages/domain/src/fixtures.test.ts`. `pnpm --filter @fitlog/domain test` gives `ℹ tests 225 · pass 225 · fail 0`; the tests include "training.v1 record vectors match trainingRecords (PRs, versioned e1RM; AC17 next-best after delete and edit)", "training.v1 summary vectors match trainingSummary (volume, frequency, muscle allocation; AC03; AC17 recompute)" and the adherence vectors. **SQL:** `scripts/backend/sql/training-fixtures.sql` reads the same bytes in a rolled-back transaction and gives `training.v1: 16 set vectors and 3 session vectors passed in SQL; 5 record, 5 summary, 8 previous and 4 adherence vectors passed`, with the sha256 received unchanged. **AC03 values:** set `ac03-working-80x8` gives e1RM `101.333333`; session `ac03-session` and summary `ac03-day-summary` give `1920` kg·reps with the 40×10 warm-up excluded, frequency 1, and Chest and Triceps 960 each. The same values come from the real RPCs, `verify-history.mjs` "AC03: 3 x 80 x 8 and a 40 x 10 warm-up read back as 1,920 kg.reps, e1RM 101.333333, frequency one, the same on a second read". **Versioned e1RM:** every record names `e1rmFormula: 'epley.v1'` and is keyed per exercise version (bench v1 and v2 are kept apart). Both runners list the required vector ids, so a missing vector fails the run. Fresh replay: [replay-verify.txt](../../../evidence/MB-4/replay-verify.txt). |
| AC02: the previous occurrence is the latest earlier completed work, never the current draft (test) | yes | **Fixture** `previousVectors` (TS and SQL): `ac02-previous-plan-day`, `ac02-last-chest-without-date`, `ac02-draft-excluded-by-status` (an in-progress 200 kg draft, a deleted and a discarded session), `ac02-strictly-before-same-instant` (the same instant written at +05:30), `ac02-no-match`, `ac02-identical-start-tie-break` and `ac02-muscle-trimmed-any-case` ("  BACK " matched on the pull-up beside the bench). **Server** `verify-history.mjs`: "AC02: the previous chest session is found without its date; the draft, a discarded and a deleted session are never it". It covers exclusion by id and by status (unnamed), strictly before, by exercise, every criterion at once, a muscle from another exercise of the session, and no match → null, and it returns the sets for per-set comparison. "AC02: the plan-day lineage finds the last session of that day" also passes. **Phone helper** `previousPerformance` (what `WorkoutScreen` shows as "previous"): `training.test.ts` "previousPerformance (the workout screen's "previous") skips the draft, discarded and deleted sessions and deleted sets, is strictly before by instant, and breaks identical starts by the greater id". |
| AC17: deleting or editing the strongest set recomputes the next-best PR and the summaries, and a past session keeps its timestamps and duration unless explicitly corrected (test) | yes | **Fixture:** `ac17-delete-strongest-e1rm` (the record passes to the equal later set), `ac17-delete-two-strongest` (next best 116.666667), `ac17-edit-strongest`, `ac17-month-summary-after-delete` (4570) and `ac17-month-summary-after-edit` (5020), in TS and SQL. **Server** `verify-history.mjs`: "AC17: deleting, then editing, the strongest set of a session three days old recomputes the next-best record and the summaries; its times do not move". It checks e1RM 120 → 116.666667 → 101.333333 and volume 2040 → 1140 → 850, with `started_at`, `ended_at`, `local_date`, `pauses` and the 50-minute duration identical. "AC17: session.correct is the explicit change of a past session's times; it recomputes the local date and keeps a session-only history row" covers the explicit correction. "session.correct refuses a stale base, an active or deleted workout, bad or future times, pauses outside, and another member" checks each refusal with its message, and "…occurrence window: the planned day to seven days late" checks both window bounds. **Phone:** `apps/mobile/src/data/__tests__/history-corrections.test.ts` (9 tests) covers delete and edit keeping the times and duration while the records recompute. It also covers `correctWorkoutTimes` moving start, end, local date and pauses, queueing one `session.correct`, surviving a relaunch and syncing, and its refusals and window. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC02 | replay `fitlog_mb4_replay` and TypeScript, 2026-12-11 | pass for MB-4's backend and domain part | box 2 | no, QA-4 is the last prover |
| AC03 | replay and TypeScript, 2026-12-11 | pass for MB-4's part (volume, e1RM, frequency, adherence, same after a second read) | box 1 | no, QA-4 is the last prover |
| AC17 | replay, TypeScript and the Jest store test, 2026-12-11 | pass for MB-4's part | box 3 | no, QA-4 is the last prover |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` | **exit 1, on one test outside MB-4.** The coverage ratchet is verified. Touched-format: "the 13 touched JavaScript and TypeScript files match Prettier 3.6.2". Typecheck and lint pass. Domain: `ℹ tests 225 · pass 225 · fail 0`, exact coverage lines 97.54 %, branches 93.56 %, functions 97.42 % (thresholds 91.42 / 87.22 / 90.59, none lowered). Mobile: `Tests: 1 failed, 3355 passed, 3356 total`. The one failure is `src/features/gym/screens/__tests__/owner-screens.test.tsx` "O-08 renewal … continues the open membership": it expects `startsOn: "2026-12-06"` and gets `"2026-12-11"`. `MembershipFormScreen` takes today from `new Date()` (`defaultRenewalStart`, `renewal.ts:18`), and the fixture's membership ends on 2026-12-06. So the test fails on any branch from 7 December 2026, `main` included. MB-4 touches no gym file ([pnpm-check.txt](../../../evidence/MB-4/pnpm-check.txt)). The steps that the failure cut short were run on their own: `pnpm plan:test` 22 pass, `pnpm content:test` 75 pass, and `pnpm plan:build --check` "plan.json and board.html match GOALS.md" ([pnpm-check-rest.txt](../../../evidence/MB-4/pnpm-check-rest.txt)). |
| MB-4 suites and regression, fresh replay | `node scripts/backend/replay-history.mjs verify` | exit 0: "MB-4 replay: all 10 suites, the contract check and the training.v1 fixture check passed on a fresh fitlog_mb4_replay". The suites are history 11, logging 15, plans 36, schedule 26, snapshots 6, plans guards 9 groups, food 39, diary 11, food guards 10 groups and identity 37. Also `private.contracts matches … contract 0.7.0`, and training.v1 with 16 set, 3 session, 5 record, 5 summary, 8 previous and 4 adherence vectors (fixture sha256 `9a8e952f…90d4e3`). The replay was stopped, and no `fitlog_mb4` container or volume remains ([replay-verify.txt](../../../evidence/MB-4/replay-verify.txt)) |
| `backend:test` pieces that need no stack | `node --test scripts/backend/*.test.mjs`; `node scripts/backend/check-sql-sources.mjs` | 117 of 117 pass; "SQL sources verified: 35 migrations (34 unchanged since main@a9fba24fa048, 1 new)" |
| Mobile bundle | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 ([expo-export.txt](../../../evidence/MB-4/expo-export.txt)) |
| Types | `supabase gen types typescript --local --schema public --workdir <replay>` | `apps/mobile/src/data/database.types.ts` was regenerated from the replay: +9 lines, the three new RPCs. The mobile typecheck passes |
| Shared stack | none | 55321 was stopped when the run began and was never started or written. Every database step ran on the disposable `fitlog_mb4_replay` (582xx) |

`pnpm backend:test` as a whole was **not run against 55321**. It needs `20261213090000` applied there first, which is the integrator's step, and several of its older suites hard-code 55321. Its chain now ends with `verify-history.mjs`, and `pnpm backend:test:replay:history` runs MB-4's suite with the earlier member suites on a fresh replay.

### Shared stack
**Integrator:** apply `20261213090000_mb4_training_history.sql` to 55321 with `supabase migration up --local`, then run `pnpm backend:test`. Its chain now ends with `verify-history.mjs`. The migration recreates `private.apply_member_operation` on MB-5's version with one added branch (`session.correct`); the security reviewer diffed every earlier route and found them byte-identical. It adds no table and changes no grant on an existing object.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| AR-1 | `private.training_set_eligible_v1`, `external_set_volume_v1`, `epley_e1rm_v1` and the training.v1 fixture v1 (16 set and 3 session vectors) | yes. MB-4 builds on them unchanged. The fixture keeps every v1 vector. `no-eligible-session` moved into `sessionVectors` with `volumeKgReps: null`, so a sum over nothing is null, as 003 §4.13 says |
| MB-3 | Sessions and sets through `apply_operation_v1`, set delete and edit keep the session times, `workout_revisions` | yes; AC17's server check runs on MB-3's commands |
| MB-5 | The latest `apply_member_operation` router | yes; recreated with one more branch |
| MB-2 | Occurrences, `member_today()`, plan-day lineage, the `plans-harness` helpers | yes |
| SP3 | Contract package and manifest | yes; 0.7.0 adds the `training` module (`exerciseRecordsWireSchema`, `trainingSummaryWireSchema`), and `private.contracts matches the persisted section of contract 0.7.0` on the replay |

## Mutation checks
All were run once, each file was restored afterwards, and the suites were green after the restore.
- **Domain, 20 mutations, all caught** ([mutation-domain.txt](../../../evidence/MB-4/mutation-domain.txt)). Examples: an equal e1RM becomes a new record → the record vectors fail; a sum over nothing becomes 0 → the summary vectors; same instant accepted → the previous vectors; drafts count → the record vectors; today's pending counts as due → the adherence test; each `timeCorrectionProblem` guard → its own test; assistance as a load, or loads compared as whole kg → `records-edge-history`; each `previousPerformance` rule → its new test; a non-ISO time accepted, or the muscle not trimmed → their tests.
- **Store, 6 mutations, all caught** ([mutation-store.txt](../../../evidence/MB-4/mutation-store.txt)): the guard skipped, the occurrence not looked up, the local date not recomputed, the wrong base revision, an unknown id accepted, and the pauses not kept.
- **SQL formula functions on the replay, 14 mutations, all caught** ([mutation-sql.txt](../../../evidence/MB-4/mutation-sql.txt)). P1–P11 break one pure function each, and the fixture check fails. B1–B3 break both the pure function and the read's own filter, and both the fixture check and `verify-history` fail. P3 and P5 survived the first run, so the `records-edge-history` vector (fractional loads, an assisted set) was added and they are now caught.
- **Server guards on the replay** ([mutation-server.txt](../../../evidence/MB-4/mutation-server.txt)). 22 mutations, 18 caught, each by its named check, with `verify-history` green after the restore. Examples: the read owner filter removed → AC02/AC17 checks; the adherence occurrences unfiltered → the adherence check; the range cap, the muscle length guard, the replay fingerprint, the owner lock, the stale base, the status guard, each time guard, the occurrence window and its late bound, the history row, the swallowed pause message (V18), words such as `yesterday` taken as times (V19) and facts narrowed by exercise (V21) → their checks. Four survive, as documented in the file. V2–V4 are the read's second-layer filters (P1, P2, P9 and B1–B3 cover them). V22 removes the definer's early input check, which the pure function repeats, so it only saves a history read and cannot be observed.
- **Red runs:** [red-domain-fixtures.txt](../../../evidence/MB-4/red-domain-fixtures.txt), [red-verify-history.txt](../../../evidence/MB-4/red-verify-history.txt) (11 of 11 failed on a replay without the migration), [red-verify-fixtures.txt](../../../evidence/MB-4/red-verify-fixtures.txt), [red-domain-correction.txt](../../../evidence/MB-4/red-domain-correction.txt), [red-store-corrections.txt](../../../evidence/MB-4/red-store-corrections.txt) [red-review-fixes.txt](../../../evidence/MB-4/red-review-fixes.txt) and [red-muscle-trim.txt](../../../evidence/MB-4/red-muscle-trim.txt). `red-review-fixes.txt` runs the new review tests against the pre-fix bodies: AC02 "every criterion at once" fails, and "a start that is not a time" fails. `red-muscle-trim.txt` runs the padded-muscle vector against the untrimmed pure SQL function (`expected s3, got null`), then green.

## Review findings left open
Reviews: code-reviewer, security-reviewer and tdd-guide on `git diff main...HEAD`.

**Fixed after review:**
- The domain typecheck failed on a test literal (high).
- `previousPerformance` had changed with no test (high, tdd).
- The server swallowed its pause message, and its checks ran in a different order from the phone's.
- The server matched a muscle only on the named exercise when an exercise and a muscle were both given.
- The phone did not trim the muscle.
- Postgres accepted `yesterday` and `-infinity` as times. Both sides now take ISO 8601 instants only.
- `previous_session_read` checked its input only after reading the history.
- There was no test of the occurrence late bound, of another member replaying an operation id, or of the anonymous refusal code.
- The test that kept the pauses could not fail.
- The comment on the summary range was off by one.
- The pure SQL `previous_session_v1` did not trim the muscle; the vector `ac02-muscle-trimmed-any-case` now holds both sides to it.

**Left open:**
- low · security 1 · `session.correct` returns 42501 (403) for another member's or a missing workout, not 404. This is the same as every existing session route, and 003 already lists it as a known gap. It should move with the member-command error mapping, not in one route.
- low · security 2 · `training_records_v1(null)` and `previous_session_v1` aggregate the caller's whole history, or the history before `p_before`, on every call. There is no RPC rate limit yet (MB-1's `rate_windows`). The cost is bounded to the caller's own rows. Measure it when a member has a large history, and narrow the previous-occurrence query to an indexed `ORDER BY started_at DESC LIMIT 1` if needed (AR-1 R8, per-row function overhead, not measured).
- low · security 4 · `pauses` has no count cap and keeps extra keys, as the existing `session.update` does.
- low · security 3, partly fixed · times must now be ISO instants, so infinity is refused. There is no lower bound (such as account creation) and no maximum duration.
- low · code 6 · `WorkoutScreen` keeps the literal `kg·reps` after `formatMeasureNumber` (it now shows "— kg·reps" for a null volume). Switching to `formatMeasure` would drop a literal that the copy-literal baseline in the S4 and S7 files still lists. This is left for SC-1, which owns the screen.
- low · code 7 · neither side checks that a corrected [start, end] still contains the sets' `performedAt`. PRD 8.1 says the sets stay as they are, so a correction may leave a set outside the window. Product should decide whether that is wanted.
- low · tdd 2 · `trainingRecords`, `trainingSummary` and `previousOccurrence` have no screen consumer yet, and `ProgressScreen` still computes its own records with no tie rule. This is for the goal that wires Progress and History (SC-1/SC-2).
- low · tdd 5 · read-layer mutations V2–V4 survive alone, because the pure function underneath applies the same filter (it is a second layer). P1, P2 and P9 kill the pure layer, and B1–B3 show the suite catches the two together.
- low · tdd 6 · V16 (local date not recomputed) is caught by the database's own timezone trigger before the assertion runs.
- low · tdd 8 · nothing tests the phone's optimistic correction after the server refuses `session.correct` (40001 or 22023). The outbox's generic refusal handling (MB-3) applies.
- low · tdd 3 · two record rules (an assisted exercise is never a load, and loads compare exactly) were pinned after their code. They were found by the SQL mutation run.
- low · coverage floors were not raised: domain is at 97.54 / 93.56 / 97.42 against thresholds of 91.42 / 87.22 / 90.59. This is the same as earlier goals; the ratchet only forbids lowering.
- evidence honesty · the red in `red-domain-fixtures.txt` came from a working tree with `training.ts` stubbed, so commit 245ff13 alone would fail to import rather than fail 5 of 10.

## Left undone, and why
- Growth of the session snapshot on every operation (QA-1 F-15 / F-8e) is not addressed here; it is out of the boxes.
- An e1RM-per-day chart series, history filters and a calendar RPC are not built; no box asks for them, and the screens that need them (SC-1/SC-2) will say what shape they want.
- Load-0 bodyweight volume stays 0 (AR-1's rule). Whether bodyweight work should count toward volume is an owner question carried from AR-1.

## Found for other goals
- **Gym lane (the owner of `owner-screens.test.tsx`, G17/G19 screens):** "O-08 renewal … continues the open membership" depends on the clock. `MembershipFormScreen` uses `new Date()` for today, and the fixture's membership ends on 2026-12-06, so the test has failed on every branch since 7 December 2026. It needs a fixed clock or a fixture date relative to today. This is why `pnpm check` exits 1 here.
- SC-1 / SC-2: use `previous_session_v1` (with `p_exclude_session` set to the draft) and `trainingRecords`/`trainingSummary`, and call `correctWorkoutTimes` from the History edit screen. `ProgressScreen.tsx` should use `trainingRecords` instead of its own `Math.max` loop.
- MB-1 (rate windows): include the three history reads.

## Requests for other lanes' files
- **S3 (SC-1) `apps/mobile/src/features/training/WorkoutScreen.tsx`:** MB-4 changed one line. `sessionSummary(...).volume` is now `number | null`, so the label uses `formatMeasureNumber(summary.volume, 'kgReps')`. The touched-format gate then made Prettier reformat the whole file. SC-1 is blocked on MB-4, so nothing is editing it concurrently. 003 §8 allows a backend goal to ship the client change its contract change requires.
- **Shared `package.json`:** `verify-history.mjs` is appended to `backend:test`, and `backend:test:replay:history` is added.
- **Shared `packages/domain/src/index.ts`:** one line, `export * from './training.ts'`.
- **QA-9 `docs/evidence/QA-9/rpc-test-inventory.md`:** new §1.10 rows for the three RPCs and the `session.correct` kind, as docs/23 asks of a goal that adds an RPC.

## Decisions forced (for the tracker decision log)
- **Records compare exactly.** Loads compare at micro-kg (rounded to 6 places), e1RM as `load × (30 + reps)`, and volume as an exact sum. An equal value is not a new record: the earliest holder keeps it (performedAt, then set id; for volume, startedAt, then session id). Ids compare in code-unit order (`collate "C"`).
- **Rep records** key on the canonical load, with null for an unloaded set. Assistance is never a load, so an assisted exercise has no record.
- **The previous occurrence** matches the exercise lineage across versions, and a muscle on any exercise of the session, without case and trimmed. Identical starts go to the greater id.
- **History reads** are private definers with an explicit owner filter, behind public invoker wrappers, because AR-1's formula functions are (rightly) closed to `authenticated`.
- **`session.correct`** takes ISO 8601 instants only. It keeps the occurrence link and requires the new start inside the occurrence's day to seven days late. It writes one session-only `workout_revisions` row.

## Traps hit
- An invoker read cannot call AR-1's formula functions (they are revoked from `authenticated`), so the reads had to be definers.
- Postgres takes `'yesterday'`, `'now'` and `'infinity'` as timestamptz, but JavaScript's `Date.parse` does not.
- A custom exception raised with SQLSTATE 22023 inside a block whose handler catches `invalid_parameter_value` (also 22023) is caught and re-raised by that handler.
- `round(102.25, 0)` and `round(102.5, 0)` differ (102 and 103), so a "whole-kg" mutation needs `trunc`.
- `touched-format` reformats the whole of any touched file.
