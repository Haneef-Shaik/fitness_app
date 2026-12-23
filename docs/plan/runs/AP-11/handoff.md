# Handoff — AP-11 · Exercise substitution        attempt 1 · plan/ap-11 · cut from main 69b0bc0b

**Outcome claimed.** Swapping an exercise during a workout now suggests substitutes filtered by
equipment, movement and primary muscles with the reason each fits, the member chooses, and a swap keeps
the old sets under the old exercise while the substitute records under its own.

Client only: no migration, no contract change, no new route. The swap screen is the existing
`/exercises` route with `swapInstanceId`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Suggestions filter by equipment, movement and primary muscles and say why each fits; the member chooses (tests) | yes | `features/training/__tests__/substitution-model.test.ts` (filters, ranking, reasons) and `substitution-screen.test.tsx` (reason chips, each filter, nothing written until a press, English and Hindi). Mutation checks below. |
| Old performed sets are preserved, and the new exercise keeps its own history (test) | yes | `features/training/__tests__/swap-history.test.tsx`, over the real member store and live logger: sets stay under the old exercise, new sets go under the substitute (also after closing and reopening the logger), and `previousPerformance`, `trainingRecords` and `compareSessions` attribute each to the right one. |

## Acceptance evidence
No ledger row names AP-11.

## Two defects in the swap that was already on main
Both broke box 2. The logger position, reopening and the progress count were seen failing in
`swap-history.test.tsx` before their fixes. The Compare case first failed there at an earlier assertion,
so its own failure is shown by the mutation check below (the old filter restored), not by the red run.
1. After swapping the current exercise with sets logged, the logger stayed on the old (skipped)
   exercise, so the substitute's sets were recorded under it. `session/follow-swap.ts` moves it, and
   `openingIndex` covers reopening.
2. Compare left out the performed sets of the swapped-out exercise (`history-model.ts`, `keyed`), and
   the logger's progress count lost them (`logger-model.ts`, `setProgress`).

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0 on b135e0d7: mobile 351 suites, 6291 tests passed; coverage 91.07 statements, 87.38 branches, 86.15 functions, 92.49 lines |
| export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0: Android and iOS bundled, `Exported: .expo/export-native` |
| ci scripts | `node --test scripts/ci/*.test.mjs` | 131 passed, 0 failed |
| backend | `pnpm backend:test` | not triggered: nothing under `supabase/`, `packages/domain/`, `scripts/backend/` or `apps/mobile/src/data/` |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| SC-2 (E-05) | a swap keeps performed sets and adds a new instance | the data did; the logger position, Compare and the progress count did not (above) |
| CT-1 | every catalogue exercise has a movement, and its id is a UUIDv5 of its slug | yes; `movement-map.test.mjs` compares all of them |
| MB-3 / server | `apply_operation_v1` refuses an update that drops an instance with performed sets | read in `20261019122347_function_lint_cleanup.sql`; not re-run here |

## Mutation checks
Each guard was broken on purpose and restored; a named test failed every time.

| Guard broken | Test that failed |
|---|---|
| archived exercise offered; the exercise itself offered | `never offers the exercise itself, an archived one, or one with no shared primary muscle` |
| shared primary muscle not required | `filters by the primary muscles the member keeps selected` |
| movement filter removed; unknown movement counted as the same | `by default offers the same movement and a shared primary muscle, without the busy equipment` |
| equipment filter removed; busy equipment on by default | same test |
| suggestion shows the replaced exercise's history | `shows each suggestion's own last figures, not the replaced exercise's` |
| last muscle can be cleared | `narrows to the muscles kept selected, and never to none` |
| latest set taken by stored order; warm-ups counted | `carries each suggestion its own last performance, without warm-ups, latest set last` |
| each tie-break (type, history, other muscles, name) set to a constant | `breaks a tie by ...` (one per key) |
| logger does not follow the swap | `moves the logger to the substitute, ...` |
| logger opens on index 0 | `reopens on the substitute, not on the swapped-out exercise` |
| progress drops skipped exercises | `keeps counting the sets done on a swapped-out exercise` |
| Compare drops skipped exercises | `gives each exercise its own history, ...` |
| second press allowed | `takes one choice: a second press while the screen closes does nothing` |
| deleted set counted as performed | `does not count a deleted set as performed` |
| screen forgets the replaced exercise once it is gone | `does not change under the member when the unused exercise is replaced ...` |
| one movement changed in the generated map | `the committed movement map is exactly what the content generates` |

## Reviews
`code-reviewer` and `security-reviewer`: no critical, high or medium. `tdd-guide`: one high (reopening
the logger after a swap), fixed with a test. Its medium findings (ranking and warm-up tests) and the low
findings on set order, double press, grammar, the crash guard, memoisation, deleted sets and pounds are
fixed too.

## Review findings left open
- low · `substitution-model.ts` `lastDone` · history is per exercise version and load basis, as the
  logger's prefill is, so after editing an exercise its card shows "No earlier sets to compare yet".

## Left undone, and why
- No on-device captures: neither box asks for one, and the phone was not used. The screen has not been
  looked at on a device.

## Found for other goals
- `repeatPlan` still leaves out sets performed on a swapped-out exercise (an existing test pins that
  skipped exercises are left out).
- A substitute has no prescription (as before), so planned sets, rep range, rest and a superset pairing
  are not carried over.

## Requests for other lanes' files
None outstanding. Edited outside S4, because box 2 depends on it: `features/training/logger/LoggerView.tsx`
(3 lines) and `logger-model.ts` (`setProgress`), S3's logger. AP-3 also edits both files. A read-only
trial merge (`git merge-tree --write-tree`) of this branch with `plan/ap-3-progression-engine`
(db5646d6) and, separately, with `plan/ap-4` (78662dc9) reports no conflicts. The merged results were
not tested.

## Decisions forced (for the tracker decision log)
- The database has no movement pattern. The app bundles a map generated from `content/`
  (`node scripts/content/movement-map.mjs`; a test fails if it is stale). Adding the field to the
  exercise contract was not worth a change to every stored exercise snapshot schema.
- So a member's own exercise, and the local development fixtures (`20000000-...` ids), have no movement:
  they match by muscle, say "Movement not recorded", and are left out while "Same movement only" is on.
  **A device check against the development catalogue will show muscle-only matching; load the CT-1
  seed to see movement filtering.**
- The swap screen shows suggestions first; the full library is one press away ("Browse all
  exercises"). One step was added to the existing swap test in `library-screens.test.tsx` for that
  press; its assertions are unchanged.

## Traps hit
- The set pad is covered while the rest timer runs; a logger test must end rest and then wait
  `DOUBLE_TAP_WINDOW_MS` before the next Log set.
