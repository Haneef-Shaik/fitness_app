# G20.api checkpoint (attempt 1)

Done, committed on plan/g20-api:
- RED commit f29a6ffd: three server suites, fixtures, domain test, replay runner (red evidence in docs/evidence/G20.api/red.txt, red-domain.txt).
- GREEN: migrations 20261224090000 and 20261224090100, packages/domain/src/gymRetention.ts, contract 0.17.0, samples, database types, tenancy catalog, mutation runner mutate-g20.mjs.
- Reviews (security, code, tdd) run once; fixes applied for: claim head-of-line blocking (DEFER moves run_after 15 minutes on), skipped/void offsets follow a moved end date, absence alert not raised for a member with a visit since the window and closed by a late visit inside the evidence period, narrowed MESSAGE_REFUSED catch, per-gym failure isolation in the fleet sweeps, PHONE_CHANGED recheck, top-level health-flag scan, member id check on the reminder list; many new tests and mutations (hardening block).

Next, if resumed: run the three suites twice on the final replay, then `pnpm backend:test:replay-g20` fresh (evidence/fresh-replay-run.txt), `pnpm check`, `node --test scripts/backend/*.test.mjs`, `node scripts/backend/check-sql-sources.mjs`, then write the handoff and stop the replay (project fitlog_g20_replay, ports 649xx; remove by name only).
