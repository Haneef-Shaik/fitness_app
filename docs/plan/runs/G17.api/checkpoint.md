# G17.api checkpoint (attempt 1)

Branch `plan/g17-api-register-finance`, merged `main` (cd9546e, fast-forward from eaad73e) before any work: main is an ancestor of the branch.

## Plan (migrations 20261212090000 and later; contract 0.6.0; replay project fitlog_g17_replay on 570xx)
1. `g17_finance_guards`: append-only triggers (UPDATE and DELETE refused) on charges, charge adjustments, payments, principal events, allocations, receipts; delete only by the ledger retention schedule (gym closed + period elapsed); gym read-only trigger (`gyms.offboarded_at`); `updated_at`/indexes; 40001 -> PT409 on the gym command wrapper; `external_id` on members; charge `kind` (opening balance).
2. Register list RPC (search, filters, keyset/offset pages 50/100, dues), staff-note strip for linked members.
3. Import: preview (<=2000 rows, errors, duplicates, plan lookup, exact paise) -> batch rows; commit selected rows only, idempotent, opening-balance charge, no invite, no payment.
4. Finance groups: `finance.group` (reverse+replace, wrong-member correction, refund+waiver) atomic, linked; refund correction event; front-desk requests (prepare renew/create/cancel, owner/manager approve/reject).
5. Export (all gym tables CSV + manifest + receipts index, formula-neutralised, time-limited audited download), offboarding (preview, export first, confirm read-only + stop jobs, close/unlink), member erasure request with ledger retention schedule.
6. Domain contract 0.6.0 (`gymFinance.ts`/`gymRegister.ts`), finance vectors file, suites `verify-gym-finance.mjs`, `verify-gym-import.mjs`, `verify-gym-lifecycle.mjs`, perf harness, mutations, replay runner on 570xx.

## Done so far
- Orientation read (PRD 12-13, 22.3, AC list, 003 3.3/4.3/5/6, existing migrations, G16 handoff).

## Next
- Advisor check, then step 1 tests first.
