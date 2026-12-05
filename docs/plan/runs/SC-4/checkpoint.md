# SC-4 checkpoint (attempt 1, branch plan/sc-4-food-screens)

Resume from the first unchecked step. Commit after each.

- [x] 0 entry gate ok (MS-2, MB-5 Done); branch renamed; main merged (baba723); Figma frames saved in docs/evidence/SC-4/figma (14 PNGs, 412x915, only H-01 and H-08a have a light frame)
- [x] 1 data layer: database.types.ts regenerated, recipes + favourites loaded, saveMeal/saveTargets dropped
- [x] 2 all twelve screens built with kit-based tests: H-01 diary, H-02 meal, H-03 chooser (AddFoodSheet), H-04 search, H-05 portion, H-10 custom food, H-11 recipes (list + editor), H-12 copy, H-13 quick add, H-14 analytics, H-15 targets, H-16 categories
- [ ] 3 smoke release build exists (apk1/fitlog-app.apk, built before recipes/analytics); install on emulator-5554, explore real UI labels, script journeys (AC04 manual, AC15, AC18, offline draft) in docs/evidence/SC-4/tools/journey.mjs
- [ ] 4 mutation checks recorded in docs/evidence/SC-4/mutations.md (one so far)
- [ ] 5 final release build from final commit, captures both themes + side-by-side with Figma, journeys re-run, ledger, reviews (sonnet), pnpm check + expo export, handoff

Notes
- Shared stack 55321 already has MB-5 migrations 20261207090000/090100 applied (checked read-only).
- MS-2 scripts hard-code emulator-5556/fitlog-ms2: copy into docs/evidence/SC-4/ parameterised for emulator-5554.
- apps/mobile/package.json is rewritten by the build script: `git checkout apps/mobile/package.json` after every build.
- Deviations to record in the evidence README: no AI tiles, no Recents row, Figma light frames only for H-01, H-15 estimator not built, "Save as recipe" from a meal not built, categories stored on this device (no server table).
- Baseline file scripts/copy-literal-baseline.json: removed the three FoodScreen entries (shrink-only, now t()).
