# Handoff — MB-3.merge · Set conflicts per PRD §20.3        attempt 1 · plan/mb-3-merge · b02bcd2e

**Outcome claimed.** A `set.commit` with a new set id merges into a workout that moved on (no 40001), a same-set edit or delete and a finish still conflict, and the store has `applyAsCorrection(id)`: after review, the local version is written again on the server's current revision (new operation id, queue behind it rebased), never automatically; Keep server (`discardLocal`) is unchanged.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| `set.commit` with a new set id succeeds against a changed workout revision, with no 40001 (integration test with two devices on a disposable replay) | yes | `scripts/backend/verify-set-merge.mjs`, check "AC29: two devices log new sets from the same revision; both sets merge with no conflict" (device B commits at base 1, device A's commit at base 1 lands at revision 3, both rows present; replay returns A's original outcome; a queue of two merges in order). Run on the fresh replay `fitlog_mb3merge_replay` (600xx): `set-merge passed, 15 checks on http://127.0.0.1:60021` (`docs/evidence/MB-3.merge/replay-suites.txt`). Red first: commit 724a48a0 ("10 of 11 set-merge checks failed", every one with `Workout changed; review conflict`). Fix: migration `20261218090000_mb3_set_merge.sql` (`private.apply_set_commit`, router). The "two devices" are two independent operation chains from one revision under one member's token (the phone's outbox sends exactly that); the store side of the same scenario is `apps/mobile/src/data/__tests__/set-merge.test.ts` ("a set logged offline lands beside the other device's set"). |
| Same-set edits and deletes with a stale revision still conflict, and the store has an operation that applies the local version as a new correction on the current server revision after review (tests); `docs/evidence/MB-3/review-api.md` is updated | yes | Server: `verify-logging.mjs` "AC29: a stale base revision is refused for a workout finish, a set edit and a set delete, writes nothing…" and `verify-set-merge.mjs` "a same-set edit and delete need both revisions", "the device's queued finish is stale and conflicts; the reviewed correction on the current revision applies". Store: `store.applyAsCorrection` (`apps/mobile/src/data/member-store.ts`, `correction.ts`), pure rebase `packages/domain/src/rebase.ts`; tests `set-merge.test.ts` (25), `correction.test.ts`, `packages/domain/src/rebase.test.ts` (12). Review API: sections 1, 4, 5 of `docs/evidence/MB-3/review-api.md` rewritten (what merges, what conflicts, when Keep mine as a correction is refused, `CorrectionRefusedError.reason`). |
| `pnpm backend:test` passes and the contract is published if it changed | partly: see Gates | Not run on 55321 (I may not touch it; the integrator applies the migration and runs it). `verify-set-merge.mjs` is now in the `backend:test` chain right after `verify-logging.mjs`. Every suite of the chain that can run on a replay passed on the fresh replay except those listed under Gates. Contract: no schema or operation kind changed, so no bump: `contract.test.ts` passes inside `pnpm --filter @fitlog/domain test`, and `verifyContracts` on the replay says "private.contracts matches the persisted section of contract 0.10.0". |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC14 (double tap, lost response, kill: exactly one durable set) | disposable replay 600xx, 12 Dec 2026 | merged commit replays return the original outcome, 4 concurrent deliveries make one set | `verify-set-merge.mjs` "AC14: a merged set committed twice…" | no (not the last prover) |
| AC29 (two devices offline, explicit conflicts, queue never crosses accounts) | disposable replay 600xx; jest store tests | new sets merge; stale finish/edit/delete conflict; reviewed correction applies; B cannot apply or replay A's commit | `verify-set-merge.mjs`, `set-merge.test.ts` | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| always | `pnpm check` on the final code | exit 0 (`CHECKDONE 0`; coverage ratchet, touched-format, typecheck, lint, domain tests with coverage above floor, mobile jest, plan build --check) |
| backend, no database | `node --test scripts/backend/*.test.mjs`; `FITLOG_BASE_REF=main node scripts/backend/check-sql-sources.mjs` | 151 pass, 0 fail; "44 migrations (43 unchanged since main, 1 new)" |
| backend, database | every `verify-*.mjs` of the `backend:test` chain on the fresh replay (`docs/evidence/MB-3.merge/replay-suites.txt`) | pass, except (a) `verify-gym-finance` failed once with `57014 canceling statement due to statement timeout` in "AC20 50 parallel payments" while the machine was loaded by other agents; re-run on the quiet replay: `gym finance passed, 19 checks`, (b) `verify-photos`, `verify-account`, `verify-erasure`: the replay excludes storage-api (`upload: 503 name resolution failed`), (c) `verify-contracts`, `verify-fixtures`, `verify-body-fixtures` take other arguments: contracts run through `verifyContracts` on the replay (pass); the two fixture checks were not run. The integrator must run the complete `pnpm backend:test` on 55321 after applying the migration. |
| SQL lint (new CI step) | `pnpm exec supabase db lint --workdir <replay> --schema public,private --level warning` (the `--local` form from the repo root would hit 55321) | main: 12 functions with findings, main + this migration: the same 12; `private.apply_set_commit` and `private.apply_member_operation` are clean (`docs/evidence/MB-3.merge/lint.txt`). The 12 are older functions (`try_date`, `food_*`, `recipe_save`, `meal_copy`, `gym_*`, `member_date`, `erasure_purge_rows`) that the other agent is fixing: CI stays red until they land. |
| mobile bundle | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | "Exported: .expo/export-native" (run before the last test-only commit) |
| replay | fresh replay of the committed migrations (`replay-merge.mjs create`/`start`, migration applied from the committed file) | `set-merge passed`, `logging passed` |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-3 review API | "Keep mine for a stale base is not built, no test exists" | Held (that is this goal); doc updated |
| SC-1 triage | the server raises 40001 on any workout-revision mismatch, even for a new set id | Held: reproduced as the red run |
| MB-3 verify-logging | stale `set.commit` is refused 40001 | Superseded by PRD 20.3: that test now uses finish, edit, delete (same name fragment kept for the mutant). Not a weakening: PRD §20.3 wins |

## Mutation checks
- SQL guards of `private.apply_set_commit` and the older layers: `node scripts/backend/mutate-logging.mjs <replay dir>` (31 mutants). Result: "all 31 mutations were caught by the check named for them, restored exactly, and the suite passed again" (`docs/evidence/MB-3.merge/mutate-logging-output.txt`). Includes: stored outcome, owner, envelope owner, dependency, finished workout, missing reps and load, unknown instance, base ahead (also by exactly one), base below 1, merge removed (stale base refused again), outcome says base+1, revision not moved, history snapshot on the wrong revision, member not active, stale edit/delete (sessions layer), set revision on edit/delete.
- Client guards: `node scripts/backend/mutate-set-merge-client.mjs`: "all 13 mutations were caught by the named test, restored exactly, and the tests passed again" (`docs/evidence/MB-3.merge/mutate-client-output.txt`): dependents (direct only), same-set renumbering, restore rebased, dependency not rewired, base not shifted, set revision not shifted, deleted workout, missing set, stale-base test, local revision shift, store stale-base check, the re-check after the load, queue not saved.
- Not mutation-checked (no observable effect): `retryAt.delete` / `accepted.delete` of the replaced id in `applyAsCorrection`; the `owner_id = uid` filter on the workout row in `apply_set_commit` (a composite FK `(owner_id, session_id)` refuses the insert anyway); `pg_advisory_xact_lock` (the 4-way concurrent replay would only catch it by chance).

## Review findings left open
- Test-first: the SQL side was test-first (724a48a0 red). The domain and mobile tests landed in the same commit as the code (9eddf909); the red run of `set-merge.test.ts` ("`store.applyAsCorrection is not a function`", 16 failing) was seen in this session but not committed separately. The later review-fix tests were written with mutation checks instead.
- low · `member-store.ts` is now about 850 lines (800 was the limit before this change, 800 max in the house rules): the new method is 30 lines; the file wants splitting (review-related methods into their own module) as a refactor goal.
- low · security 1: `applyAsCorrection` loads through the owner-bound transport (checks owner before and after `load()`), like `mergeRemote`, but does not call `assertOwner` itself; a bare transport without the guard could feed another account's revisions, and the server would then refuse (42501). Left as is: the same as `mergeRemote`.
- info · security 3 and 4: existence oracle on random UUIDs (22023 vs 42501 vs raw 23505) and raw CHECK violation text for the caller's own row: unchanged from the old `set.commit` path.
- low · code review C: a `set.commit` whose base is ahead of the workout (never reached) is a 40001 conflict and only Keep server applies (conservative; no normal path reaches it).
- low · code review D: `applyAsCorrection` calls `sync()`, which returns an in-flight pass; the rewritten operation may then go on the next pass. Documented in review-api.md ("show it as pending").
- by design · review E: after a set merges, a same-set edit or a finish queued behind it is stale (the merge moved the revision): one review item per workout, which Keep mine as a correction clears. PRD §20.3 (same-set edits need matching revision). SC-1.review should show this item plainly.
- test gap · the fake server (`outbox-world.ts`) does not model the 10-second restore window, a discarded workout for set edits, or dependency waiting; no test ties it to the SQL beyond the shared comment.

## Left undone, and why
- Full `pnpm backend:test` on 55321: not mine to run (integrator, after applying the migration).
- `verify-photos`, `verify-account`, `verify-erasure` (storage), `verify-fixtures`, `verify-body-fixtures`: not runnable on the replay as built (storage excluded / other arguments); none touches `set.commit` merge except `account-harness`/`verify-erasure`/`verify-history`/`verify-schedule`/`verify-snapshots`/`verify-body`, of which the last four passed. `verify-erasure` uses `account-harness.mjs` `set.commit` at base 1 on a fresh workout (still valid).
- The Keep-mine button and its wording are SC-1.review (S3).

## Found for other goals
- SC-1.review (S3): show two review states: Keep server always; Keep mine = `applyAsCorrection` when it does not throw `CorrectionRefusedError`, otherwise Keep server only with the sentence from `error.reason` (`workout-missing`, `workout-closed`, `set-missing`, `set-state`, `not-stale`, `unsupported`). `retryOperation` stays for "Another workout is active".
- Hosted CI lint: the 12 older functions listed above still fail `supabase db lint`.
- Any later `create or replace function private.apply_member_operation` must keep the `set.commit` route to `private.apply_set_commit` (copy this migration's router); `verify-set-merge` fails if it is lost. At this commit no migration after 20261215090300 touches the router (checked: `git log main..` for supabase/migrations is only mine).

## Requests for other lanes' files
- None. I edited root `package.json` (`backend:test` chain and a `backend:test:replay:merge` script): the card's third box makes it part of this goal; tell me if the platform lane wants it moved.

## Decisions forced (for the tracker decision log)
- Only `set.commit` merges. `set.edit`/`set.delete`/`set.restore`/`session.update`/`session.finish` keep the workout-revision check (and the set's own for edits and deletes). The stricter reading is conservative; relaxing a finish to merge would need an owner decision.
- `set.commit` result carries the revision the workout is at after the commit (the old code returned base+1, wrong on a stale base). A base ahead of the workout, and a base below 1, are refused.
- Keep mine is `applyAsCorrection` (store), not `retryOperation`; it is only for stale-base conflicts of set.edit, set.delete, session.finish and session.update. A restore is Keep server only (the server takes it for 10 seconds).
- `mutate-logging.mjs` now runs on the 600xx replay by default (`FITLOG_MUTATE_REPLAY=logging` for the old 567xx one); `replay-merge` runs both logging suites.

## Traps hit
- A `cd` to the main checkout's absolute path put two edits (outbox-faults/hardening tests) and a jest run (and a temporary `dbg.test.ts`, removed) in `/Users/Adya/personals/fitness_app/apps/mobile`, not in the worktree. I copied the edits into the worktree and restored the main files byte for byte from commit 9ecd1553 (verified with `cmp`); main's HEAD never moved. Nothing else of main was touched.
- Killing a mutation run mid-mutant leaves a mutated function in the replay; I rebuilt the replay from scratch after that. I stopped the runs with `pkill -f mutate-logging.mjs` (pattern, not PID): another worktree's run with that name would have died too; none was running as far as `pgrep` showed.
- `supabase start` times out at 120 s when the machine is busy; `stop` then `start` again works.
- P3 and P3b (`git -C <main>`) are refused inside a worktree; I ran the same `git grep` on `main` from the worktree. All six checks gave the "corrected" result and I supplied the override text to the reviewer anyway.

## Update 13 Dec (rebase onto main c04829ae / 493e1f7e)
- Migration renamed to `20261218090000_mb3_set_merge.sql` (after PL-1's `20261216090000_pl1_lint_clean.sql` and G14.data's `20261217090000`); main merged into the branch; `package.json` keeps main's whole `backend:test` chain (lint step right after `check-sql-sources.mjs`) plus `verify-set-merge.mjs` after `verify-logging.mjs`, and `backend:test:replay:merge`.
- PL-1's and G14.data's migrations do not mention `apply_member_operation` or `set.commit` (grep), so they replay in either order with mine.
- On a fresh replay of main + this branch: `check-sql-sources` "46 migrations (45 unchanged since main, 1 new)"; `verify-set-merge` and `verify-logging` pass (15 checks each); hosted lint command `supabase db lint --workdir <replay> --schema public,private --level warning`: `{"results":[]}`, zero findings for the whole schema; `node --test scripts/backend/*.test.mjs scripts/ci/*.test.mjs` 223 pass; `pnpm check` exit 0. The 31-mutant SQL run recorded in `docs/evidence/MB-3.merge/mutate-logging-output.txt` was on the same function body before the rename (a rename changes no SQL); it was not repeated after the final merge.

## Update 18 Dec (resumed; main merged again at cc680401, with SC-3.exif and the MB-3.fast claim)
- The migration is `supabase/migrations/20261218090000_mb3_set_merge.sql` (already renamed; no reference to an older number remains).
- On a fresh replay (`fitlog_mb3merge_replay`, 600xx) of main + this branch: `check-sql-sources` "46 migrations (45 unchanged since main, 1 new)"; `verify-set-merge` and `verify-logging` pass (15 checks each); hosted lint command `supabase db lint --workdir <replay> --schema public,private --level warning`: `{"results":[]}` (zero findings, whole schema); SQL mutation run on the final tree: "all 31 mutations were caught by the check named for them, restored exactly, and the suite passed again" (`docs/evidence/MB-3.merge/mutate-logging-output.txt` replaced by this run); `pnpm check` exit 0 (after `pnpm install --frozen-lockfile`, which SC-3.exif's new `expo-image-manipulator` needed).
- Phone not used. The replay is stopped.
