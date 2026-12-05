# G17.api checkpoint (attempt 2)

Branch `plan/g17-api-register-finance` (main has not moved: cd9546e). Attempt 1 verified; attempt 2 fixes the independent security review list.

## Done and committed (attempt 2)
- Migrations 20261212090400 and 090500 (additive, supersede functions with create or replace): F2, F5, F3, F4, F7, F1 part 1, F11, the sweep's per-gym isolation, correction groups leave with the ledger.
- Tests written first and seen red on the attempt-1 schema, then green: finance 18 checks, lifecycle 15, tenancy 354 (external_id absent for members), register 7; 10 new guard mutations, 36 of 36 caught.
- Fixture cleanup removes ledger rows in one transaction that sets and restores a zero period; marker deletes are scoped to the transaction.
- `pnpm check` exit 0; full combined replay on a fresh replay: all 23 suites pass (648 ok, 0 not ok), contract 0.6.0 matches, p95 152.7 ms (local replay, synthetic); `database.types.ts` regenerated (+3 lines); security-reviewer on the delta: no critical or high.
- Handoff has an "Attempt 2" section with exact result lines and the findings left open; the replay is removed.

## Left
Nothing for this attempt. Open items (handoff): H1 blocking need for G18.api/S5, F3 scheduler caller, F6, F8, F9, F10, remaining F11 validations.
