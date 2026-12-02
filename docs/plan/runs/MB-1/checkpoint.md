# MB-1 checkpoint — attempt 2

Branch `plan/mb-1-identity`. Attempt 1's long checkpoint is kept in git history (commit `0978adc`).

## Steps

| # | Step | State |
|---|------|-------|
| 0 | Merge attempt-1 branch, drop runner scaffolding, revert edits to other lanes' scripts | done |
| 1 | Disposable replay project `fitlog_mb1_replay` (ports 56421-56429) in the scratchpad | next |
| 2 | Box 3: revoked session + cross-user profile (verify-identity + live-session guard migration) | |
| 3 | Box 4: AC16 fixtures TS + SQL | |
| 4 | Box 2: adult check, notice acceptances, onboarding resume | |
| 5 | Box 1: email signup/verify/reset, Google/Apple adapters, no auto-merge linking | |
| 6 | Contract snapshot bump + database.types.ts regeneration | |
| 7 | Reviews, gates, handoff | |

## Dropped from attempt 1 (and why)

- `scripts/backend/mb1-replay-*.mjs` and their ~20 tests: a replay/lifecycle runner that no Done-when box needs.
  Attempt 2 uses a plain disposable Supabase project instead.
- `scripts/backend/status-*.mjs`, `preview-response*.mjs`, `projection-output*.mjs`: helpers for that runner; the
  edits that wired them into `environment.mjs` (S1), `verify-gym.mjs` and `verify-freeze*.mjs` (S2), `verify.mjs`
  and `preview-account.mjs` were reverted to `main`, so no other lane's file changes.
- `docs/evidence/MB-1/*` and `docs/plan/runs/MB-1/phase*.md`, `sf*.md`: records of the runner phases, not evidence
  for any box.

Kept: `scripts/backend/verify-identity.mjs` (+ test) and `supabase/migrations/20261026040045_mb1_live_session_guard.sql`.
