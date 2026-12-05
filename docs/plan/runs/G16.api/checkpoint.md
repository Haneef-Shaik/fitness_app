# G16.api checkpoint (attempt 1)

Branch `plan/g16-api-gym-tenancy`, lane S2 Backend. Orchestrator mode: status is never changed here.

## Rules for this run
- The shared stack (55321/55322) is never touched, not even read-only. All proof runs on the disposable replay
  `fitlog_g16_replay` (568xx ports), bound through `localDatabase({ projectDir, expectedApiUrl })`.
- Migrations are in the `202612100900xx` range and later. None already on `main` is edited.
- The member router and every member training/food/schedule/snapshot table are untouched (requests go in the handoff).

## Design decisions (PRD 12.1, 16.1, 22.1; architecture 003 sections 3.3, 3.5, 4.3, 6)
- Fix MB-1's finding: the self branches of `role_read`, `register_read`, `plans_read`, `gym_read` gain `member_active()`.
- `gym_audit`: owner-only read; UPDATE and TRUNCATE rejected; DELETE only after the gym has been closed one year.
- `gym_roles`: last-owner guard trigger; revoke, never delete (delete only on a closed gym, for fixtures).
- New RPCs: `gym_admin_command_v1` (staff.invite, staff.invite_revoke, staff.change_role, staff.revoke,
  staff.transfer_owner, gym.update), `gym_staff_claim_v1`, `gym_my_invites_v1`, `gym_workspaces_v1`, `gym_staff_list_v1`,
  job enqueue/get/list plus service-role worker claim/complete/fail over `private.jobs` and `private.job_attempts` (003 3.5).
- Foreign child IDs answer 404, not 409 (guard in the `gym_command` and `freeze_command_v1` wrappers; core untouched).
- Linked member calling a staff-only action: 403; foreign tenant: 404.
- Permission matrix is a shared fixture (`packages/domain/fixtures/gym-permissions.v1.json`) driving per-role tests.

## Steps
- [x] 1. Replay infrastructure (`replay-gym.mjs`), verify-gym/freezes bound to a project dir.
- [x] 2. Red suite `verify-gym-tenancy.mjs` against main migrations (docs/evidence/G16.api/red-roles-before-migration.txt).
- [x] 3. Migration `20261210090000_g16_gym_tenancy.sql`: policies, roles guard, audit, wrappers, staff admin, claim, workspaces.
- [x] 4. Migration `20261210090100_g16_gym_jobs.sql`: jobs. All five suites green on the dev replay (56821).
- [x] 5a. Contract 0.5.0 (`packages/domain/src/gym.ts`, gym.test.ts, snapshot, manifest), backend:test wiring, replay-gym.test.mjs.
- [x] 5b. database.types.ts regenerated from the replay; inventory in docs/evidence/G16.api/rpc-test-inventory.md.
- [x] 6. Mutation checks: scripts/backend/mutate-gym.mjs, 24 of 24 caught (docs/evidence/G16.api/mutation-checks.txt).
- [x] 7a. pnpm check green; fresh-replay run green (fresh-replay-run.txt); replay stopped, no g16 container or volume left.
- [x] 7b. Reviews run (code, security with QA-2 text, tdd; all sonnet); critical/high fixed; remainder in handoff.
- [x] 8. Handoff written. Final gates: `pnpm check` exit 0; fresh replay: 12 suites (gym 262, 23, 14 checks, gym, freezes) and verify-contracts passed; mutation 24 of 24; no g16 container or volume left.

## Notes
- SLIP: `node scripts/backend/verify-contracts.mjs` was run once with no target and so read `private.contracts` on the shared
  stack (read-only select). Nothing was changed. Disclosed in the handoff. verify-contracts on the replay passes for 0.5.0.

## Attempt 2 (verifier failed boxes 3 and 4)
- [x] Merged main baba723 (`git merge`), kept main's 0.3.0 and 0.4.0 byte-identical, gym contract renumbered to 0.5.0 and snapshotted.
- [x] package.json backend:test merged, database.types.ts regenerated over 27 migrations (25 main + 2 G16).
- [x] replay-gym.mjs runs main's plan and food suites and verify-contracts; tenancy fixture seeds targets through target.save; plans-harness purges fixture gyms with purgeGym.
- [x] 24 of 24 mutations on the 27-migration replay; reviewer lows taken.
- [x] Final: fresh 27-migration replay, all 12 suites + verify-contracts 0.5.0 passed; pnpm check exit 0; replay removed.
