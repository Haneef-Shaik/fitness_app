# G16.api: gym RPC and table test inventory (Done-when box 3)

Source of the check names: `docs/evidence/G16.api/fresh-replay-run.txt`, the output of `pnpm backend:test:replay-gym` on a fresh
`fitlog_g16_replay` project (ports 568xx), where `gym tenancy passed, 262 checks`, `gym roles passed, 23 checks` and
`gym jobs passed, 14 checks`. The replay holds all 27 migrations (main's 25 plus the two G16 ones, contract 0.5.0) and also ran main's plan and food suites (attempt 2). The permission table every per-role check reads is
`packages/domain/fixtures/gym-permissions.v1.json`. A completeness check in `scripts/backend/verify-gym-tenancy.mjs` compares
that file with the catalog (`AC09 the gym tables and RPCs in the catalog are all in the permission fixture`), so a new gym RPC
or table that has no row in the fixture fails the suite.

"Cross-tenant" names are the check text in the form `AC09 cross-tenant: <caller> gets 404 from every <surface> <kind> on another
gym`, run for four callers: a signed-in outsider, and the owner, manager and front desk of another gym. Every kind of the
surface is called, so there is one result per caller and surface, covering every kind. "Per-role" names are
`per-role: <surface> <kind> as <role> is allowed` or `... is refused with 403`, one per kind and role (owner, manager, front
desk, linked member), table-driven from the fixture.

## RPCs

| RPC | Cross-tenant test | Per-role tests | Other tests (suite) |
|---|---|---|---|
| `gym_command_v1` (11 kinds) | `AC09 cross-tenant: ... gets 404 from every gym_command_v1 <kind> on another gym` (4 callers) | `per-role: gym_command_v1 <kind> as <role> ...`: 44 results, 27 allowed and 17 refused with 403 | foreign child IDs answer 404 (`AC09 cross-tenant: foreign child IDs under the caller's own gym answer 404, never 409 or a key collision`); privacy flags 403 (`AC09 privacy: a legacy sharing or assignment flag in a gym request is refused for <role>`); revoked staff's queued payment refused (`AC21 role part: ... queued payment is refused, writes no payment and issues no receipt`); `verify-gym.mjs` ledger, receipts and concurrency |
| `freeze_command_v1` (4 kinds) | `... from every freeze_command_v1 <kind> on another gym` (4 callers) | `per-role: freeze_command_v1 <kind> as <role> ...`: 16 results (a linked member may `request`) | `verify-freezes.mjs` |
| `freeze_preview_v1` (2 kinds) | `... from every freeze_preview_v1 <kind> on another gym` (4 callers) | `per-role: freeze_preview_v1 <kind> as <role> ...`: 8 results | `verify-freezes.mjs` |
| `gym_admin_command_v1` (6 kinds) | `... from every gym_admin_command_v1 <kind> on another gym` (4 callers) | `per-role: gym_admin_command_v1 <kind> as <role> ...`: 24 results, owner only | roles suite: `invite and claim: ...` (5 checks), `AC21 role part: ...` (4), `a gym keeps its owner: ...`, `ownership transfer: ...` (2), `gym settings: only the owner updates them ...`, `audit: role, invitation and settings changes are recorded ...`, `AC09 privacy: a legacy health, sharing, trainer, photo or measurement flag in a gym administration request is refused, at any depth` (tenancy) |
| `gym_staff_claim_v1` | `invite and claim: another account, an unknown ID and a foreign email all get the same 404`; `invite and claim: an invitation ID that belongs to another gym answers like an unknown one ...` | the invitee only (verified email match); any active account may call it (`anyActiveAccount` in the fixture); `invite and claim: a verified email is required, the email is normalised, an invitation dies with its inviter, a closed gym is a 404 ...` covers a phone-only account, a former owner's invitation and a closed gym | `invite and claim: ...` (roles suite, 8 checks) |
| `gym_my_invites_v1` | `per-role: gym_workspaces_v1, gym_my_invites_v1 answer staff with only their own gyms` (3 staff) and the linked member | the caller's own invitations only | `invite and claim: the invitee sees the invitation by verified email` |
| `gym_workspaces_v1` | same checks as `gym_my_invites_v1` | staff and linked member each see only their own gyms | `workspaces: each person sees only the gyms they hold a live role or link in ...` |
| `gym_staff_list_v1` | `... from every gym read RPC on another gym` (4 callers) | `per-role: gym_staff_list_v1 as <role> ...`: owner allowed, the other three refused | `staff list: the owner sees names, roles, statuses and open invitations, and nothing else` |
| `gym_account_v1` | `... from every gym read RPC on another gym` (4 callers) | `per-role: gym_account_v1 as <role> is allowed` (4 roles); `a linked member reads their own account and gets 404 for another member of the same gym` | `AC09 privacy: the account read model returns only gym-owned keys, for every role that may read it` |
| `gym_dashboard_v1` | `... from every gym read RPC on another gym` (4 callers) | `per-role: gym_dashboard_v1 as <role> ...`: owner, manager and front desk allowed, member refused with 403; owner and manager carry exactly 8 fields, front desk exactly 3 (no money total) | |
| `gym_jobs_v1` | `... from every gym read RPC on another gym` (4 callers) | `per-role: gym_jobs_v1 as <role> ...`: 4 results | `visibility: ...` (2 checks, jobs suite) |
| `gym_job_get_v1` | `... from every gym read RPC on another gym` (4 callers) | `per-role: gym_job_get_v1 as <role> ...`: 4 results | `visibility: another gym's job is a 404 ...` |
| `gym_job_enqueue_v1` (5 kinds) | `... from every gym_job_enqueue_v1 <kind> on another gym` (4 callers) | `per-role: gym_job_enqueue_v1 <kind> as <role> ...`: 20 results | `enqueue: ...` (4 checks, jobs suite; the dedupe check also replays a deduped operation after its job finished) |
| `job_claim_v1`, `job_complete_v1`, `job_fail_v1` (service role only) | `AC09 signed-in callers cannot call the service-role worker RPCs` | service role only; every signed-in caller refused | `worker: ...` (5 checks) and `AC21 a job whose requester was revoked / demoted stops at Needs attention` |
| every gym RPC, without a session | `AC09 anonymous: every gym RPC refuses a caller with no session` | | |

## Tables

Every table is read as owner, manager, front desk and linked member, and the rows that role sees must be exactly what the
fixture says (`all`, `own` or `none`): `per-role: <table> rows visible to <role> are <all|own|none>`, one result per role, for
`gyms`, `gym_roles`, `gym_members`, `gym_plans`, `gym_memberships`, `gym_freezes`, `gym_charges`, `gym_charge_adjustments`,
`gym_payments`, `gym_principal_events`, `gym_allocations`, `gym_receipts`, `gym_visits`, `gym_receipt_counters`, `gym_commands` (a manager sees every command except `staff.*` and `gym.update`: rule `operational`),
`gym_audit` and `gym_staff_invites`. Cross-tenant, per caller: `AC09 cross-tenant: <caller> reads no row of another gym from any
gym table` (4 callers), `AC09 cross-tenant: every gym table refuses client writes from staff of the gym and of another gym`
and `AC09 cross-tenant: nothing in the gym changed after every foreign request`. Private tables: `private.jobs`, `private.job_attempts` and
`private.job_operations` are reached only through the RPCs above: `visibility: another gym's job is a 404 ...` asserts with
`has_table_privilege` that signed-in users hold no privilege on any of them, and `attempts are append-only: no update,
delete or truncate` covers the second.

## Box 1 checks (AC09)

- Foreign tenant ID answers not-found: the cross-tenant names above (404, never 403 or 409).
- Staff never read or write private health data, whatever flag a request carries: `AC09 privacy: <role> of the member's own gym
  reads no personal row of the member`, `... cannot write, change or delete the member's personal rows`, `... own personal rows
  stay invisible to the other staff of the gym`, `... a legacy sharing or assignment flag in a gym request is refused`,
  `... has no gym operation that reads or writes health data` (each for owner, manager and front desk), the control
  `AC09 privacy control: the <role> reads their own personal rows in every seeded table`, and the catalog proof
  `AC09 privacy: no policy outside the gym tables, and none on storage objects, mentions a gym role or gym table`.
- Retired trainer role rejected: `AC09 retired trainer role: the staff API answers 422 and the table refuses the value`.

## Box 2 checks (AC21 role part)

`AC21 role part: a demotion takes effect on the next request with the same token, and so does a promotion`, `... a revocation
takes effect on the next request, in every read and command`, `... a revoked staff member's queued payment is refused ...`,
`a revoked session reads none of the owner's own gym rows ...`, `a revoked session reads not even a staff member's own role
row`, and the jobs suite's two `AC21 a job whose requester was revoked / demoted ...` checks.

## Manager gap from the QA-9 inventory

`docs/evidence/QA-9/rpc-test-inventory.md` listed "no suite uses the manager role" and "no suite calls any RPC without a
session". Both are closed: every `per-role` row above includes the manager, and `AC09 anonymous: every gym RPC refuses a
caller with no session` covers the second.
