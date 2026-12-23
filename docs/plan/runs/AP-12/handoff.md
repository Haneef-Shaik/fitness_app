# Handoff — AP-12 · Nutrition depth        attempt 1 · plan/ap-12 · 4055e570

Base: `main` at `38c19656`. Contract 0.31.0, migration `20270108090000_ap12_micronutrients.sql`.
The last code commit is `4055e570`; only this handoff changed after it.

**Outcome claimed.** Vitamins and minerals a source states are kept with their units, shown, scaled and summed without ever
turning an unknown into zero; no personalised nutrition suggestion can be offered without a recorded qualified review; and
K-08 matches the shipped food AI and offers withdrawal. Nothing was registered or spent, no key or paid source was used.

## What changed

- **Domain:** `micronutrients.ts` (11 names; `{amount, unit}` with unit `g`, `mg` or `ug`; an absent name is unknown);
  `micronutrients` on food, food draft and meal item; `suggestions.ts` (the review record, empty).
- **Database:** `micronutrients` on `foods` and `meal_items`; `food_save` accepts it (omitted keeps it, another reference
  amount drops it); a trigger derives each meal item's values from the food or recipe version it names, so log, edit, copy
  and AI confirmation carry it and no client can state it. A recipe states a value only when every ingredient does.
- **Sources:** Open Food Facts through the barcode flow (`*_100g`, stored in g), and optional label entry on custom foods.
- **Screens:** scanned product, portion preview, day totals on the diary ("known from 1 of 2 items"), custom food, K-08.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Available micronutrients carry their source units and nullability, and unknowns never become zero (tests) | yes | `packages/domain/src/micronutrients.test.ts`; `scripts/backend/verify-micronutrients.mjs` (10 checks, `node scripts/backend/replay-ap12.mjs verify`); `features/food/barcode/__tests__/off.test.ts` "parseOffProduct: vitamins and minerals"; `features/food/__tests__/micronutrients.test.tsx`; `custom-food-screen.test.tsx` "vitamins and minerals from the label"; `docs/evidence/AP-12/off-units.txt`, `mutations-database.txt`, `mutations-app.txt` |
| Any personalised suggestion needs explicit inputs, an explanation, the user's approval and a recorded qualified review | yes | The one personalised nutrition suggestion in the app is the A-08 target estimate. Inputs: the member's own setup answers plus the equation constant and weight typed on the screen. Explanation: "How we worked this out". Approval: nothing is saved until "Looks good" (`first-run-offers.test.tsx`, "shows a labelled estimate once…", now asserts no send before it). Review: `estimatesAllowed` needs the build flag **and** a record in `QUALIFIED_REVIEWS` for `TARGET_ESTIMATE_RULE`; the list is empty (`suggestions.test.ts`; `targets-flow.test.ts` "stays off with the flag set while no qualified review is recorded"). No review exists and none was invented |
| The AI permission screen (K-08) matches the shipped food AI and offers withdrawal (AI-3 follow-up) | yes | `features/settings/__tests__/ai-about-screens.test.tsx` "AiPermissionScreen (K-08)"; `AiPermissionScreen.tsx` reads `ai_food_status_v1` and writes `ai_consent_set_v1`, the two RPCs AI-3 shipped. Not captured on a device |

## Acceptance evidence

AP-12 is in no ledger row (`status.mjs show AP-12` lists none).

## Gates

`pnpm check`, the export, the script tests and the AP-12 replay ran on `4055e570`. The other suites and the database
mutations ran before it; it changed no migration (the replay suite only gained a `finally`).

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0: mobile 372 suites, 6682 tests, coverage 91.32 / 87.75 / 86.42 / 92.73 (floors 89 / 85 / 83 / 90); domain 487 tests, 98.14 / 95.06 / 98.24; plan board check |
| export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 |
| scripts | `node --test scripts/ci/*.test.mjs scripts/backend/*.test.mjs` | exit 0: 480 pass, 0 fail, 0 skipped |
| sources | `node scripts/backend/check-sql-sources.mjs` | 68 migrations verified, 1 new |
| AP-12 replay | `node scripts/backend/replay-ap12.mjs verify` (fresh project, ports 643xx) | all 6 suites (micronutrients 10, food 39, diary 11, food guards 10 groups, AI jobs 20, account 13), SQL lint and contract check passed |
| other suites touching meals or foods | each `verify-*.mjs` against the same replay project | `verify`, erasure 11, timezone 7, identity 37, manage 14, gym tenancy 370, gym link 49, gym join 33, gym challenge privacy 15, gym retention privacy 8: all passed |
| `pnpm backend:test` | not run: it targets the shared 55321 stack, which lacks this migration and was not changed | — |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| AI-3 | K-08 is stale and withdrawal lives on the AI history screen | yes; both ways now exist |
| AI-3 | `ai_confirm` logs through `meal_save` | yes; a suite check confirms the trigger covers it |
| MB-5 | A logged item is a snapshot; a food edit never changes it | held, and extended to micronutrients |
| SC-5 | Estimates are off behind a flag (DEC-14) | held, but the flag alone enabled them; a recorded review is now required too |

## Mutation checks

- Database, on the disposable replay only: `node scripts/backend/mutate-ap12.mjs <replay dir>`, 11 of 11 caught, restored
  (`docs/evidence/AP-12/mutations-database.txt`).
- App and domain: 11 of 11 caught (`docs/evidence/AP-12/mutations-app.txt`).

## Tests that changed meaning

- `targets-flow.test.ts`: "flag `1` turns estimates on" now holds only with a review record passed in.
- `ai-about-screens.test.tsx`: the K-08 block is rewritten; it asserted "Not in this version yet" and no control.
- `off.test.ts`: the whole-product equality gained `micronutrients: {}`.

## Review findings left open

Reviews: code-reviewer, security-reviewer, tdd-guide (Sonnet). No critical or high from code or security. The tdd-guide's
one high (the column-check assertion could not fail) is fixed, with a mutation. Fixed besides: a value moved to another
reference amount by the form, K-08 saying "never turned on" when the date was unreadable, a lost consent reply, a restore
recomputing a snapshot, "none listed" about a food that was not looked up, `≤`/`>` figures taken as amounts.

| Severity | Where | Finding | Why it is left |
|----------|-------|---------|----------------|
| low | `20270108090000…sql`, the two item helpers | No owner filter on `food_id`; `meal_resolve` checks access before the write | Needs another member to create a food with a deleted food's id |
| low | `ai_set_consent`/K-08 | The reworded notice idea was dropped so the text stays what version `ai-food-2026-12-23` records; it says withdrawal is "in AI history", and K-08 now offers it too | A wording change needs a new notice version |
| low | server `target.save` | Accepts `method: 'estimate'` from any caller; the review gate is in the client | The server computes no estimate; it stores the member's own numbers |
| low | tests | No direct test of the unit guard in `food_item_micronutrients`, of `api.ts` passing the column through, or of a named-portion preview | `select('*')` and a spread; the guard is unreachable through the RPCs as far as found |

## Left undone, and why

- No personalised micronutrient suggestion and no intake targets: both need a qualified review that does not exist.
- The catalogue (`food_source_usda`/`off`) carries five nutrients and no app screen reads it, so it got nothing.
- Barcode foods saved before this have no micronutrients, and a rescan uses the saved food. The member can type them in.
- Days, not ranges: `diary_summary_v1` and food analytics are unchanged.
- Meal items logged before the migration state nothing (no backfill).
- K-08 and the new screens were not run on a device or compared with a Figma frame; no box asks for it.
- The shared stack needs `20270108090000` applied before `pnpm backend:test` passes against it.
- Hindi strings are written but unreviewed (OW-13).

## Found for other goals

- Food goals: no app code calls `search_catalogue_v1`; when the catalogue becomes loggable, carry its micronutrients then
  (the source files would need rebuilding with them).
- `food.delete` checks only current recipe ingredients, so a food named by an older recipe revision can be deleted.
- OW-6 / DEC-14: a passed review is recorded by adding it to `QUALIFIED_REVIEWS` in `packages/domain/src/suggestions.ts`.

## Requests for other lanes' files

None requested; these were edited here with the smallest change the card needed: S5 `AiPermissionScreen.tsx` and its test;
S3 `features/auth/targets-flow.ts` and its tests; S4 `lib/i18n` (`en.ts`, `hi.ts`, new `micronutrient-copy.ts`,
`settings-copy.ts`); S8 `packages/domain` (`index.ts`, `models.ts`, `contract.ts`), `data/database.types.ts`
(regenerated); shared `package.json` (two script entries); `apps/mobile/.env.example` (one comment).
**For the integrator:** contract 0.31.0 must be regenerated over 0.28.0 and 0.30.0 if they merge first, and the `food`
row in `private.contracts` updated in this migration to match.

## Decisions forced (for the tracker decision log)

- Micronutrient names: sodium, potassium, calcium, iron, magnesium, zinc, vitamins A, C, D, B12, folate. Mass units only,
  no IU.
- A recipe or a day never shows a partial sum as a whole: recipes need every ingredient; days say from how many items.
- A stored value is never carried to another reference amount.

## Traps hit

- `guard_food_version` refuses any same-version update, so a test of a `foods` column check must name the next version.
- Open Food Facts `*_100g` is in grams (their data-fields document, cited in `docs/evidence/AP-12/off-units.txt`), whatever
  unit the pack used; pairing it with a milligram `*_unit` would be wrong by 1000×.
- The shared-stack AI spend cap: the new suite raises it for one check and restores it in a `finally`.
