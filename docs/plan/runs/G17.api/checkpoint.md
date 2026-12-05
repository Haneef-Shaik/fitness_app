# G17.api checkpoint (attempt 1)

Branch `plan/g17-api-register-finance`, merged `main` (cd9546e, fast-forward from eaad73e) before any work: main is an ancestor of the branch.

## Plan (migrations 20261212090000 and later; contract 0.6.0; replay project fitlog_g17_replay on 570xx)
1. `g17_finance_guards`: append-only triggers (UPDATE and DELETE refused) on charges, charge adjustments, payments, principal events, allocations, receipts; delete only by the ledger retention schedule (gym closed + period elapsed); gym read-only trigger (`gyms.offboarded_at`); `updated_at`/indexes; 40001 -> PT409 on the gym command wrapper; `external_id` on members; charge `kind` (opening balance).
2. Register list RPC (search, filters, keyset/offset pages 50/100, dues), staff-note strip for linked members.
3. Import: preview (<=2000 rows, errors, duplicates, plan lookup, exact paise) -> batch rows; commit selected rows only, idempotent, opening-balance charge, no invite, no payment.
4. Finance groups: `finance.group` (reverse+replace, wrong-member correction, refund+waiver) atomic, linked; refund correction event; front-desk requests (prepare renew/create/cancel, owner/manager approve/reject).
5. Export (all gym tables CSV + manifest + receipts index, formula-neutralised, time-limited audited download), offboarding (preview, export first, confirm read-only + stop jobs, close/unlink), member erasure request with ledger retention schedule.
6. Domain contract 0.6.0 (`gymFinance.ts`/`gymRegister.ts`), finance vectors file, suites `verify-gym-finance.mjs`, `verify-gym-import.mjs`, `verify-gym-lifecycle.mjs`, perf harness, mutations, replay runner on 570xx.

## Done so far (committed)
- Migrations 090000 (guards), 090100 (register, import, requests), 090200 (finance commands, correction groups) on the 570xx dev replay at /private/tmp/claude-502/s/599490142105/scratchpad/g17-dev (port 57021).
- Suites passing there: verify-gym-import (12), verify-gym-finance (14), verify-gym-register (6). Fixtures: finance-13-3.v1.json, g17-fixtures.mjs, replay-g17.mjs (no test yet).
- Migration 090300 (lifecycle: export, offboard preview/confirm, close, erasure request, retention run) and verify-gym-lifecycle (12 checks) pass on the dev replay. purgeGyms ages gyms through psql with the lifecycle mark.
- Known: verify-gym-tenancy account-keys check fails until the tenancy fixtures are updated.

## Next (in order)
2. AC22/AC36 literal fixtures via verify-freeze-projection parametrised.
3. Tenancy/permission fixture integration (gym-permissions.v1.json, rpcArgs, seeds, key check), run all main + G16 suites on the replay.
4. Contract 0.6.0 (TS finance reference test, snapshot once at the end), database.types.ts regenerated from the replay.
5. perf harness + evidence; mutation checks; package.json wiring + replay-g17 test; pnpm check; fresh 570xx run; cleanup.
6. Reviews (model sonnet; QA-2 override first), handoff, final block.
