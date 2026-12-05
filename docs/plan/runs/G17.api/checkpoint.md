# G17.api checkpoint (attempt 1)

Branch `plan/g17-api-register-finance`, branched from main (cd9546e); main has not moved (0 commits behind). Migrations 20261212090000 to 090300 are mine. Contract 0.6.0 (main holds 0.5.0).

## Done and committed
- All four migrations, the domain schemas and reference ledger, the permission fixture, the suites (import, finance, register, lifecycle, freeze projection, tenancy rebound), perf harness, 26 guard mutations (26 of 26 caught), replay runner and its tests.
- Review triage and fixes (code-reviewer, security-reviewer, tdd-guide, all sonnet): private lifecycle state, replay on an offboarded gym, reviewed-duplicate external IDs, export purge, valid-through, phone neutralisation, group null checks, raw-cell drop, and the new tests.
- Contract 0.6.0 snapshot, `database.types.ts` regenerated from the replay, `pnpm check` exit 0, mobile `expo export` exit 0.
- Replay now also runs MB-1's identity suites (identity, onboarding, auth-email, ac16, identity-guards) and the training.v1 SQL check; each passed on a replay by hand (37, 29, 10, AC16 SQL, 47 checks).
- Handoff written (`handoff.md`) and evidence in `docs/evidence/G17.api/`.

## Left
1. The last full combined replay run (all suites incl. identity) is running into `docs/evidence/G17.api/fresh-replay-run.txt`; when it passes, update the Gates rows of the handoff with its result and the new p95 file.
2. Handoff corrections: header HEAD, H1 inherited from main (G16 policy) with `external_id` the only column G17 adds, mobile gate line, replay suite list.
3. Final block: BOXES 3/4 (box 4 is a local replay, not hosted staging).
4. Replay cleanup: `docker ps` / `docker volume ls` on g17 must be empty (verify stops and removes it).
