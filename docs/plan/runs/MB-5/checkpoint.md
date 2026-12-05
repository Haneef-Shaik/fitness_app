# MB-5 checkpoint (attempt 1, branch plan/mb-5-food-backend)

All steps are done; the handoff is written at `docs/plan/runs/MB-5/handoff.md`. Nothing is left running: the replay was removed (`replay-food.mjs stop`, containers and volumes gone).

## Steps
1. [done] Entry gate, merge main, replay script.
2. [done] Domain food/diary/targets, fixtures, tests, contract 0.4.0.
3. [done] Red SQL suites and red outputs.
4. [done] Migrations; verify-food (39), verify-diary (11), verify-food-guards (10 groups) green.
5. [done] package.json `backend:test` and `backend:test:replay:food`; verify-contracts on the replay.
6. [done] Mobile: commands online, drafts, offline Save, screen tests.
7. [done] Mutation harness `mutate-food.mjs`: 52 mutations, all caught; evidence in docs/evidence/MB-5.
8. [done] Reviews (code, security, tdd; sonnet); critical/high none; follow-ups fixed or listed in the handoff.
9. [done] Gates: pnpm check, fresh replay verify, expo export, handoff.

## Traps
- Heredoc and complex Bash get refused here: write scripts to the scratchpad and run them.
- An edited migration needs a new replay (`migration up` cannot reapply it).
