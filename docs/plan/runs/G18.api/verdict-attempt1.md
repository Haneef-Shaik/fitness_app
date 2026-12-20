# G18.api attempt 1 verdict: FAIL (box 4 only)

Verifier: goal-verifier, 21 Dec 2026, branch plan/g18-api at ce043502.

Boxes 1, 2 and 3 met. Gates pass (pnpm check, backend replay, expo export). 16 of 16 re-run mutations caught by the intended check.

## Box 4 (H1) not met

The register row is closed to a linked member (register_read is staff-only; a direct read of gym_members returns 0 rows). But a linked member can still read staff-typed free text by reading the gym record tables directly:

- gym_payments.note (probed on a fresh replay: `GET /rest/v1/gym_payments?select=note` returns the planted staff note)
- gym_charge_adjustments.reason, gym_principal_events.reason, gym_memberships.cancel_reason, gym_freezes.reason and decision_reason, gym_visits.reason

Cause: policy gym_record_read (20261017164708_gym_operations.sql:100) plus the table-wide select grant. The H1 sweep in verify-gym-link.mjs (~1221) plants text only in gym_members, and no mutation covers the gym_record_read member branch. Box 4 says "any other member-callable route", which is not limited to RPCs.

## Retry guidance

1. Close the direct-read route for staff-typed text the same way register_read was closed: restrict gym_record_read on those six tables to staff, so a member reads their own ledger only through my_gym_card_v1 (check the card still returns the rows members need), or move the free-text columns out of what a member can select. New migration after 20261222090200; do not edit applied migrations.
2. Extend the H1 test: plant a sentinel in the payment note and the other staff-typed fields, sweep direct table reads as the linked member, with a positive control that staff still read them.
3. Add mutations for the restored member branch of gym_record_read and confirm the intended H1 check fails.
4. Re-run verify-gym-roles and verify-gym-tenancy (the fixture gym-permissions.v1.json may need member set to none on these tables) and `pnpm backend:test:replay-g18`.
5. Update the handoff and mutation-checks evidence.

Everything else passed and needs no rework.
