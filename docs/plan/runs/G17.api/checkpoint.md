# G17.api checkpoint (attempt 1)

Branch `plan/g17-api-register-finance`, branched from main (cd9546e); main is an ancestor of the branch. Migrations 20261212090000 to 090300 (mine, unmerged, edited in place). Contract 0.6.0. Replay project `fitlog_g17_replay` on 570xx (API 57021).

## Done (committed)
- Migrations 090000 guards, 090100 register/import, 090200 finance commands and groups, 090300 lifecycle (export, offboarding, close, erasure request, retention).
- Suites: verify-gym-import, -finance, -register, -lifecycle, verify-freeze-projection (AC22/AC36 literals), verify-gym-tenancy rebound with the new surfaces; perf-register harness; mutate-g17 (21 mutations); replay-g17 runner and test; package.json wiring.
- Domain: gymRegister.ts, gymLedger.ts (reference ledger), finance-13-3 vectors, permission fixture.
- Reviews (code-reviewer, security-reviewer, tdd-guide, all sonnet) came back; triage done.

## Review fixes (this step, uncommitted until the suites pass)
- Legal hold and `offboarded_by` moved out of `public.gyms` into `private.gym_lifecycle_state` (security H2).
- Reviewed duplicate with a repeated external ID saves with a null external ID (code-review high).
- gym_command wrapper returns the stored result for a replayed command ID on an offboarded gym.
- finance.group null checks; validThrough honours a scheduled cancellation; validated phones are not apostrophe-prefixed in the export.
- `gym.retention` jobs allowed after offboarding; `gym_exports_purge` (service role) and the retention run empty expired export bodies.
- Import batch drops raw cells after commit; `noticeVersion` required in the commit schema.
- New tests: all-six-table append-only, same-operation-ID concurrency, retention boundary of one minute, schedule restore from the captured value, export 48-hour boundary and purge, gym row hides hold fields, import preview/commit writes no job/invite/payment, reviewed duplicate external IDs, exactly 2,000 rows (TS), valid-through after cancellation.
- Not fixed (handoff): H1 linked-member direct read of gym_members notes/tags (app reads the table; S5 and G18.api), M1 GUC marker, M5 revoke while offboarded, M6 staff erasure vs actor_id.

## Next
1. Mutations on the dev replay (running), commit.
2. Contract snapshot 0.6.0 once; database.types.ts from the replay; prettier on touched files; pnpm check.
3. Fresh 570xx replay run, perf evidence at low load, mutation output, into docs/evidence/G17.api.
4. Remove my replay containers and volumes. Handoff. Final block.

Dev replay: /private/tmp/claude-502/s/599490142105/scratchpad/g17-dev2.
