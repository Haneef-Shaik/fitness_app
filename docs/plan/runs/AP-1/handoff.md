# Handoff — AP-1 · Manage programmes, exercises and custom foods        attempt 1 · plan/ap-1-manage-items · (HEAD in the result block)

**Outcome claimed.** Rename, copy, archive/restore and delete work for programmes, plan days, custom exercises and custom foods (server delete only for unused items, history never deleted), with confirmation first, archived items findable and restorable, and a near-duplicate exercise name warning. Both Done-when boxes are test boxes and are met. The phone journeys, the both-theme device captures and the light-token check are **not done** (see "Left undone").

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Rename, duplicate, archive and delete for programmes, plan days, custom exercises and custom foods each have a test asserting the command and the cache update | yes | Programmes and days: `apps/mobile/src/data/__tests__/member-store-manage.test.ts` (11 tests on the real store: `saveProgramme` rename, copy, day removed; `archiveProgramme`; `archiveDay`/`restoreDay`; `restoreProgramme`; `onlineDelete` sends the queue first, reloads and the deleted programme is gone, refuses while a change is queued) plus `features/manage/__tests__/programme-manage.test.tsx`. Exercises and foods: `exercise-manage.test.tsx`, `food-manage.test.tsx` (command payload, `baseRevision`, `onlineWrite`/`onlineDelete` reload, retry with the same operation id). Server side, 14 checks in `scripts/backend/verify-manage.mjs`, all green on a fresh replay (`docs/evidence/AP-1/replay-verify.txt`, "all 12 suites passed"). |
| Destructive actions confirm first, archived items can be found and restored, and a near-duplicate exercise name warns (tests) | yes | Confirm-first: each delete/archive/restore test asserts nothing is sent before Confirm and that Cancel sends nothing. Archived found and restored: Programmes screen Archived list, "Archived days" on the programme page, exercise library "Show archived" plus the archived look-alike notice, food search `Archived` scope (`food-search.test.ts`, `food-manage.test.tsx`). Warning: `similar-name.test.ts` (18), editor tests and the rename-sheet test in `exercise-manage.test.tsx`. |

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| (rows listed by `status.mjs show AP-1`) | none: AP-1 is not the last prover | n/a | this handoff | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo check | `pnpm check` (after merging main 9234e798) | exit 0; 239 suites, 4502 tests, ratchets verified (`docs/evidence/AP-1/pnpm-check.txt`) |
| Backend, fresh replay | `node scripts/backend/replay-ap1.mjs verify` (project fitlog_ap1_replay, ports 618xx, never the shared stack) | exit 0; 12 suites incl. manage (14 checks), `supabase db lint` zero, contracts match 0.12.0 (`replay-verify.txt`) |
| Backend scripts | `node --test scripts/backend/*.test.mjs` | 228 pass, 0 fail |
| Native export | `expo export --platform ios --platform android` | exit 0 (`expo-export.txt`) |
| Device | see `docs/evidence/AP-1/device-journeys.md` | partial: emulator before the phone instruction; phone attempt not completed |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| SC-2 | Programme/exercise screens, sheet and dialog kit, `useAction` | yes; restore via `programme.save archived:false` was a bug (server refuses it), fixed with `programme.restore` |
| SC-4 | Food screens, `food.save`/`food.archive`, `onlineWrite` | yes |
| MB-3 | `apply_member_operation` router | yes; recreated with the five new kinds (main's router is unchanged since MB-3, checked after merging main) |

## Mutation checks
- Backend: `mutations-backend.txt` (first run caught 23 of 25, two fixed by a new suite check, re-run caught) and `mutations-backend-final.txt` (all 25 caught on the final migration, restored byte-identically, suite green after).
- Client: `mutations-client.txt` + `mutations-client-2.txt` (`tools/mutate-client.py`): 24 + 10 mutations, all caught, for example: in-use code `23503`, delete sent at version 0, delete without confirmation (programme, exercise, food), `programme.restore` replaced by `programme.save`, archived day keeps its occurrences, `onlineDelete` not sending the queue first, operation id per input, 101-character rename, plan-day controls on an archived programme, archive without reload, archived food scope leaking.

## Review findings left open
Reviews run on sonnet (code-reviewer, security-reviewer, tdd-guide). Privacy checks P1-P5 and P3b all gave the corrected result, so no override text. No critical findings. Fixed: outbox-blind delete (high, `store.onlineDelete`), operation ids shared across inputs, no look-alike warning on rename, programme/day cell tests that only checked a mock (store tests added), day-delete and staff backend checks, case-insensitive id compare in the in-use guards, archived day startable through route params, `renamedFoodDraft` outside the action, archived-food edit left open (see below).
- LOW · migration `manage_exercise_delete` and `manage_food_delete` · only current programme/recipe rows are checked; revision snapshots keep a copy of a deleted item (stated in the migration header). Accepted: history is never rewritten.
- LOW · `CustomFoodScreen` · an archived food opens an editable form with Save enabled; the server refusal shows the generic failure panel. Not changed.
- LOW · security L2 · no grant-surface assertion (`has_function_privilege`) in the suite; the revokes are in the migration.
- INFO · copied envelope patterns echo a reused-id message across members (same as every sibling entry point); a sweep belongs to a security goal.
- MEDIUM · renaming an exercise leaves old programmes showing the old name (prescriptions hold a snapshot); intended, no UI note.

## Left undone, and why
- **Phone journeys, device captures in both themes, light-token check.** After the owner's instruction (phone, no emulator) another agent used the same phone at the same time, `pm clear` is not permitted on it and I made lock mistakes (`device-journeys.md`). Tooling is in `docs/evidence/AP-1/tools/` (`phone-run.sh` takes the phone lock, installs `com.fitlog.app.ap1journey`, uses `adb reverse`, restores settings). Emulator observations before the instruction are listed there.
- The in-use dialog fix (banner was below the fold) is covered by tests and built into APK `1ce5e8e7...` but not seen on a device.
- Goal-guard clause of `manage_exercise_delete` (`goals.exercise_id`) has no suite check or mutation (the FK also refuses).

## Found for other goals
- `day.save` on the server rebuilds the day and drops the `archived` flag (UI never edits an archived day); `schedule_programme` precondition ignores archived days.
- `pm clear` is denied on the shared phone; a journey harness needs a sign-out path or a per-run application id.
- Hindi copy in `manage-copy.ts` is unreviewed (OW-13).
- Sweep: reused-operation-id message and uncast dependency uuid in every command entry point (security I1).

## Requests for other lanes' files
Shared files touched under the card (it spans S4/S6/S8): `packages/domain/src/{models,plans,food,contract}.ts` and `contracts/0.12.0.json` + `manifest.json`, `apps/mobile/src/data/member-store.ts`, `lib/i18n/{en,hi}.ts` (spread of `manage-copy.ts`), `features/training/__tests__/train-fixtures.ts`, `features/progress/__tests__/member-fixtures.ts`, `features/food/__tests__/food-fixtures.ts`, `package.json` (`backend:test:replay-ap1`). Existing tests changed on purpose: `programme-screens.test.tsx` (restore asserts `restoreProgramme`; copy suffix is "(copy)"), `library-screens.test.tsx`, `custom-food-screen.test.tsx` (archive via Manage).

## Decisions forced (for the tracker decision log)
- Delete is a server hard delete only for unused items; in use means 23503 and the UI offers Archive instead (as a dialog). History is never deleted.
- Plan-day archive is a real `days[].archived` flag with `day.archive`/`day.restore`; day delete reuses `programme.save` without the day (backend check added).
- Programme restore uses `programme.restore` (the old client path was refused by the server).
- A delete waits for the outbox (`store.onlineDelete`): nothing is deleted while a change is still queued.
- Migration `20261220090000_ap1_manage_commands.sql`, contract 0.12.0.

## Traps hit
- `uiautomator` taps and `hidekeys` (BACK) misbehave on the phone: BACK with no keyboard leaves the screen. Another agent's journey shares the phone and types into the foreground app.
- A theme flip in the capture helper can recreate a screen and lose local component state (the in-use banner).
- Running two copies of a journey script against one device interleaves them; kill with SIGKILL, SIGTERM leaves children.
- macOS `sed` and the rtk hook: use python for edits.
