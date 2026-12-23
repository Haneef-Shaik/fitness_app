# Handoff — AP-3 · Progression engine: next session's targets, by rule        attempt 1 · plan/ap-3-progression-engine · 9708d274

**Outcome claimed.** A workout started from a plan with rules opens each ruled exercise with a proposed target and its reason; the member takes it or keeps their own numbers, and no performed set or plan is written. The third box (the DEC-17 ledger row) is moving to AP-5, which closes the row; AP-3's fixtures and results for it are recorded below and the row is untouched.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Linear, double progression through a rep range, an AMRAP top set, added time and bodyweight reps have shared vectors that pass in TypeScript and SQL; missed reps never advance the load; a stall proposes a deload | yes | 84 vectors in `packages/domain/fixtures/progression.v1.json`. TypeScript: `node --import tsx --test src/progression.test.ts` in `packages/domain`, 117 pass, 0 fail. SQL: `node scripts/backend/verify-progression.mjs <replay> http://127.0.0.1:65441` runs every vector through `private.progression_next` ("progression passed, 100 checks"). Mutations: `docs/evidence/AP-3/mutation-domain.txt` (35 of 35), `mutation-sql.txt` (24 of 24) |
| The starter programmes carry structured rules, the logger shows each target and its reason, the member can override it, and performed sets are never rewritten (tests) | yes | Starters: `content/programmes/starter-programmes.json` (version 2), `scripts/content/templates.test.mjs` "AP-3: every starter prescription that a rule can serve carries one", `catalogue.test.mjs` "AP-3: a programme rule must be a known kind". Logger: `apps/mobile/src/features/training/logger/__tests__/progression-logger.test.tsx` ("shows the target and why, and prefills it only once taken", "lets the member keep their own numbers", "offers no answer once a working set is logged", "is kept on the workout, queued as session.update, and leaves every performed set as it was"). Server: `verify-progression` "accepting writes the decision and no set and no plan", "the same accept sent twice applies once", "an answer against a stale workout is refused", "another member cannot answer for this one". Opt-in: `__tests__/prescription-rule.test.tsx` |
| The DEC-17 (MS-8) row has a pass result | **no** (moving to AP-5) | The coordinator is moving this box to AP-5, which closes the row. The card in this branch still lists it. AP-3's fixtures and results for the row are under "Acceptance evidence"; the row is left `open` |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-17 (MS-8), "Member P2 numeric fixtures and implementation verified" | disposable replay `fitlog_ap3_replay`, `node:test` and jest, 23 Dec 2026 | AP-3's part passes; AP-5's part not started | see below | no (AP-5 closes the row) |

AP-3's part, for AP-5 to cite when it writes the row:
- **Fixtures:** `packages/domain/fixtures/progression.v1.json`, 84 hand-written vectors, sha256 `3ca102af038a489f00600161c447f54912ac6e328232c853d653641906694bb4`.
- **TypeScript:** `packages/domain/src/progression.test.ts`, 117 pass, 0 fail.
- **SQL:** `scripts/backend/verify-progression.mjs` on a disposable replay, 100 checks pass (`docs/evidence/AP-3/replay-verify.txt`).
- **Guards:** `docs/evidence/AP-3/mutation-domain.txt` and `mutation-sql.txt`.
- **App:** `progression-logger.test.tsx` and `prescription-rule.test.tsx`.

## How it works
- **Rule** on the plan's prescription (`progression`: kind, version, `step`, `increment`, `incrementUnit`, `threshold`, `maxSeconds`). Optional, so old rows and caches parse.
- **State** on the workout's exercise instance (`progression`: action, reason, proposed, base, decision, evidence session and set ids, `amrapSetId`). Worked out once at start (`newWorkoutSession`), not at render.
- **Answer** is `store.updateWorkout` → `session.update`. No new operation kind; `apply_operation_v1` is not redefined.
- **Prefill** uses the target only once accepted (PRD 24.1: recommendations apply after acceptance).
- **Server:** migration `20261231090000_ap3_progression.sql`: `private.progression_next` (the SQL mirror; no route calls it), `private.plan_prescription` keeps the rule, `private.contracts` rows `days` and `instances` at contract 0.23.0.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0: mobile 340 suites, 6170 tests; domain 467 pass; lint, types, format, plan build check |
| CI scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| Backend unit | `node --test scripts/backend/*.test.mjs` | 314 pass, 0 fail |
| SQL sources | `node scripts/backend/check-sql-sources.mjs` | 62 unchanged, 1 new |
| Database | `node scripts/backend/replay-ap3.mjs verify` (fresh replay, ports 6544x) | all 40 suites passed, `db lint` no warning or error, `private.contracts` matches 0.23.0 (`docs/evidence/AP-3/replay-verify.txt`, run 1, commit `9708d274`) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | iOS and Android exported at `9708d274` (the final code) |
| Seed check | `pnpm content:seed-check` | fails in scenario 3 on this branch **and on unmodified `main`** (`18ffdc7c`), with identical output; scenarios 1 (which checks the starter templates), 2 and 4 pass. See "Found for other goals" |

`pnpm backend:test` was **not** run against the shared 55321 stack: that stack does not have this migration, and applying it there was out of bounds. The suites the replay runner does not list were run one at a time on a separate AP-3 replay (same file, run 2), before the stall-rule commits, which change only `progression_stalled` and `progression_next` and the domain engine: `verify-body`, `verify-inbox`, `verify-fixtures`, `verify-body-fixtures` pass; `verify.mjs` (hard-wired to 55321, and it writes `session.create`, so it reads the changed `instances` contract) passes from a scratch copy pointed at the replay, with one seed exercise inserted. `verify-push` is 12 of 13: the failing check calls the `push-dispatch-v1` Edge Function, which the replay excludes. `verify-photos` was not run: it needs `storage-api`, also excluded.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MS-3 / MB-2 | a workout keeps its own copy of the plan; live edits never change the plan | yes: the answer and the confirmed step are written to the workout only |
| MB-3 | `session.update` is applied once per operation id and refused when stale | yes: `verify-progression` |
| CT-1 | starter templates are accepted by the `days` contract | yes for the first seed-check scenario, with rules; see "Found for other goals" for the third |

## Mutation checks
Domain: 35 guards broken one at a time in `progression.ts`, each failing a named test (`docs/evidence/AP-3/mutation-domain.txt`, driven by a scratch script, not committed). SQL: `node scripts/backend/mutate-ap3.mjs <replay>`, 24 of 24 (`mutation-sql.txt`). App: removing the spread in `session-model.ts` `planFor` fails "keeps the rule when the exercise is grouped into a superset mid-workout".

## Review findings
Reviewers: code-reviewer, security-reviewer, tdd-guide (sonnet).

Fixed (commit `0cb3c005`): High, history read the first matching instance in a workout, so an ad hoc set could become the baseline; Medium, a carried step replaced the plan's own increment; Low, the editor allowed a longest hold under the planned one; nine test gaps (marked top set, override and accepted deload carried into the history, lowest load, extra sets, accepted time prefill, timed stall targets, step precedence, set order, plan-edit fields, pounds tolerance). Also found while fixing: a load within rounding of the target drifted the next step. A final pass reworded the "no earlier session" reason, which was false after a plan edit.

The stall-rule change (commit `85344296`, decision 7) was reviewed again by code-reviewer. Fixed in `cf2380d8`: Medium, an all-out set added beyond the prescribed ones could be much lighter and still advance the load (present before the change); Low, TypeScript and SQL disagreed for a set exactly 0.005 kg under the target.

Left open:
- Low · `packages/domain/src/progression.ts` `nextTarget` (and the SQL mirror) · a decline or accepted deload on a workout where no working set of the exercise was then logged is not remembered, because there is no attempt to read. Declined-and-skipped therefore does not reset the streak.
- Low, pre-existing · `20261221090000_ap2_session_relink.sql:117` · `programme.save` and `session.*` have no payload size cap (the food and manage paths do).

## Left undone, and why
- DEC-17 row: AP-5 closes it (box 3).
- No phone or emulator run: no box asks for one. The card reuses `AiProposalCard` (docs/22 violet "coach proposes").
- Hindi strings are unreviewed (OW-13), like the rest of the catalogue.
- `verify-push` Edge Function check and `verify-photos`: not run on a replay (see Gates).

## Found for other goals
- **No starter-programme picker in the app** (`authPlanStarters` says they are not available), so the starters' rules reach a member only once a picker exists. A member opts in today through the prescription sheet.
- **`pnpm content:seed-check` is broken on `main`.** Run on an exported copy of `main` at `18ffdc7c` (no AP-3 change) on 23 Dec 2026, scenario 3 ("member-owned other-version") fails exactly as on this branch:
  ```
  seed-check-replay failed:
  - the member-owned other-version run failed for another reason: psql exited 3:
  psql:<stdin>:24: ERROR:  A new exercise starts at version 1
  CONTEXT:  PL/pgSQL function private.guard_exercise_version() line 16 at RAISE
  ```
  `private.guard_exercise_version` (migration `20261206090000`) now refuses the row the check plants, before the seed's own refusal is reached. It belongs to the content/seed goal (CT-1's check).
- Repeating a workout from history builds a plan with no rules.

## Requests for other lanes' files
- Lanes touched: S4 (i18n, Train), S3 (logger screens), S8 (domain, data, migration), `scripts/backend/`, `scripts/content/` and `content/`.
- Shared files: `package.json` (`backend:test` now ends with `verify-progression.mjs`; new `backend:test:replay-ap3`), `packages/domain/src/index.ts` (one export).
- **Integration:** (1) the shared stack needs `20261231090000` applied before `pnpm backend:test` passes. (2) The branch sits on `main` `f9422bf6` with 0.23.0 regenerated over 0.20.0; after PL-11 and AI-1 merge, regenerate `0.23.0.json` and its hash again, and if either changes `days` or `instances`, the two `update private.contracts` statements in the migration too (they replace the whole schema).
- **Contract number:** the manifest accepts a gap (`manifestProblems` only requires strictly increasing versions), so 0.23.0 can stay although 0.22.0 is unused; nothing needs renumbering for the gap. It does mean a goal that merges **after** AP-3 cannot use 0.21.0 or 0.22.0: if PL-11 (0.21.0) is not merged first, it must renumber above 0.23.0. If 0.22.0 is preferred for AP-3 instead: set `CONTRACT_VERSION`, delete `0.23.0.json` and its manifest entry, run the domain snapshot script, and update the two "0.23.0" comments in the migration.

## After verification, before merge (23 Dec 2026)
The verifier passed `d9918439`; these three changes follow it. The branch was then rebased onto `main` `f9422bf6` (G18.join, G21.app); the verified commits are kept on the local branch `plan/ap-3-verified-d9918439`.
- **Gym template editor (G21.app).** Templates carry no rules (`templateSavePayloadSchema` and `private.gym_template_rx` refuse `progression`), so `TemplateForm` passes `unit={null}` to `PrescriptionSheet`, which then shows no rule fields and adds no rule. Test: `programme-screens.test.tsx` "offers staff no progression rule, and saves no progression" (failed before the change).
- **Tolerance.** SQL now rounds every 0.005 kg comparison to six places, as TypeScript does. Two vectors failed on the replay before the change; two SQL mutations pin it.
- **Double progression.** A vector pins the reading in decision 7: accepted 10, nine done three times in 8-12, holds and is not a miss.
- **Contract.** 0.23.0 regenerated over `main`'s 0.20.0 (sha256 `3c917a776058e9d7e06fd1a519f9fa21265d928582d933e6178dbfb4d3085597`). Regeneration over PL-11 and AI-1 is the integrator's.
- **Gates on the rebased code:** `pnpm check` exit 0 (mobile 340 suites, 6170 tests; domain 467 pass), CI scripts 131/0, backend unit 314/0, `replay-ap3 verify` 40 of 40 with lint and contract clean, SQL mutations 24 of 24, iOS and Android export.

## Decisions forced (for the tracker decision log)
1. A target is proposed at start and applied only when accepted; an answer closes at the first working set.
2. The AMRAP set is marked on the workout's exercise (`amrapSetId`), not as a new set field or type.
3. The equipment `step` is confirmed by the member and separate from `increment`. The editor prefills 2.5 kg barbell / 1 kg dumbbell (5 / 2.5 lb); starters leave it empty and the logger asks. A step confirmed in a workout is carried to later ones.
4. History: once an exercise has been done under a rule, only work under the plan as it stands counts; before that, any earlier work does. Editing sets, range, load, time or rule kind starts a new baseline.
5. A session with fewer sets than prescribed holds, and neither counts towards a stall nor breaks it.
6. Timed and bodyweight targets grow from the weakest set performed (+5 s, +1 rep), capped by `maxSeconds` / the upper rep bound.
7. **Orchestrator decision, 23 Dec 2026** (under the owner's "decide for the project" instruction): a member who drops any prescribed working set below the accepted load or target has not met the target for that session, so it counts towards the three-attempt stall and eventually proposes the deload, taken from the accepted load. An explicit override or decline starts a new comparison baseline and is not itself a miss. Cancelled or incomplete workouts do not count. This changed one earlier vector: with fail, declined, fail, fail there is no deload yet.
   - How "target" was read: the accepted **load** for loaded work and the accepted **reps or time** for bodyweight and timed work (PRD 24.1's "load/target"). In double progression, reps under the accepted add-a-rep figure but still at or above the range's minimum are not a miss, since PRD 24.1 counts "failing required reps".
8. The all-out set of an AMRAP rule must be at the working load, also when it is an extra set.

## Traps hit
- The member store treats the same set values at the same instant as one tap: advance the fake clock between `logSet` calls.
- `jsonb_build_object` is STABLE: an IMMUTABLE plpgsql function using it fails `supabase db lint`.
- `verify-fixtures.mjs` takes a SQL path, not a replay directory, so it cannot be listed in a replay runner.
