# MB-3 checkpoint (attempt 1)

Branch `plan/mb-3-durable-outbox`, merged main e4cbec4 (MB-5 included) as the first commit.

## Done
- Step 1 domain rules, fixture, tests; 24 of 24 domain mutants killed (`docs/evidence/MB-3/mutations-domain-logging.txt`).
- Step 2 store hardening: owner-bound transport (member and gym outbox), failure classes, backoff, conflict review API, double-tap guard, `member-session.ts` wiring, offline open (3 s profile wait, no wait for first sync), sync-now overrides backoff. Fault tests in `apps/mobile/src/data/__tests__/`.
- Step 3 row-level encrypted cache (`cache-rows.ts`, `cache.native.ts`, legacy value migrated on first open). Web cache unchanged.
- Step 4 backend proof: `scripts/backend/replay-logging.mjs` + `verify-logging.mjs` (15 checks, replay project `fitlog_mb3_replay`, ports 567xx), 12 of 12 server mutants caught. No migration, contract stays 0.4.0. In `backend:test` and `backend:test:replay:logging`.
- Step 5 box-4 harness: `commit-benchmark*.ts`, `CommitBenchmarkScreen.tsx` (build flag `EXPO_PUBLIC_COMMIT_BENCHMARK=1`), `scripts/perf/commit-p95*.mjs`, procedure `docs/evidence/MB-3/commit-p95-procedure.md`. Emulator (`fitlog-mb3`, emulator-5558) release runs: before the row cache p95 105.6 ms, after 20.6 ms (indicative, emulator, not the reference device). Decision note `commit-p95-decision.md`. Box 4 is NOT met (no reference device).
- Reviews (code-reviewer, security-reviewer, tdd-guide, all sonnet) ran once; findings fixed except those listed for the handoff.

## Left, in order
1. Store mutation run (background, writes `docs/evidence/MB-3/mutations-store-logging.txt`; expects 42 of 42). Check `git status` for a mutated source afterwards (`git checkout` it if so).
2. Re-run `node scripts/backend/verify-logging.mjs <replay dir> http://127.0.0.1:56721` (replay dir `/private/tmp/claude-502/s/599490142105/scratchpad/mb3-replay`), also on the shared stack (default args), `node --test scripts/backend/*.test.mjs`.
3. Gates: `pnpm check`, native export, `pnpm backend:test` if the shared stack is level with main.
4. Handoff `docs/plan/runs/MB-3/handoff.md`, commit.
5. Cleanup: `node scripts/backend/replay-logging.mjs stop <replay dir>`; stop my emulator with `adb -s emulator-5558 emu kill` is FORBIDDEN, so end it via its background task or leave it and say so; delete `apps/mobile/android` only if gitignored (it is).

## Notes
- JDK 17 at /opt/homebrew/opt/openjdk@17. Never run bare adb; always `-s emulator-5558`.
- Root `test` script and gate scripts are pinned by the coverage ratchet: do not edit them. Perf tests live in `scripts/quality/commit-p95.test.mjs`.
