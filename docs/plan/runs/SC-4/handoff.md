# SC-4 handoff (attempt 2) - ready for verification, 4 of 4 Done-when boxes met

**Attempt 2 fix.** Attempt 1 failed verification on one standing rule: `apps/mobile/package.json` had the build-time `expo prebuild` rewrite committed in `ccf91ff` (scripts `android` and `ios` became `expo run:android` and `expo run:ios`), and this handoff wrongly said the file was unmodified. It is restored to main's version in commit `490af5e`; `git diff main...HEAD -- apps/mobile/package.json` is empty and `git diff main...HEAD --stat -- apps/mobile/package.json pnpm-lock.yaml` shows nothing. The APK was not rebuilt: the rewrite changes only two npm script lines, not the bundle, so the APK built from `6402cc8` (SHA-256 `7226ca23...`) stays valid evidence. The README's differences-from-Figma table was also corrected (header arrow vs Back link, four vs five tabs, light-theme colours, missing Best streak, Save not in header, and more).

Branch `plan/sc-4-food-screens`, lane S6. Evidence is in `docs/evidence/SC-4/` (start at its `README.md`). The release APK used for every device run was built from commit `6402cc885a8868a24a8a58f5601f7a925d90da07`, 52,507,469 bytes, SHA-256 `7226ca23165fc3db43da4dfa06092a9d8d0833bd7f903fcd1e8c14805447f667`. HEAD differs from that commit by one code comment in `RecipeEditScreen.tsx`, the `package.json` restore (`490af5e`) and evidence tooling and docs; none changes the bundle, so no rebuild was needed.

## Done-when boxes

| # | Box | Met | Evidence |
| --- | --- | --- | --- |
| 1 | Each listed screen exists with the §19.3 states and tests, every string through `t()` | yes | H-01 diary, H-02 meal, H-03 chooser (AddFoodSheet), H-04 search, H-05 portion, H-10 custom food, H-11 recipes (list and editor), H-12 copy, H-13 quick add, H-14 analytics, H-15 targets, H-16 categories, all in `apps/mobile/src/features/food/`; routes in `shell/routes.ts`. 204 tests in `src/features/food` and `src/data` (25 suites); whole mobile run in `pnpm check`: 95 suites, 2020 tests, all passing. The copy-literal guard passes (3 FoodScreen entries removed from the shrink-only baseline) |
| 2 | AC04 (manual), AC15 (food), AC18 through the UI on an Android release build | yes | `docs/evidence/SC-4/runs/final/capture-set/journey-diary.log`, `journey-food.log`, `journey-recipe.log` and `runs/final/journeys/journey-{diary,food,targets}.log`, all exit 0 on the APK above. AC18: empty day "Not logged", quick add 500 kcal with carbs and fat as dashes and "Known subtotal", 953 of 700 kcal says "253 kcal over target". AC15: custom food logged at 213 kcal, edited to a new version, logged again at 240 kcal, 953 in all, earlier item still 213 kcal. AC04 manual: manual meals count once in the totals |
| 3 | Unsaved meal draft survives an offline relaunch and never changes totals (journey) | yes | `runs/final/journeys/journey-offline.log` all PASS (exit 0). Screens opened: `shots/dark/diary-after-offline-relaunch.png` (saved Breakfast 953 kcal shown with the offline status icon), `draft-restored-offline.png` (Calories 321 and label back), `save-refused-offline.png` (the app's own offline message, draft kept). Totals stayed 953 until Save after reconnecting (then 1,274). Tests: `features/food/__tests__/offline-relaunch.test.ts`, one test per symptom, which fail when the durable-cache restore is disabled (`docs/evidence/SC-4/mutations.md`) |
| 4 | The screens in both themes sit beside their Figma frames in `docs/evidence/SC-4/` | yes | `docs/evidence/SC-4/compare/H-01.jpg` to `H-16.jpg` (twelve labelled side-by-side images: Figma frame(s), app dark, app light), the captures in `captures/`, the Figma frames in `figma/` with `INDEX.md`. Themes switched with `adb -s emulator-5554 shell cmd uimode night yes/no`. Every composite was opened and described in the README; the README says per screen what differs from Figma. All twelve screens have a Figma frame; only H-01 has a light one |

## Honest findings about box 3

The first partial reported two symptoms (saved day missing offline, Calories blank on a restored draft). Test-first investigation found no product bug: the store-level tests passed from the start, and the screenshot showed the driver had typed the label into Calories and an earlier driver step had left the emulator without a network. The tests are kept as regression guards and were mutation-checked. The journey driver was rewritten to verify field values and to restore the network in a `finally`. No app change was needed for box 3.

## Acceptance evidence

| Scenario | Evidence | Row written here? |
| --- | --- | --- |
| AC04 manual part | `journey-food.log`, `journey-diary.log` on the release APK | no, SC-4 is not shown as the last prover (`status.mjs show SC-4`: AC04, AC15, AC18 all open, proved by MS-5); the integrator or the later prover writes the rows |
| AC15 food part | `journey-food.log` | no (same reason) |
| AC18 | `journey-diary.log`, `journey-targets.log` | no (same reason) |

## Gates (re-run in attempt 2 on the restored tree)

- `pnpm check`: exit 0 (log ends "plan.json and board.html match GOALS.md"; mobile jest 95 suites, 2020 tests passed, 0 failed).
- `npx jest src/features/food src/data` in `apps/mobile`: Test Suites 25 passed, Tests 204 passed.
- Native export (`expo export`, Android): exit 0 on the tree before the one-comment change; the comment change cannot alter the bundle behaviour.
- Mutation checks: `docs/evidence/SC-4/mutations.md` (recipe commands, cooked yield, isDate, category rename, add-sheet reset, analytics null-energy, offline relaunch all fail under mutation). Honest gap, unchanged: many other food tests were committed together with their code, with no recorded red run.
- `git status` clean. `apps/mobile/package.json` was modified by `ccf91ff` and restored by `490af5e` (diff vs main empty). `main` has not moved from `cd9546e` (`git log HEAD..main` empty).
- `pnpm backend:test` not run: this branch changes no `supabase/` or `scripts/backend/` files, and that script defaults to the shared 55321 stack, which must not be touched.

## Reviews (sub-agents on sonnet)

- code-reviewer: no critical. Fixed: recipe edit dropped the cooked yield (high), add sheet kept a stale meal, ingredients in an unexpected unit were silently dropped, `isDate` accepted 31 February, renaming a default category to its shown label split its history. Second pass on the later delta (offline test, merge, driver): no critical, high or medium. Left (medium and low): a lost reply after a successful `meal.log` followed by an edit cannot be retried because the meal id stays while the operation id changes (server 40001 "already exists"); `confirmBackdate` is never sent for targets; MealItemSheet and CopySheet have no offline banner; some `+n` and chip labels (and "1 ingredients") are not templated for plural or Hindi word order; a restored draft saves against the newer version.
- security-reviewer (PRD 16.1 text first): no critical or high on both passes. Fixed: `cleanup.mjs` only deletes accounts matching `sc4-evidence-member-<8 hex>@example.invalid`; `seed.mjs` refuses a credentials path inside the repo; the evidence driver refuses a serial that is not `emulator-N`. Left: sign-out does not clear the local cache or drafts (SettingsScreen, another lane); error classification still matches server message text for the replace-confirm case.
- tdd-guide: see mutations.md. One surviving mutation (a logged day with no energy drawn as zero in analytics) got a test and now fails.

## Deviations from the Figma frames (full table in the evidence README)

No AI tiles (Snap a photo, Describe it), no Recents, no Barcode; H-02 has no "Save as a recipe"; H-11 has no recipe search; H-14 has no Custom range or split ring; H-15 has no Suggested/Manual switch, estimator or training-day and percentage switches; H-16 uses move and rename buttons instead of drag handles; the local catalogue is empty on the test stack so H-04 shows only the member's own foods.

## What changed in shared files (not this lane's)

`apps/mobile/src/data/database.types.ts` (identical to main), `data/types.ts`, `data/api.ts` (saveMeal and saveTargets removed, recipes and favourites loaded), `data/member-store.ts`, `data/MemberProvider.tsx`, `data/food-reads.ts` (new), `shell/routes.ts`, the `en.ts` and `hi.ts` spread lines, `scripts/copy-literal-baseline.json` (3 entries removed). Done under the orchestrator's instruction.

## Found for other goals

- Today: `TodayScreen` totals use `nutritionTotals`, count deleted meals, and the Today protein ring shows 0 for an unlogged day (AC18 on Today).
- Sign-out should clear the local cache and food drafts (SettingsScreen).
- Meal categories are device-only (H-16 stores them through a draft key); a backend table is needed to sync them.
- Server errors are untranslated; error classification matches server message text for the replace-confirm case.
- The food catalogue is empty on the test stack (content pass, G14.data).
- All Hindi in `food-copy.ts` is unreviewed (OW-13).
- `.gitignore` should ignore `docs/evidence/**/*credentials*`.
- Plural and Hindi word order are not templated (for example "1 ingredients").
- A lost reply after `meal.log` followed by an edit cannot be retried (server 40001 "already exists").
- MealItemSheet and CopySheet have no offline banner.
- Figma-only features not built: AI tiles, recents, barcode, estimator, "Save as a recipe", custom range (and recipe search, drag-to-reorder categories, Gym tab).
- Many food tests were committed with their code and have no recorded red run.

## Requests for other lanes' files

- Backend: a table for meal categories (H-16 is stored on the device through a draft key); translated server errors; a catalogue content pass.
- OW-13: all Hindi strings added in `food-copy.ts` are unreviewed.
- `.gitignore`: ignore `docs/evidence/**/*credentials*` (shared file, not done).

## Traps for the verifier

- To re-run on a fresh build: `docs/evidence/MS-2/build-apks.sh` (rewrites `apps/mobile/package.json` during the build; restore it, never commit it), then `zsh docs/evidence/SC-4/tools/run-all.sh <scratch dir outside the repo>`. The emulator must be `emulator-5554` with the local stack up. `SC4_JOURNEYS="diary food targets offline"` picks journeys.
- uiautomator taps need on-screen nodes; typing spaces into the search field can be autocorrected, so the journeys search the single token `SC4`.

## Disposable data

Every run seeded one `sc4-evidence-member-<8 hex>@example.invalid` member through auth and the API and deleted it with a read-back (404 and no rows); `cleanup.log` of both final runs is in `docs/evidence/SC-4/runs/final/`. No schema, policy, function or grant was touched. The stack was not reset, stopped or migrated.
