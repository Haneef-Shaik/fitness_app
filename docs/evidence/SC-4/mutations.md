Mutation checks (SC-4), one line each: guard -> break -> failing test
data: member-store initialize defaults recipes/favourites for an old cache -> line replaced by a comment -> 'opens a cache written before recipes and favourites existed, with both empty' failed (1 failed, 4 passed)
Run by the tdd-guide sub-agent (sonnet) on 6 Dec 2026; each source file was restored with git checkout and the tree confirmed clean.
diary: dayFigures `known ?? 0` -> unknown shown as zero -> 4 failed (two dayFigures tests in food-diary.test.ts, two AC18 tests in food-diary-screen.test.tsx)
analytics: `kcal: n.known ?? 0` for a not-logged day -> 'draws a not-logged day as a gap' failed
analytics: logged day with no item stating energy `?? 0` -> SURVIVED (all green). Test added ('draws a logged day where no item states energy as incomplete with no value'); the same mutation re-run by me now fails 1 of 8
remainingLine: 'overAtLeast' branch dropped, and the incomplete-under-target guard removed -> 'says only at least over' failed
analyticsModel: incomplete branch dropped -> food-analytics.test.ts and analytics-screen.test.tsx failed
store: onlineWrite swallows the send error -> 2 'Save needs a connection' tests in food-drafts.test.ts failed
commands: submitFoodOperation bypasses store.onlineWrite -> 'a delivered command is not queued either, and the store then reloads' failed (only one). Screen-level tests were added to quick-add and custom-food: they refuse via onlineWrite and assert nothing is sent
CustomFoodScreen: save against `0` instead of existing.version -> 'saves against the version the member saw' failed
RecipeEditScreen: same -> 'edits against the version seen' failed
failureText returns the server message first -> 10+ tests failed across commands, quick add, targets, meal, portion, custom food, recipes
recipeDraftFrom: servings<=0 check dropped, and no-ingredients check dropped -> 'refuses zero servings' and two no-ingredient tests failed
not mutated: draft never reaches totals (covered by 'never change the diary totals, before or after a relaunch', food-drafts.test.ts)
Honest gap: the tests for food-diary.ts, food-commands.ts and the screens were committed together with their source, with no recorded red run. The recipe commands (recipe-commands.test.ts), the cooked-yield, isDate, category-rename, add-sheet reset and analytics null-energy cases were run red first.
offline relaunch: member-store initialize ignores the durable cache (saved forced to null) -> all 3 tests in offline-relaunch.test.ts failed (3 failed, 3 total); restored, then 3 passed
