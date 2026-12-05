# SC-4 handoff (attempt 1) - PARTIAL, 2 of 4 Done-when boxes met

Branch `plan/sc-4-food-screens`. Lane S6. I ran out of turns before boxes 3 and 4 were finished; both are left unmet, with the exact reason below. `pnpm check` passes on the final commit (exit 0), after prettier on touched files.

## Done-when boxes

1. MET (by tests and review). All twelve screens exist with the §19.3 states, kit components and tokens, and every string through `t()` (the copy-literal guard passes; I removed the three FoodScreen entries from the shrink-only baseline). H-01 diary, H-02 meal, H-03 chooser (AddFoodSheet), H-04 search, H-05 portion, H-10 custom food, H-11 recipes (list and editor), H-12 copy, H-13 quick add, H-14 analytics, H-15 targets, H-16 categories. About 180 tests in `apps/mobile/src/features/food/__tests__` and `src/data/__tests__`.
2. MET on the Android release build, with one caveat. Release APK built by `docs/evidence/MS-2/build-apks.sh` from commit `bff0b58`, 52,501,229 bytes, SHA-256 `55d3a5949e10042f2b6e53c5916780d25e3456a61ac23e32b3e5de42636f9aaf`, installed on emulator-5554 (AVD fitlog-test, Android, 1080x2400, 100% text, local backend at 127.0.0.1:55321, cleartext patch for the local emulator only). Driven through the UI by `docs/evidence/SC-4/tools/journey.mjs` (log: `docs/evidence/SC-4/runs/2026-12-06/journey-*.log`, screens in `screens-dark/`).
   - AC18: `journey-diary.log` all PASS. An empty day says "Not logged", no zero is drawn; a quick add with blank macros shows "Breakfast, SC4 quick, 500 kcal", protein "30 g", carbs and fat as a dash with "Known subtotal".
   - AC15 and AC04 manual: `journey-food.log` all 6 PASS. A custom food (142 kcal per 100 g) is created, logged at 150 g (713 kcal total with the quick add), edited from the portion sheet ("Version 1" shown, calories changed to 160), logged again (953 kcal total), and the meal detail shows the earlier item still at 213 kcal and the new one at 240 kcal.
   - H-11: `journey-recipe.log` all PASS (recipe from the custom food, server prices it at 320 kcal per serving, listed).
   - Caveat: HEAD is later than the built commit. Changes after `bff0b58` are prettier formatting and one behaviour fix in `AddFoodSheet.tsx` (the meal chosen in the sheet resets when it closes), covered by a new unit test. The APK was not rebuilt, so the verifier should rebuild and re-run `zsh docs/evidence/SC-4/tools/run-all.sh <scratch dir outside the repo>` to confirm.
   - The ledger rows AC04, AC15 and AC18 are NOT written by me (I did not check that SC-4 is the last prover); the evidence above is for the integrator.
3. NOT MET. The offline-relaunch draft journey (`journey-offline.log`) shows real problems, not just script trouble:
   - After an offline relaunch the diary did not show the saved meals (the Breakfast row with 953 kcal was missing, "has Breakfast" FAIL). Possibly a load delay (I waited 8 s), possibly the cache not being shown offline. Needs investigation by the next attempt.
   - The restored quick-add draft had its label ("SC4 draft") but the Calories field was blank; the script expected 321. I did not establish why (a typing race in `adb input` is possible; a draft that persists only some fields is also possible; `useDraft` restores string fields only).
   - Passing parts: the draft label returned, Save offline was refused in the app's words, and after reconnecting, Save logged the meal and totals changed only then. The unit test "never change the diary totals, before or after a relaunch" passes.
   - Next step: rerun `journey.mjs offline` after rebuilding, then read `draft-offline.png` and `save-refused-offline.png` to see which fields came back.
4. NOT MET. `capture.mjs` (both themes through Settings > Appearance) failed at a `Back` tap, so there are no light captures and no side-by-side images. What exists: dark screenshots of 14 states in `docs/evidence/SC-4/runs/2026-12-06/screens-dark/`, the 14 Figma frames in `docs/evidence/SC-4/figma/`, and `tools/compose.py` ready to compose them. Next step: debug the Appearance navigation in `capture.mjs`, run `capture.mjs dark` and `light`, then `compose.py`. Deviations to list in the README: no AI tiles, no Recents row, Figma has a light frame only for H-01, H-15 estimator not built, "Save as recipe" from a meal not built.

## What changed in shared files (not this lane's)

`apps/mobile/src/data/database.types.ts` (regenerated), `data/types.ts`, `data/api.ts` (saveMeal and saveTargets removed, loads recipes and favourites), `data/member-store.ts`, `data/MemberProvider.tsx`, `data/food-reads.ts` (new), `shell/routes.ts`, the `en.ts` and `hi.ts` spread lines, `scripts/copy-literal-baseline.json` (3 entries removed). Done under the orchestrator's instruction.

## Reviews (all sub-agents on sonnet)

- code-reviewer: no critical. Fixed: recipe edit dropped the cooked yield (HIGH), add sheet kept a stale meal, ingredients in an unexpected unit were silently dropped, `isDate` accepted 31 February, renaming a default category to its shown label split its history. Left (medium and low): a lost reply after a successful `meal.log` followed by an edit cannot be retried because the meal id stays while the operation id changes (the server answers 40001 "already exists"); `confirmBackdate` is never sent for targets; MealItemSheet and CopySheet have no offline banner; some `+n` and chip labels are not templated for Hindi word order; a restored draft saves against the newer version.
- security-reviewer (with the PRD 16.1 text): no critical or high. Fixed: `cleanup.mjs` now only deletes accounts whose email matches `sc4-evidence-member-<8 hex>@example.invalid`; `seed.mjs` refuses a credentials path inside the repo. Left: sign-out does not clear the local cache or drafts (SettingsScreen, another lane); error classification still matches server message text for the replace-confirm case.
- tdd-guide: mutation results are in `docs/evidence/SC-4/mutations.md`. One mutation survived (a logged day with no energy drawn as zero in analytics); a test was added and the mutation now fails. Added: loadRecipes and loadFavourites tests, a test that no direct writer on foods, meal_items, recipes, nutrition_targets or food_favourites exists, and offline-refusal tests on quick add and custom food. Honest gap: most food tests were committed together with their code and have no recorded red run; the recipe commands, cooked yield, isDate, category rename, add-sheet reset and analytics null-energy tests were run red first.

## Found for other goals

- `TodayScreen` totals use `nutritionTotals` and count deleted meals; the Today protein ring shows 0 for an unlogged day (AC18 on Today belongs to the Today goal).
- SettingsScreen sign-out should clear `store` (local cache and food drafts) after a successful sign-out.

## Requests for other lanes' files

- Backend: a table for meal categories (H-16 is stored on the device through a draft key); translated server errors; a catalogue content pass.
- OW-13: all Hindi strings added in `food-copy.ts` are unreviewed.
- `.gitignore`: ignore `docs/evidence/**/*credentials*` (not done, shared file).

## Disposable data

Each run seeded one `sc4-evidence-member-<8 hex>@example.invalid` member on the local stack through auth and the API and deleted it with a read-back (404 and no rows); the last run's `cleanup.log` is in the runs folder. No schema, policy, function or grant was touched. The stack was not reset, stopped or migrated.
