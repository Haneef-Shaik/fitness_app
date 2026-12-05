# MB-2 checkpoint (attempt 1, branch plan/mb-2-training-backend)

Resume from the first step not marked done. Never rewrite history; add revert commits.

## Plan (order matters: keeps the shared 55321 stack safe)
1. [done] Entry gate (needs MB-1, CT-1 Done), branch renamed, `pnpm install`. Ledger rows AC01, AC15, AC38: MB-2 is NOT the
   last prover in any row, so no ledger row is written; evidence goes in the handoff only.
2. [in progress] MB-2 replay: `scripts/backend/replay-plans.mjs` (project `fitlog_mb2_replay`, 565xx ports, API
   `http://127.0.0.1:56521`). Create/start with `node scripts/backend/replay-plans.mjs create|start <dir>`; scratch dir
   `/private/tmp/claude-502/s/599490142105/scratchpad/mb2/replay`. Stop with `... stop <dir>` when done.
3. [ ] Failing suites first: `verify-plans.mjs`, `verify-schedule.mjs` (AC38 + AC15), `verify-plans-guards.mjs` (+ `sql/plans-guards.sql`). Red output saved in `docs/evidence/MB-2/`.
4. [ ] Migrations after `20261205090000` until green on the replay only.
5. [ ] Domain: contract 0.3.0 (`FITLOG_CONTRACT_BASELINE=main pnpm --filter @fitlog/domain contract:snapshot`), shared fixture + TS tests.
6. [ ] Mutation checks on the replay only (`docs/evidence/MB-2/mutations.md`).
7. [ ] Reviews (all sub-agents `model: "sonnet"`; security-reviewer starts with the QA-2 privacy override).
8. [ ] Apply to 55321 once, last (preconditions: `supabase migration list --local` shows main's 21 migrations; replay at main diffs empty), regenerate `database.types.ts`, run `pnpm check` and `pnpm backend:test`, remove the replay.
9. [ ] Handoff `docs/plan/runs/MB-2/handoff.md`.

## Known defects the red tests must hit (from the advisor review)
- Restore brings schedules back (`programme_schedules` row survives archive; `refresh_schedule` checks only `not archived`); `programme.save` can set `archived` without cancelling anything.
- Cancelled occurrence can come back: core archive cancels pending occurrences even when `session_id` is set; `session.finish` has no status guard.
- Cross-owner exercise versions: PK `(id, version)` and insert policy only checks `owner_id = auth.uid()`, so B can insert version 2 of A's (or a global) exercise id.

## Traps
- Harness `OWNER_TABLES` deletes sessions before occurrences: null the cross FKs with an admin PATCH before generic cleanup.
- Past dates cannot come from scheduling (effective date >= today): seed Mon 12 / Tue 13 Oct occurrences with the service role.
- New public tables get anon/authenticated TRUNCATE grants by default; revoke explicitly in every migration.

## Surprises
(none yet)
