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

## Notes
- JDK 17 is at /opt/homebrew/opt/openjdk@17 (not on PATH). arm64 android-34 google_apis image exists; AVDs fitlog-ms2, fitlog-test belong to others. Create `fitlog-mb3`, port 5558, always `adb -s emulator-5558`.
- Do not run bare `adb`.
