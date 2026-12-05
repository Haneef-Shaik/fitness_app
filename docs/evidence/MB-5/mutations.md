# MB-5 guard mutation checks

Run: `node scripts/backend/mutate-food.mjs <replay dir>` on a disposable replay (`fitlog_mb5_replay`, 566xx), never the shared stack. 52 mutations; each breaks one guard, the owning suite must fail a check whose title contains the expected text, the original is restored byte for byte and the suite passes again. Raw output: [mutate-food-output.txt](mutate-food-output.txt).

| # | Mutation | Suite | Check that failed | Caught | Restored exactly | Green after |
|---|----------|-------|-------------------|--------|------------------|-------------|
| 1 | food.save ignores the base version | food | an edit creates the next version, keeps the older one readable and refuses a stale or future base | yes | yes | yes |
| 2 | food.save edits another member's food | food | another member cannot edit, delete, restore, copy from or favourite the data of a member | yes | yes | yes |
| 3 | food.archive ignores the base version | food | archiving a food hides it from the default search, keeps it findable, and blocks new logs until restored | yes | yes | yes |
| 4 | a meal logs the latest food version, not the one it names | food | an item edit needs the current revision, recomputes from the logged food version and keeps it | yes | yes | yes |
| 5 | an item edit without a version prices from the latest food, not the one it logged | food | an item edit needs the current revision, recomputes from the logged food version and keeps it | yes | yes | yes |
| 6 | scaling turns an unknown nutrient into zero | food | a food logged by quantity is scaled on the server, unknown values stay unknown, and the version is recorded | yes | yes | yes |
| 7 | millilitres log as grams for a gram-based food | food | no unknown density turns millilitres into grams, in either direction | yes | yes | yes |
| 8 | a household portion in another unit converts without a density | food | no unknown density turns millilitres into grams, in either direction | yes | yes | yes |
| 9 | an oversized amount is accepted | food | a bad quantity, an unknown portion or an oversized amount stores nothing | yes | yes | yes |
| 10 | any gap between stated and derived energy warns | food | a macro-energy mismatch warns and never changes the stated kcal | yes | yes | yes |
| 11 | an archived food can still be logged | food | archiving a food hides it from the default search, keeps it findable, and blocks new logs until restored | yes | yes | yes |
| 12 | a quick add with no value is stored | food | a quick add keeps blank macros unknown, is an estimate, and needs at least one value | yes | yes | yes |
| 13 | a quick add is not marked an estimate | food | a quick add keeps blank macros unknown, is an estimate, and needs at least one value | yes | yes | yes |
| 14 | a meal edit ignores the base revision | food | an item edit needs the current revision, recomputes from the logged food version and keeps it | yes | yes | yes |
| 15 | a deleted meal item can be edited | food | delete and restore take a base revision, a deleted item cannot be edited, and rows are never removed | yes | yes | yes |
| 16 | delete and restore ignore the base revision | food | delete and restore take a base revision, a deleted item cannot be edited, and rows are never removed | yes | yes | yes |
| 17 | a copy includes deleted items | food | copy appends new confirmed items with new ids, provenance, category and time of day kept, and never copies a deleted item | yes | yes | yes |
| 18 | a copy ignores the destination category | food | a whole day copies with a destination category, and food items copy their snapshot not a live link | yes | yes | yes |
| 19 | a copy id is no longer derived from the operation and the source item | food | copy appends new confirmed items with new ids, provenance, category and time of day kept, and never copies a deleted item | yes | yes | yes |
| 20 | a favourite may name a food the member cannot see | food | favourites are set and cleared idempotently and need a food or recipe the member can see | yes | yes | yes |
| 21 | a recipe edit ignores the base version | food | a complete recipe is not flagged incomplete and an edit makes the next version | yes | yes | yes |
| 22 | a recipe with an unknown ingredient value sums the rest and reports a figure | food | a recipe logged by servings or by cooked weight counts the snapshot and records its version | yes | yes | yes |
| 23 | a second target on a date replaces the first without confirmation | diary | a second target on the same date needs an explicit replace, which keeps the id and counts a revision | yes | yes | yes |
| 24 | a backdated target needs no confirmation | diary | a backdated target needs confirmation, and a future target does not | yes | yes | yes |
| 25 | a reused operation id with other input returns the old outcome | food | replaying a create returns the original outcome and a changed replay is refused | yes | yes | yes |
| 26 | another member's operation id is replayed | food | another member cannot edit, delete, restore, copy from or favourite the data of a member | yes | yes | yes |
| 27 | the diary counts an unknown value as zero | diary | AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative | yes | yes | yes |
| 28 | a negative remaining is clamped to zero | diary | AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative | yes | yes | yes |
| 29 | an incomplete value still gets a progress ratio | diary | a null-macro quick add is unknown in the diary, never zero, and an over-target item is allowed | yes | yes | yes |
| 30 | the average divides by every calendar day, not the days with a value | diary | AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative | yes | yes | yes |
| 31 | the earliest target is in force, not the latest | diary | AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative | yes | yes | yes |
| 32 | the diary counts deleted items | diary | AC18 fixture: unknown is not zero, an unlogged day is not logged, remaining may be negative | yes | yes | yes |
| 33 | a copy reprices a food item from the live food | food | a copy keeps the logged snapshot after the food changes, never repricing from the live food | yes | yes | yes |
| 34 | a copy may multiply a day without a limit | food | a day holds at most 500 meal items, so a copy cannot multiply a day | yes | yes | yes |
| 35 | a recipe ingredient keeps whatever its amount carried | food | a recipe stores only the validated fields of an ingredient amount | yes | yes | yes |
| 36 | a command may be any size | food | an oversized command or an endless dependency list is refused | yes | yes | yes |
| 37 | a save that changes nothing is treated as a new version | food | a save that changes nothing keeps the version and adds no revision | yes | yes | yes |
| 38 | authenticated may insert foods directly (the grant and an insert policy are both open) | food | a member cannot write the food tables directly, or take a version of another id | yes | yes | yes |
| 39 | authenticated may update meal items directly (the grant and an update policy are both open) | food | a member cannot write the food tables directly, or take a version of another id | yes | yes | yes |
| 40 | authenticated may insert nutrition targets directly (the grant and an insert policy are both open) | diary | a target never changes logged intake, and another member cannot touch it | yes | yes | yes |
| 41 | the food snapshot trigger is off | diary | AC15 food part: editing or archiving a food or recipe leaves logged meals unchanged | yes | yes | yes |
| 42 | the recipe snapshot trigger is off | guards | trigger snapshot_recipe_revision is missing or disabled | yes | yes | yes |
| 43 | food revisions may be rewritten (the append-only trigger is off) | guards | trigger guard_food_revision is missing or disabled | yes | yes | yes |
| 44 | a food version may change in place (the version guard is off) | guards | trigger guard_food_version is missing or disabled | yes | yes | yes |
| 45 | a meal item may change its source (the meal guard is off) | guards | trigger guard_meal_item is missing or disabled | yes | yes | yes |
| 46 | the food revision policy stops checking the owner | food | another member and an anonymous caller read none of the food tables or food reads | yes | yes | yes |
| 47 | the recipe policy lets any member read every recipe | guards | does not require the owner and a live session | yes | yes | yes |
| 48 | authenticated may truncate food revisions | guards | holds TRUNCATE on public.food_revisions | yes | yes | yes |
| 49 | anon may read the food favourites | guards | anon holds SELECT on public.food_favourites | yes | yes | yes |
| 50 | anon may run the food command | guards | is executable by anon or PUBLIC | yes | yes | yes |
| 51 | the diary summary runs as its owner, not the caller | guards | is security definer, but a read | yes | yes | yes |
| 52 | a meal item may name a food version that does not exist (the revision foreign key is gone) | guards | meal_items has no foreign key to | yes | yes | yes |
