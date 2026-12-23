# Handoff — AP-5 · Small parity wins and imports        attempt 1 · plan/ap-5 · ac5b9107 (code and tests; later commits are docs and evidence)

**Outcome claimed.** A member can opt in to keeping the screen on during a workout, move one planned workout to another date, and bring history in from FitNotes, Strong, Hevy or a food CSV after seeing the units, time zone and duplicates. New sets use e1RM `epley.v2` (no estimate above 12 reps); every older set stays `epley.v1`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Opt-in keep-awake, one-off date reschedule, and e1RM v2 (no estimate above 12 reps, stored formula versions) each have tests, and old values keep their version | yes | Keep-awake: `features/training/__tests__/keep-awake.test.tsx`. Reschedule: `__tests__/schedule-plates-edit.test.tsx` and the `reschedule:` checks of `scripts/backend/verify-parity.mjs`. e1RM: `packages/domain/fixtures/e1rm-v2.v1.json` through `src/e1rm.test.ts` (TypeScript) and `private.epley_e1rm` (the `e1RM` checks of verify-parity, including the migration stamping existing sets v1) |
| FitNotes, Strong and Hevy workout imports and the food CSV import preview units, timezone and duplicates before saving (tests per format) | yes | Parsing per format: `packages/domain/src/imports.test.ts` with `fixtures/imports/` (column layouts from published export samples, see `sources.json`; the rows are made up). Screen per format: `features/imports/__tests__/import-history-screen.test.tsx` (units, time zone and preview for FitNotes, Strong, Hevy and food CSV). Duplicates per format: the same file, "shows a workout that is already imported" and "shows a workout at the same time as one logged here" for FitNotes, Strong and Hevy; "shows duplicates: already imported cannot be ticked..." for the food CSV. Server: verify-parity "a file imported a second time shows as already imported, whichever app made it" (Hevy, FitNotes, Strong) and "import food: once..." |
| The DEC-17 (MS-8) row has a pass result | yes | The row in `docs/plan/ACCEPTANCE.md`; see below |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-17 (MS-8), "Member P2 numeric fixtures and implementation verified" | disposable replay `fitlog_ap5_replay` and `node:test`, 23 Dec 2026 | pass | `docs/evidence/AP-5/replay-verify.txt`, `dec17-fixtures.txt` | yes |

What the pass rests on:
- **Progression (AP-3):** `packages/domain/fixtures/progression.v1.json`, 84 vectors, sha256 `3ca102af038a489f00600161c447f54912ac6e328232c853d653641906694bb4` (unchanged by this branch); TypeScript in `progression.test.ts`, SQL in `verify-progression.mjs`.
- **e1RM v2 (AP-5):** `packages/domain/fixtures/e1rm-v2.v1.json`, sha256 `6db6c935a5f02846d1722fbae9c22c651a1e211a4f012c24c70a0c7faaf2994d`; TypeScript in `e1rm.test.ts`, SQL in `verify-parity.mjs`.
- **Negative, replayed and concurrent cases:** verify-parity and verify-progression refuse bad and stale requests, apply a repeat once, and send two at once ("two different answers sent at once", "two moves of one workout sent at once", "the same save sent twice at once").
- No release build and no device was used. The row is a fixtures-and-implementation row, not a release scenario.

## How it works
- **Formula version** is stored per set (`performed_sets.e1rm_formula`). The migration stamps existing sets v1, then makes v2 the default. A `set.commit` with no version (an older app's queued set) is v1. The only other live path that inserts a set is the import, whose sets are new and take v2; edit, delete and restore keep the row's version. (`apply_member_operation_core` still holds a `set.commit` branch, which the router no longer reaches.)
- **Reschedule** is `reschedule_occurrence_v1`; the occurrence keeps its slot identity in `original_date`, so it is not generated again.
- **Keep-awake** is a preference on this phone, off by default (`expo-keep-awake`).
- **Import:** the phone reads the file; `import_history_v1(payload, false)` previews and `(…, true)` saves. Record ids are derived with an HMAC under a secret only the database holds, so a re-import writes nothing twice. Nothing is overwritten without the revision the member was shown.
- **Contract** 0.28.0, migrations `20270105090000`, `…090100`, `…090200`.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0 at `ac5b9107`: mobile 354 suites, 6336 tests; domain 515 pass (lines 98.45%, branches 94.01%, functions 98.11%); lint, types, format, coverage ratchet, plan build check |
| CI scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| Backend unit | `node --test scripts/backend/*.test.mjs` | 331 pass, 0 fail |
| SQL sources | `node scripts/backend/check-sql-sources.mjs` | 66 unchanged, 3 new |
| Database | `node scripts/backend/replay-ap5.mjs verify` (fresh replay, ports 6546x) | all 41 suites passed at `ac5b9107`, `db lint` no warning or error, `private.contracts` matches 0.28.0 (`docs/evidence/AP-5/replay-verify.txt`); later commits add only docs and evidence |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | iOS and Android exported |

`pnpm backend:test` was **not** run against the shared 55321 stack: that stack does not have these migrations, and applying them there was out of bounds. The disposable replay ran instead. No device or emulator run: the screens are covered by jest only.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| AP-3 | 84 progression vectors, TypeScript and SQL agree (handoff "for AP-5 to cite") | yes: re-run here |
| AP-3 | the DEC-17 row was left `open` for AP-5 to write | yes |
| QA-3 | no import surface exists (DEC-13 guard) | changed here on purpose: see "Decisions forced" |

## Mutation checks
- SQL: `node scripts/backend/mutate-ap5.mjs <replay>` (`docs/evidence/AP-5/sql-mutations.txt`), 22 of 22.
- App and domain: 15 of 15 (`docs/evidence/AP-5/client-mutations.txt`, driven by a scratch script, not committed).

## Review findings
Reviewers: code-reviewer, security-reviewer, tdd-guide (sonnet), on the diff up to `03fe2ea6`. The fixes after that commit were not reviewed again by a sub-agent; they are covered by the new checks and mutations.

Fixed: High, a 2,000-row food file hit the API's statement time limit (`docs/evidence/AP-5/review-findings-red.txt`); High, derived record ids could be guessed by someone who knows a member's auth id; Medium, unbounded database work from a crafted request, a check that answered late could be saved, FitNotes duplicates not flagged, a queued v1 set stamped v2, a lowercase zone refused the file; Low, a blank distance unit assumed, today's FitNotes workout refused before noon, long spreadsheet notes cut short, a replacement could move a workout into the future, date-only food rows gave the wrong error; test gaps.

## Review findings left open
- Low · `supabase/migrations/20270105090200_ap5_history_import.sql` `private.import_exercises` · importing again after renaming or archiving an exercise the first import made reuses it, even if the member now chooses another type for that name · it is the same record by design; changing its type would rewrite history.
- Low · same file, `private.import_workout` · a single workout of more than 1,000 sets passes the phone's check and is refused by the server with the general message · not a real training file.
- Low · `packages/domain/src/importPlan.ts` · a local time in the repeated daylight-saving hour is taken as one of the two instants · the file does not say which.

## Left undone, and why
- No export from a real FitNotes, Strong or Hevy install was tried. Localized column headers are not recognised (the file is refused as unknown, nothing is guessed).
## Found for other goals
- The `validate_member_record` triggers scan `pg_timezone_names` for every inserted row, which makes bulk inserts slow (about 2.3 s for 400 meals on a local stack). Imports save in batches to stay under the API time limit.
- Ledger row `DEC-13` (MS-3, passed) says no member route is an import surface. That was true on its date; `/import-history` now exists. The row was not edited.

## Requests for other lanes' files
None outstanding. Shared or other-lane files edited by this branch, for the integrator:
- `apps/mobile/src/lib/i18n/en.ts` and `hi.ts`: the only conflicts with `main` at `16e14085` (AP-4, AP-11, G19.cold, AP-7). Both are additive; keep both sides. This branch did not merge `main`, so the gates above are on base `9e3a745d`.
- Contract 0.28.0 and `database.types.ts`: regenerate after any other contract or migration merges first (AI-3, AP-6), and keep the `set` contract row with `e1rmFormula`.
- `private.apply_set_commit` is redefined by `20270105090000`. A later redefinition must keep the `e1rm_formula` handling.
- Code that builds a set for `set.commit` (for example AI-3's voice or draft paths) must send `e1rmFormula`, or the set is stored v1.
- `apps/mobile/src/features/gym/import/pick-import-file.ts` (gym lane) now exports a general `pickFile`; `pickImportFile` behaves as before.
- `package.json`, `pnpm-lock.yaml`: `expo-keep-awake`; `backend:test` also runs `verify-parity.mjs`.

## Decisions forced (for the tracker decision log)
1. The formula version is per set; history stays v1; a `set.commit` without one is v1. A record shows the version of the set that holds it.
2. A moved workout keeps its slot identity (`original_date`).
3. DEC-13 keeps imports as P2 scope, so the route guard in `no-invented-data.test.ts` now allows exactly `app/import-history.tsx`; any other import or health surface still fails it.
4. An import is saved in requests of at most 500 sets or 400 meals. Each request is atomic; a save cut short is finished by importing the file again.
5. FitNotes states no time: workouts are placed at 12:00 (today's at the present) and compared by date.
6. PRD 24.1 limit: 2,000 rows. A spreadsheet cell over 500 characters refuses the file.
7. Editing an imported meal later treats it as one serving, like any meal stored without a food.
8. `packages/domain/src/training.test.ts` now expects `epley.v2` to be accepted and `v3` refused, since v2 became a real version.

## Traps hit
- `pg_timezone_names` reads the zone files on every query; used per row it cannot fit an 8 s statement limit.
- Two mutation runs against one replay at once break a check in each other. The first rerun here overlapped; the replay was reset and `sql-mutations.txt` is from a later run on its own.
- A guard can be hidden by a later, stricter one: the 2,000-row mutation was first missed because the 1,000-set cap refused the same request. The check now spreads the rows and pins the message.
- `jsonb` `null` is not SQL `NULL` (`replaceRevision`).

Attempt 2 added rows for `reschedule_occurrence_v1` and `import_history_v1`, and AP-5 references on changed RPCs, to `docs/evidence/QA-9/rpc-test-inventory.md`, with untested cases named there.
Only docs changed after `ac5b9107`, the code and test commit the gates above ran on.
