# MB-2 checkpoint (attempt 1, branch plan/mb-2-training-backend)

Resume from the first step not marked done. Never rewrite history; add revert commits.

## Plan (order matters: keeps the shared 55321 stack safe)
1. [done] Entry gate (needs MB-1, CT-1 Done), branch renamed, `pnpm install`. Ledger rows AC01, AC15, AC38: MB-2 is NOT the
   last prover in any row, so no ledger row is written; evidence goes in the handoff only.
2. [done] MB-2 replay: `scripts/backend/replay-plans.mjs` (project `fitlog_mb2_replay`, 565xx ports, API
   `http://127.0.0.1:56521`). Create/start with `node scripts/backend/replay-plans.mjs create|start <dir>`; scratch dir
   `/private/tmp/claude-502/s/599490142105/scratchpad/mb2/replay`. Stop with `... stop <dir>` when done.
3. [done] Failing suites written and run red on the replay (`docs/evidence/MB-2/red-*.txt`): `plans-harness.mjs`, `verify-plans.mjs` (box 1 + RLS/staff), `verify-schedule.mjs` (AC38 fixture `packages/domain/fixtures/ac38-occurrences.v1.json` + DB-only rules), `verify-snapshots.mjs` (AC15 + AC01 planned), `verify-plans-guards.mjs` + `sql/plans-guards.sql`. Replay is RUNNING at `/private/tmp/claude-502/s/599490142105/scratchpad/mb2/replay` (stop it when done).
4. [done] Migrations `20261206090000_mb2_plan_guards.sql` + `20261206090100_mb2_plan_commands.sql` written; ALL FOUR suites green on the replay (plans 31, schedule 23, snapshots 6, guards 9 groups). Replay has both applied via `supabase migration up --workdir <replay>` (copy the files into the replay's supabase/migrations first). If either migration is edited again, `db reset` the replay (replay only) or re-create it.
5. [done] Domain: contract 0.3.0 published, `plans.ts`, `plans.test.ts`, `ac38.test.ts`; domain suite 78 pass with coverage over the ratchet; `contract.test.ts` drops list and vectors extended (prescriptionDraftSchema, programmeUpdatePayloadSchema, weekdaysSchema); touched files Prettier-formatted (touched-format guard is whole-file, so models.ts was reformatted); `verify-contracts` matches 0.3.0 on 55321; the four verify scripts are in `backend:test`, plus `backend:test:replay:plans`.
6. [done, 36/36 caught] Mutation checks on the replay only: `node scripts/backend/mutate-plans.mjs <replay dir>` (36 mutations; each needs its named check to fail, an exact restore and a green re-run); output to `docs/evidence/MB-2/mutations.md`. First run found `apply_member_operation_sessions` was the wrong target for the +7 window (it lives in `apply_member_operation_core`) and the exercise.save base check is redundant with the version trigger (combined mutation).
7. [done] Reviews run (code-reviewer, security-reviewer with the QA-2 text, tdd-guide; all sonnet): no critical. Fixed in 9ac4445: catalogue seed idempotency (M2), completedLate in the occurrence zone (M1), empty-day reconcile + prescription reconcile (M6), refresh lock (M3), archived programme options (M5), day.save keeps omitted fields (L1), plan_weekdays case (L2), time-of-day-free AC38 fixture, stricter harness, more tests. Open findings go in the handoff (PT404 vs 42501, size caps, 5-minute skew, lower clock bound, direct exercise insert, programme.save snapshot rebuild, file size of verify-plans, erasure listing).
7b. [done] Second-pass code review of the SQL fixes: no critical/high; its findings are in the handoff.
8. [NOT DONE on purpose: 55321 has 14 of main's 21 migrations, so preconditions fail; the integrator must bring it to main first. Types regenerated from the replay, pnpm check, regression and fresh replay done, replay removed] Apply to 55321 once, last (preconditions: `supabase migration list --local` shows main's 21 migrations; replay at main diffs empty), regenerate `database.types.ts`, run `pnpm check` and `pnpm backend:test`, remove the replay.
9. [done] Handoff `docs/plan/runs/MB-2/handoff.md`.

## Known defects the red tests must hit (from the advisor review)
- Restore brings schedules back (`programme_schedules` row survives archive; `refresh_schedule` checks only `not archived`); `programme.save` can set `archived` without cancelling anything.
- Cancelled occurrence can come back: core archive cancels pending occurrences even when `session_id` is set; `session.finish` has no status guard.
- Cross-owner exercise versions: PK `(id, version)` and insert policy only checks `owner_id = auth.uid()`, so B can insert version 2 of A's (or a global) exercise id.

## Traps
- Harness `OWNER_TABLES` deletes sessions before occurrences: null the cross FKs with an admin PATCH before generic cleanup.
- Past dates cannot come from scheduling (effective date >= today): seed Mon 12 / Tue 13 Oct occurrences with the service role.
- New public tables get anon/authenticated TRUNCATE grants by default; revoke explicitly in every migration.

## Design decided (the suites encode it; migration must match)
- Commands via `apply_operation_v1` (new kinds, entityId = exercise or programme id, baseRevision = exercise latest version / programme version):
  `exercise.save` (base 0 create, else next version), `exercise.archive` {archived}, `programme.create`, `programme.update` {name,description,current},
  `programme.archive`, `programme.restore`, `day.save` {day,position?}, `day.move`, `day.remove`, `prescription.save` {dayId,prescription{exerciseId,exerciseVersion,...},position?},
  `prescription.move`, `prescription.remove`. Result `{id, revision}`. Legacy `programme.save` stays but cannot change `archived`.
- Reads: `search_exercises_v1(p_query,p_archived,p_equipment,p_muscle,p_scope,p_limit)`, `list_programmes_v1(p_archived)`, `schedule_v1(p_from,p_to)`, `occurrence_options_v1(p_at)`.
- New table `programme_revisions` (append-only snapshots, owner read). Triggers: guard_exercise_version, guard_occurrence_transition, guard_session_start (no start >5 min in future), snapshot_programme_revision.
- Direct `exercises` insert stays (S4 CustomExerciseScreen) but guarded; direct UPDATE of archived revoked.
- Archive deletes the `programme_schedules` row so restore does not recreate schedules; archive skips reserved occurrences.

## Surprises
- Harness `identity-harness.mjs` cleanup deletes sessions before occurrences; `plans-harness.mjs` detaches first.
