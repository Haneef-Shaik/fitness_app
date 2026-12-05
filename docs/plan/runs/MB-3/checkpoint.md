# MB-3 checkpoint (attempt 1)

Branch `plan/mb-3-durable-outbox` (renamed from the worktree branch), merged main e4cbec4 (MB-5 included) as the first commit.

## Plan (steps, in order)
1. Domain: `packages/domain/src/logging.ts` (rest timer, superset order, set-commit rules, outbox failure classification) + fixture `live-logging.v1.json` + tests. Plate calculator fixtures too (box 3).
2. Store hardening: owner-bound transport (never sends under another account), classification (conflict / rejected / retry / auth pause), backoff with jitter, conflict review API, logout guard. Fault tests (box 1, 2, 3 backend-down).
3. Native cache: row-level incremental durable commit (session row + outbox row per commit), legacy blob migration, tests with the fake sqlite.
4. Backend proof on a disposable replay (ports 567xx): `verify-logging.mjs` (replay returns original outcome, changed input refused, stale base 40001, cross-account op id, second active session) + mutation checks. No new migration unless a real defect shows up.
5. Perf harness (opt-in route + script + procedure) and an emulator release-build run, labelled indicative. Box 4 stays unmet (no reference device).
6. Reviews (sonnet sub-agents, QA-2 text for security-reviewer), gates, handoff.

## Done so far
- merged main, installed deps, read MB-1/MB-2/MB-5 handoffs, router, store, caches, screens.
- Step 1 done: domain rules, fixture, 69 tests, 20/20 domain mutants killed.
- Step 2 done: store hardening, owner-bound transport (also gym outbox), profile-resolution; fault tests; 23/23 store mutants killed (docs/evidence/MB-3/mutations-store-logging.txt).
- Step 4 done: replay-logging.mjs + verify-logging.mjs (15 checks pass on replay fitlog_mb3_replay, API 56721), 12/12 server mutants caught (mutate-logging-output.txt). No migration, contract stays 0.4.0. Added to backend:test and backend:test:replay:logging.
- Step 3 (row-level cache) deferred: decide from the measured p95 in step 5.
- NEXT: step 5 perf harness (commit-benchmark runner + gated screen + scripts/perf/commit-p95.mjs + procedure), emulator fitlog-mb3 release build; then pnpm check, native export, reviews, handoff, stop the replay (node scripts/backend/replay-logging.mjs stop <dir> where dir=/private/tmp/claude-502/s/599490142105/scratchpad/mb3-replay).

## Notes
- JDK 17 is at /opt/homebrew/opt/openjdk@17 (not on PATH). arm64 android-34 google_apis image exists; AVDs fitlog-ms2, fitlog-test belong to others. Create `fitlog-mb3`, port 5558, always `adb -s emulator-5558`.
- Do not run bare `adb`.
