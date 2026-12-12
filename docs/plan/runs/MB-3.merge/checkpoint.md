# MB-3.merge checkpoint (attempt 1, branch plan/mb-3-merge)

Done:
1. Replay `fitlog_mb3merge_replay` (600xx): scripts/backend/replay-merge.mjs + test. Lint baseline on main: 12 functions, none mine.
2. Shared harness scripts/backend/logging-harness.mjs; verify-set-merge.mjs (11 checks, red then green); verify-logging retargeted.
3. Migration 20261218090000_mb3_set_merge.sql: private.apply_set_commit + router. Lint: no new findings.
4. Mutation set in mutate-logging.mjs (now defaults to the merge replay).

Next: store side (outbox-world fake server merge rule, domain rebase helper, store.applyAsCorrection), review-api.md, full backend suites on the replay, reviews, handoff.
Mutation run output (on the replay): scratchpad mutate-merge.txt (may be gone after a reboot; rerun `node scripts/backend/mutate-logging.mjs <replay dir>`).

Attempt 1 finished: all steps done, handoff written (docs/plan/runs/MB-3.merge/handoff.md). Evidence in docs/evidence/MB-3.merge/.
