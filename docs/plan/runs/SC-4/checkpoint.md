# SC-4 checkpoint (attempt 1, branch plan/sc-4-food-screens)

Resume from the first unchecked step. Commit after each.

- [x] 0 entry gate ok (MS-2, MB-5 Done); branch renamed; main merged (baba723); Figma frames saved in docs/evidence/SC-4/figma (14 PNGs, 412x915, only H-01 and H-08a have a light frame)
- [ ] 1 data layer: regenerate database.types.ts (shared), load recipes + favourites, drop saveMeal/saveTargets
- [ ] 2 core screens test-first: H-01 diary, H-04 search, H-05 portion, H-13 quick add, H-10 custom food (create + edit), H-02 meal detail
- [ ] 3 smoke build + scripted journeys (AC04 manual, AC15, AC18, offline draft)
- [ ] 4 H-15 targets, H-12 copy, H-11 recipes, H-03 chooser, H-14 analytics, H-16 categories
- [ ] 5 final build, captures both themes + side-by-side, journeys re-run, reviews, gates, handoff

Notes
- Shared stack 55321 already has MB-5 migrations 20261207090000/090100 applied (checked read-only).
- MS-2 scripts hard-code emulator-5556/fitlog-ms2: copy into docs/evidence/SC-4/ parameterised for emulator-5554.
