# SC-4 evidence: Food screens

Goal SC-4, lane S6, branch `plan/sc-4-food-screens`. Everything here was produced on the machine and the build named below. Nothing was faked: a step that failed would show as FAILED in its log, and none did in the final run.

## The build and the device

| Item | Value |
| --- | --- |
| Release APK built from commit | `6402cc885a8868a24a8a58f5601f7a925d90da07` (merge of main into the goal branch) |
| Built with | `docs/evidence/MS-2/build-apks.sh` (Gradle release build; it adds a cleartext patch for the local emulator only and rewrites `apps/mobile/package.json` during the build, which is never committed) |
| APK size | 52,507,469 bytes |
| APK SHA-256 | `7226ca23165fc3db43da4dfa06092a9d8d0833bd7f903fcd1e8c14805447f667` |
| Device | emulator-5554, AVD `fitlog-test`, Android, 1080 x 2400, text size 100%, status bar shows the Wi-Fi/mobile signal when online and the signal-with-exclamation when offline |
| Backend | the local Supabase stack at 127.0.0.1:55321 (not reset, stopped or migrated), one disposable member per run (`sc4-evidence-member-<8 hex>@example.invalid`) deleted at the end with a read-back (see `runs/final/*/cleanup.log`) |
| Final HEAD | later than the built commit by changes that do not alter the app: one comment in `RecipeEditScreen.tsx` (`git diff 6402cc8..HEAD -- apps packages supabase` is that one comment) plus evidence tooling and docs. No app behaviour changed after the build, so no rebuild was needed |

## What was run on that APK

- `tools/run-all.sh <scratch dir outside the repo>` seeds the member, signs in, runs the journeys, captures both themes, composes the comparisons and cleans up.
- Journeys (`tools/journey.mjs`, driving the real UI through adb and uiautomator): logs in `runs/final/journeys/`, screens in `runs/final/journeys/shots/dark/`.
  - `journey-diary.log` AC18 (exit 0)
  - `journey-food.log` AC15 and AC04 manual (exit 0)
  - `journey-targets.log` over-target is "over", not a remainder (exit 0)
  - `journey-offline.log` box 3, the offline relaunch (exit 0)
- Capture set (`tools/capture.mjs`): `captures/` (24 PNGs, 12 screens, dark and light), logs in `runs/final/capture-set/`. Theme is switched with `adb -s emulator-5554 shell cmd uimode night yes` and `no` (the MS-2 `capture-shell.sh` method, not the in-app Appearance setting) and the app is relaunched between themes. Both runs say "0 failed".
- The capture set and the diary, food and recipe journeys came from one full run on this APK (`runs/final/capture-set/`). The targets and offline journeys came from a second run on the same APK (`runs/final/journeys/`), because the first run's targets and offline steps stopped on missing imports in the driver (a driver bug fixed in `b6c309b`; the app was not the cause).

## Box 3: an unsaved meal draft survives an offline relaunch (journey-offline.log)

All steps PASS on the release build. What each shows:

1. The diary shows Breakfast, "SC4 Rajma, SC4 Rajma +1", 953 kcal before the device goes offline.
2. A quick add draft with Calories 321 and the label "SC4 draft" is typed (not saved).
3. Wi-Fi and mobile data are switched off, the app is force-stopped and relaunched.
4. Opened screenshot `runs/final/journeys/shots/dark/diary-after-offline-relaunch.png`: the Food diary shows the saved Breakfast row, "SC4 Rajma, SC4 Rajma +1", 953 kcal, with the offline signal icon in the status bar, Lunch, Dinner and Snack "Nothing here yet".
5. Opened `draft-restored-offline.png`: the quick add form has Calories 321, Protein, Carbs, Fat and Fibre blank, Label "SC4 draft". The status bar shows the offline icon.
6. The diary totals still show 953 kcal, not 321 and not 1,274 (the journey checks for those numbers and fails if present).
7. Save is tapped offline. Opened `save-refused-offline.png`: the red message "You're offline. Your entries are kept here. Save again when you're connected." sits under the form, Calories 321 and the label are still there.
8. Network back on, Save logs the meal, and only then the total reads 1,274 kcal (953 + 321).

The first attempt's two worries (the saved day missing offline, a blank Calories field) were investigated test-first: `apps/mobile/src/features/food/__tests__/offline-relaunch.test.ts` has one test per symptom against the real member store with a fake durable cache and an unreachable transport. They passed from the start, so the app already behaved correctly; the earlier journey failures came from the driver (it typed the label into the Calories field, and an earlier offline step left the emulator without a network). A mutation check (disabling the durable-cache restore) fails all three tests, so they can fail. See `mutations.md`.

## Acceptance scenarios on the final build

- AC18 (`journey-diary.log`): an empty day says "Not logged" and no zero kcal is drawn. A quick add of 500 kcal with blank carbs and fat shows in Breakfast, protein "30 g", carbs and fat as a dash with "Known subtotal". Over target, the diary says "253 kcal over target" with 953 of 700 kcal, never a negative remainder (`journey-targets.log`).
- AC15 (`journey-food.log`): custom food (142 kcal per 100 g) created, logged at 150 g (213 kcal, 713 in all with the quick add), edited from the portion sheet (editor shows "Version 1"), logged again at 150 g as 240 kcal (953 in all). The meal detail keeps the earlier item at 213 kcal and shows the new one at 240 kcal.
- AC04 manual part: the same journey logs manual meals (custom food and quick add) and they count once in the totals. The AI text and photo parts are not in this goal.
- Recipes (`journey-recipe.log`): "No recipes yet" for an empty list, a recipe made from the custom food, listed at 320 kcal per serving (priced by the server, with the line "Some ingredient values are unknown, so this is a known subtotal").

## Box 4: both themes beside the Figma frames

Figma frames were fetched read-only (nothing in Figma was created, edited or deleted) into `figma/` (index with node ids in `figma/INDEX.md`). `compare/H-xx.jpg` puts the Figma frame(s) and the app in dark and light side by side, labelled in the image. Only H-01 has a Figma light frame; for all other screens there is one Figma frame (dark) next to both app themes. H-08a is only a light frame on another page and is not an SC-4 screen. All twelve composites and the matching captures were opened. What was seen, screen by screen:

| Screen | Figma frame | In the app on the release build | Deviations seen |
| --- | --- | --- | --- |
| H-01 Food diary (`compare/H-01.jpg`) | dark and light frames exist | Heading "Food" with an Analytics link, the date "Sunday, 6 December", Previous day / Next day chips, a Calories block "953 of 700 kcal", "253 kcal over target", "Known for 3 of 3 logged", a protein ring (56) with "56.1 of 120 g", "63.9 g left", Carbs and Fat shown as a dash with "Known subtotal", then Meals with a Categories link and the Breakfast row (953 kcal) | The Figma frame has a ring with a Today pill and search button, macro bars, an AI tile "Snap a meal", a "Your usual 6 pm shake?" suggestion, and a floating action button; none of these exist in the app (no AI tiles in this goal, no Recents). The app's top controls are the kit's text links and chips. Both themes use the volt-lime accent |
| H-02 Meal detail | dark frame (Lunch with four foods and a copy icon, "Save as a recipe", "Add food") | "Breakfast", the date, a Meal total card, each item with its kcal and protein and Edit and Delete buttons | The app shows "Estimate" on the quick add and a dash with a known subtotal where Figma shows all four macros; "Save as a recipe" is not built; the copy action opens from the screen, not an icon in the header |
| H-03 Add food chooser | dark frame (sheet with Snap a photo, Describe it, Search, Quick add, Recipes, Barcode, Recent) | Sheet "Add to Breakfast" with a Meal chip row and four rows: Search foods, Quick add, Recipes, New food | No AI tiles, no Barcode, no Recent in the app |
| H-04 Search | dark frame (search "paneer", list of five foods, "Can't find it? Create a food") | Search foods field (empty in the capture), chips All / My foods / Recipes / Favourites, two results "SC4 Rajma 160 kcal" and "SC4 Shake 320 kcal", "Can't find it? Create a food" | The local catalogue is empty on the test stack so only the member's own foods show; Figma has no Favourites chip and a search icon inside the field |
| H-05 Portion | dark frame (Paneer tikka, serving chips, a 1.5 stepper, macro tiles, meal chips, "Add to dinner") | Sheet "SC4 Rajma" with a "g" unit chip, Quantity 100, a preview card "160 kcal 8.7 g" with dashes for carbs and fat and the line "These values are a preview. The server recalculates them...", Meal chips, "Add to Breakfast", "Add to favourites", "Edit food" | Typed quantity field instead of a stepper, one unit because the food has no servings, an explicit preview note, extra favourites and edit actions |
| H-10 Custom food | dark frame (New food, Mom's rajma, per-100 g macros in a 2 x 2 grid, a servings list) | "New food" with Name, Brand (optional), a quantity basis (100, g / ml / serving chips), "Per 100 g" and Calories / Protein fields in one column (the rest below the fold) | Single column instead of a 2 x 2 grid; servings editing is below the fold and not shown in the capture; the capture is of the empty form where Figma shows a filled one |
| H-11 Recipes | dark frame (search field, four recipes with bookmark badges, a "New recipe" button) | "Recipes", one recipe card "SC4 Shake, 1 ingredients, Some ingredient values are unknown...", "320 kcal Per serving", and a full-width "New recipe" button | No search field in the app; one recipe versus four; the caption reads "1 ingredients" (the English plural is not templated yet); the button is full width rather than floating |
| H-12 Copy | dark frame (Copy lunch sheet: This meal / Whole day, To Today / Tomorrow / Pick a date, As, "Copy 4 items to Sun 4 Oct") | Sheet "Copy Breakfast": This meal / Whole day, To Today / Tomorrow / Other date, As (four meals), "This adds to what is already there. Nothing is overwritten.", "Copy 3 items to 6 Dec" | "Other date" instead of "Pick a date"; the app adds an explanatory line and a fourth meal chip |
| H-13 Quick add | dark frame (sheet over the diary: Calories 260, Protein/Carbs/Fat in three columns, Label, meal chips, "Add") | A full screen "Quick add", "Add to Breakfast", Calories 321, blank Protein, Carbs, Fat and Fibre, Label "SC4 draft" (the restored draft), a hint line below | A screen instead of a sheet; macros stacked one per row rather than three across; no meal chips, the meal comes from the entry point; this capture is of a draft in progress |
| H-14 Analytics | dark frame (Week / Month / Custom, "5 of 7 days", "2,180 avg", seven bars, "Average split" ring) | "Nutrition" with Week and Month chips, "Protein target hit 0 of 1 days", "Average calories 953 kcal, Over 1 logged days, Per calendar day: 136 kcal, Target 700 kcal", a seven-bar chart with only Sunday filled and the other days drawn as empty outlines, "1 of 7 days logged" | No Custom range, no split ring; the app states its denominators and draws not-logged days as gaps rather than zero bars; the data is one logged day so figures differ from Figma's mock |
| H-15 Targets | dark frame (Suggested / Manual, 2,300 kcal, three macro fields, training-day switch, percentage switch) | "Nutrition targets", "In effect since 6 Dec 2026: 700 kcal, Protein 120 g, Carbs -, Fat -", then empty Calories, Protein, Carbs, Fat, Fibre fields (below the fold) | No Suggested/Manual switch or estimator (not built), no training-day or percentage switches; the fields start empty and the current target is shown above them |
| H-16 Categories | dark frame (list of five categories with drag handles and a pencil, "Add a category") | "Meal categories", the explanatory text, a banner "For now this list is saved on this device only.", then one card per meal (Breakfast, Lunch, Dinner shown) with Move up, Move down, Rename and Remove buttons | Buttons instead of drag handles and a pencil; adding a category is a name field and an Add button below the list (below the fold, not in the capture), where Figma has an "Add a category" button; the banner states the on-device storage limit |

Light theme: in every composite the right-hand light capture uses the cream background, dark text and the dark-green accent for links and chips, and the same layout as dark. In the H-01 composite the Figma light frame and the app light capture are side by side; the app's light colours (cream background, dark olive ring) read the same family as Figma's, though the Figma frame uses a lighter ring track and its own tile styling.

## Limits and honest notes

- Several Figma frames are richer than what SC-4 builds (AI tiles, recents, barcode, estimator, "Save as a recipe", recipe search, Custom range); those are listed per screen above and in the handoff.
- Captures of H-04, H-11, H-12, H-13, H-14 and H-16 show real data from the disposable member created by `seed.mjs`; the member's foods are named "SC4 ...".
- The Hindi strings are unreviewed machine drafts (OW-13).
- The emulator is not a physical device: nothing here measures real-device performance.
