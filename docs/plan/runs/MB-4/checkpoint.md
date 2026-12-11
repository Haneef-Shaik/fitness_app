# Checkpoint — MB-4 · History, corrections and training analytics

Branch `plan/mb-4-history-analytics`, attempt 1. Replay: `fitlog_mb4_replay`, ports 582xx (`scripts/backend/replay-history.mjs`).
The shared 55321 stack is not touched (it was stopped when the run began and was not started).

## Done
1. Fixture v2 (`packages/domain/fixtures/ac03-training.v1.json`) with record, summary, previous and adherence vectors; TS runner
   red (`docs/evidence/MB-4/red-domain-fixtures.txt`), then `packages/domain/src/training.ts` and the `calculations.ts` changes green.
2. Migration `20261213090000_mb4_training_history.sql` (pure functions, read definers + public wrappers, `session.correct`, router),
   SQL runner v2, `verify-history.mjs`, `replay-history.mjs` (+ test), `package.json` wiring. Red on a replay of main
   (`red-verify-history.txt`, `red-verify-fixtures.txt`), green after `migration up` on that replay.

3. Domain operation kind `session.correct` + store `correctWorkoutTimes` (test first; red evidence
   `red-domain-correction.txt`, `red-store-corrections.txt`), `WorkoutScreen.tsx` null-safe volume label.
4. Contract 0.7.0 (training module in contract.ts/index.ts), snapshot + manifest, `database.types.ts` regenerated
   from the replay (+9 lines, three RPCs), RPC inventory §1.10.

5. Mutation checks (domain 20, store 6, SQL 14, server 22 on the replay), review fixes (code, security, tdd), fresh replay
   verify, gates (`pnpm check` fails only on a clock-dependent gym test outside MB-4), expo export, handoff.

## Next
Nothing: handed back for verification (`docs/plan/runs/MB-4/handoff.md`).

## Surprises
- Reads had to be private definers behind public invoker wrappers: the AR-1 formula functions are (rightly) closed to
  `authenticated`, so an invoker read could not call them.
