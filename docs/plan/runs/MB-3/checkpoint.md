# MB-3 checkpoint (attempt 2)

Branch `plan/mb-3-durable-outbox`. Main (02c94c8, contract 0.6.0) merged without rebase. Owner approved split (b) on 6 Dec 2026: the phone p95 is MB-3.perf (lane You); MB-3 closes on boxes 1 to 3.

## Done
- Everything of attempt 1 (domain rules, store hardening, row cache, backend proof, benchmark harness; see the handoff).
- Merge of main, steps 2a (storage failure after a send) and 2b (assertSignedIn fails closed), `docs/evidence/MB-3/review-api.md`.
- Re-runs on the merged head: `pnpm check`, `pnpm backend:test`, the logging replay on 567xx (stopped, 0 containers, 0 volumes), native export, domain 24/24, server 12/12.
- Reviewers re-run (code, security with the QA-2 text, tdd; all sonnet). Fixed test first: exercises keyed by id and version in the row cache, a cache from before recipes and favourites, workout order kept on save, storage failures never shown as offline, an edit ends the double-tap window. Evidence `red-review-fixes.txt`.
- Store mutants: 56 (47 plus 9 new for the review fixes); result in `mutations-store-logging.txt`.

## Left
1. Confirm the store mutation run ended `56 of 56` and `git status` shows no mutated source.
2. Commit, then hand back (SubagentHandback) with the head SHA.

## Notes
- Never touch `docs/plan/ACCEPTANCE.md`, `status.json`, `activity.json`. No emulator. Server mutations only on the 567xx replay (none running now).
- Root `test` script and the QA-9 quality test list are pinned; the perf script test lives in `scripts/backend/commit-p95.test.mjs`.
