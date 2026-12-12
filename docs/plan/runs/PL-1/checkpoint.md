# Checkpoint — PL-1 hosted lint fix (12 December 2026)

State: done and ready for verification. Branch `plan/pl-1-hosted-ci-lint`; steps: local lint guard and tests, forward migration `20261216090000`, merge of current `main`, member_date and erasure_purge_rows added, retention isolation test and mutations, reviews (code, security, tdd; findings fixed), reproduction of every CI step on replay `fitlog_pl1ci_replay` (stopped and removed). Nothing left to resume except the owner's push, the hosted green run and branch protection. See `ci-lint-fix.md`.

---

# Checkpoint — PL-1 · Hosted CI green and main protected

| Field | Value |
|---|---|
| Attempt | 3, 3 December 2026 |
| Branch | `plan/pl-1-backend-diff` from `main` `af4027a` (attempt 2 was merged as `2422e52`) |
| State | Ready for the second hosted run. The `db diff` failure is diagnosed (the CLI's JSON summary depends on agent detection), fixed, and verified on Linux; CI failures now leave public annotations |

## Done
1. `scripts/ci/annotate.mjs` and its wiring into `backend-ci.mjs` and `workflow-guard.mjs`, built test-first (`a72a88d`).
2. Root cause reproduced with the Linux CLI on a disposable project; fixed with `--output-format json --agent no` (`5b7be44`); evidence in `docs/evidence/PL-1/attempt-3/` (`1dd384a`).
3. Review fixes (`f154e30`): 24 of 24 mutants killed.
4. Handoff (`794c8f0`).

## Next
1. The coordinator merges and pushes, then reads the annotations of the three runs on the new `main` head.
2. If all three are green, box 1 is met. Then the owner turns on branch protection (box 3), and the box 2 probe is rebuilt on that head.
