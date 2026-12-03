# MB-1 checkpoint — attempt 2

Branch `plan/mb-1-identity`. Attempt 1's long checkpoint is kept in git history (commit `0978adc`).

## Steps

| # | Step | State |
|---|------|-------|
| 0 | Merge attempt-1 branch, drop runner scaffolding, revert edits to other lanes' scripts | done |
| 1 | Disposable replay project `fitlog_mb1_replay` (ports 56421-56429) in the scratchpad (`r2`) | done |
| 2 | Box 3: revoked session + cross-user profile (verify-identity + live-session guard migration) | done |
| 3 | Box 4: AC16 fixtures TS + SQL | done |
| 4 | Box 2: adult check, notice acceptances, onboarding resume | done |
| 5 | Box 1: email signup/verify/reset, Google/Apple adapters, no auto-merge linking | done |
| 6 | Contract snapshot bump + database.types.ts regeneration | done (0.2.0 regenerated after hardening) |
| 7a | First review round -> `20261203090000_mb1_identity_hardening.sql` + tests (b2058ed..) | done |
| 7b | Second review round fixes, edited into the hardening migration | done (dd93bc4) |
| 7c | Fresh replay: `pnpm backend:test:replay` all 6 suites green; mutants re-run on replay r3 | done |
| 7d | Hardening applied to 55321; `pnpm backend:test`, `pnpm check`, expo export all exit 0 | done |
| 7e | Handoff written; replay r3 stopped (no replay containers left) | done |
| 8 | Attempt 3: merge main 4280463; Apia next-existing-date fix (migration 20261204090000 + TS throw + fixture vectors, red then green); applied replay then 55321; gates re-run | done |
| 9 | Attempt 4: merge main 28e4630 (contract.test.ts conflict); Prettier on touched JS/TS; TS `localDayRange` where local dates step backwards (Moncton, St_Johns vectors, red then green); TS-vs-SQL sweep found LMT seconds-offset midnights missed by SQL's 15-minute grid -> LMT vector (red in SQL) + migration 20261205090000; attempt-4 reviews -> range 1900-01-01..9999-12-30 on both sides (infinity hung SQL), Tarawa vector, red first; fresh replay, then applied to 55321; sweep re-run on 55321 (both sides' transitions); gates re-run | done |

Resume notes: every MB-1 migration is now applied on 55321 too (no more schema changes there without a new migration). Mutation runner lives in the scratchpad
(`runmut.mjs`); results of the first hardened run are in `mutations-hardening.txt` there. Survivors
`prefs-null-allowed` and `prefs-logger-unbounded` are equivalent mutants (record, do not chase).

## Dropped from attempt 1 (and why)

- `scripts/backend/mb1-replay-*.mjs` and their ~20 tests: a replay/lifecycle runner that no Done-when box needs.
  Attempt 2 uses a plain disposable Supabase project instead.
- `scripts/backend/status-*.mjs`, `preview-response*.mjs`, `projection-output*.mjs`: helpers for that runner; the
  edits that wired them into `environment.mjs` (S1), `verify-gym.mjs` and `verify-freeze*.mjs` (S2), `verify.mjs`
  and `preview-account.mjs` were reverted to `main`, so no other lane's file changes.
- `docs/evidence/MB-1/*` and `docs/plan/runs/MB-1/phase*.md`, `sf*.md`: records of the runner phases, not evidence
  for any box.

Kept: `scripts/backend/verify-identity.mjs` (+ test) and `supabase/migrations/20261026040045_mb1_live_session_guard.sql`.
