# MB-5 checkpoint (attempt 1, branch plan/mb-5-food-backend)

Resume from the first step not marked done. Never rewrite history; add revert commits.

## Facts
- Merged main 68293fb (MB-2 is on main: migrations to `20261206090100`). New migrations must be later than that.
- Ledger rows AC04, AC15, AC18: MB-5 is NOT the last prover in any of them (AC04 ends at QA-4, AC15 at QA-4, AC18 at QA-4). No ledger row is written; evidence goes in the handoff.
- Replay: `node scripts/backend/replay-food.mjs create|start|stop <dir>` (project `fitlog_mb5_replay`, 566xx, API `http://127.0.0.1:56621`). Scratch dir `/private/tmp/claude-502/s/599490142105/scratchpad/mb5/replay`. Stop it with `... stop <dir>` when done (containers and volumes removed).
- Lanes: S6 owns food migrations and screens. `packages/domain/` and `apps/mobile/src/data/` are S8's: the card names the contract (SP3), so domain additions are mine (new files, smallest edit to shared ones); data-layer changes go to the handoff as requests, the tests for drafts go under `apps/mobile/src/features/food/__tests__/`.

## Design (the suites encode it; the migration must match)
- foods keep PK id; add `version` (default 1) + `food_revisions` snapshot table (trigger, append-only). Direct INSERT/UPDATE on foods revoked: commands only. recipes + recipe_revisions the same. meal_items gains food_version, recipe_id, recipe_version, portion, copied_from; its nutrient columns remain the snapshot.
- Commands via `apply_operation_v1`: food.save/food.archive, recipe.save/recipe.archive, meal.log/meal.edit/meal.delete/meal.restore/meal.copy, favourite.set, target.save. Built on MB-2's `apply_member_operation` router.
- Reads: search_foods_v1, list_favourites_v1, recent_items_v1, copy_preview_v1, target_preview_v1, diary_summary_v1.
- Direct meal_items insert stays granted (mobile api.ts saveMeal uses it, S8 file), guarded by a trigger.
- Contract 0.4.0: foodSchema gains `version`, so `private.contracts` row `food` is updated by the migration.

## Steps
1. [done] Entry gate, merge main, branch renamed, replay script `replay-food.mjs` + test, replay started.
2. [next] Domain `food.ts` (schemas, portion scaling, recipe totals, energy mismatch, TDEE, diary summary) with fixtures and tests, red first.
3. Red SQL suites on the replay: verify-food.mjs, verify-diary.mjs, verify-food-guards.mjs (+ sql/food-guards.sql).
4. Migrations; suites green on the replay.
5. Contract 0.4.0 + verify-contracts; add suites to `backend:test`.
6. Draft/offline tests in `apps/mobile/src/features/food/__tests__/`; screens adapted.
7. Mutation harness `mutate-food.mjs` (replay only), evidence in docs/evidence/MB-5.
8. Reviews (code-reviewer, security-reviewer with the QA-2 text, tdd-guide; all `model: "sonnet"`).
9. Gates: pnpm check, fresh replay, expo export, handoff.

## Traps
- New public tables and functions default to PUBLIC/anon/authenticated grants (TRUNCATE bypasses RLS): revoke explicitly.
- Cleanup of synthetic accounts must delete my new owner tables before profiles.
- Touched-format guard checks whole files: touching models.ts means reformatting it.
