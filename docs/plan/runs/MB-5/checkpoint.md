# MB-5 checkpoint (attempt 1, branch plan/mb-5-food-backend)

Resume from the first step not marked done. Never rewrite history; add revert commits.

## Facts
- Merged main 68293fb (MB-2 is on main: migrations to `20261206090100`). New migrations are `20261207090000` (guards) and `20261207090100` (commands).
- Ledger rows AC04, AC15, AC18: MB-5 is NOT the last prover in any of them (all end at QA-4). No ledger row is written; evidence goes in the handoff.
- Replay: `node scripts/backend/replay-food.mjs create|start|stop <dir>` (project `fitlog_mb5_replay`, 566xx, API `http://127.0.0.1:56621`). Scratch dir `/private/tmp/claude-502/s/599490142105/scratchpad/mb5/replay2` (running). A migration that is edited after being applied needs a new replay: stop, create into a new empty dir, start. Stop it with `... stop <dir>` when done.
- Lanes: S6 owns food migrations and screens. `packages/domain/` and `apps/mobile/src/data/` are S8's: the card names the contract (SP3), so domain additions are mine (new files, smallest edit to shared ones); data-layer changes go to the handoff as requests; tests for drafts go under `apps/mobile/src/features/food/__tests__/`.

## Design
- foods keep PK id; `version` + append-only `food_revisions`. recipes + recipe_revisions the same. meal_items gains food_version, recipe_id, recipe_version, portion, copied_from. Direct INSERT/UPDATE on foods, meal_items and nutrition_targets revoked: commands only.
- Commands via `apply_operation_v1` on MB-2's `apply_member_operation` (recreated with food kinds): food.save/archive, recipe.save/archive, meal.log/edit/delete/restore/copy, favourite.set, target.save.
- Reads: search_foods_v1, list_favourites_v1, recent_items_v1, copy_preview_v1, target_preview_v1, diary_summary_v1.
- Contract 0.4.0 (`packages/domain/contracts/0.4.0.json`).

## Steps
1. [done] Entry gate, merge main, replay script.
2. [done] Domain food/diary/targets, fixtures, tests (99 green), contract 0.4.0.
3. [done] Red SQL suites and red outputs in docs/evidence/MB-5.
4. [done] Migrations; verify-food (33), verify-diary (11), verify-food-guards (10 groups) green on the replay.
5. [next] package.json backend:test, verify-contracts against the replay.
6. Draft/offline tests in `apps/mobile/src/features/food/__tests__/`; screens adapted to commands.
7. Mutation harness `mutate-food.mjs` (replay only), evidence in docs/evidence/MB-5.
8. Reviews (code-reviewer, security-reviewer with the QA-2 text, tdd-guide; all `model: "sonnet"`).
9. Gates: pnpm check, fresh replay verify, expo export, handoff, remove the replay.

## Traps
- New public tables and functions default to PUBLIC/anon/authenticated grants: revoke explicitly.
- plpgsql variables that share a column name break `UPDATE ... = fn.var`: prefix variables (v_, t_).
- A refusal check must also assert the message, or it can pass for the wrong reason (meal.log entityId must equal payload.meal.id).
- Cleanup of synthetic accounts must delete the owner tables before profiles.
- Touched-format guard checks whole files: touching models.ts means reformatting it.
- Heredoc and complex Bash get refused here: write scripts to the scratchpad and run them.
