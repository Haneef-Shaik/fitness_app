# PL-2 verdict, attempt 1: fail

Verifier (Sonnet), 21 Dec 2026, on `plan/pl-2` at 1fc66b65. All three Done-when boxes met on evidence; the attempt fails on one quality finding.

**Finding.** Deleting the URL redaction rule (`[/https?:\/\/[^\s)'"]+/g, '[url]']`) from the monitoring scrub leaves every test green, in the app (`apps/mobile/src/lib/__tests__/monitoring.test.ts`, 15/15) and on the server (`scripts/backend/server-monitoring.test.mjs`, 8/8). The fixture URL carries a UUID and a JWT, so the id and token rules hide the missing URL rule. A URL like `https://<ref>.supabase.co/rest/v1/body_entries?weight=81` would reach Sentry with health data in its query string. Row R3 of `docs/evidence/PL-2/mutations.md` claims the URL part was killed; it was not.

**Fix asked.** Add a URL case with no UUID and no token (https and plain http) to both test files, asserting `[url]` is present and neither the host nor the query survives, in the message and in the exception text. Re-run the URL-deletion mutant on both sides and show it red. Correct R3 and add the new killed row.

**Accepted for Box 1.** A run from the proof branch plus a unit-tested main-only guard is acceptable. The integrator must confirm the first `main` run of "Staging deploy": event push, head_branch main, head_sha equal to the merge commit, success; the `staging-deploy-record` artifact shows that commit, migrationVersion 20261221090000 (or newer) and applied equal to total; copy the record into `docs/evidence/PL-2/` and link the run. If the main run fails, PL-2 reopens. The integrator also runs `pnpm backend:test` on the shared stack.

**Accepted risk (coordinator).** H2: the operator's personal Supabase token sees production; the lock is the project-name and ref check (guard mutants D1 and D2 caught). A staging-only account is the owner's to create later.

**Small items.** The staging test-account password was partly shown in the implementer's own session log: rotate it. `verify_jwt` for `monitoring-check-v1` is not pinned in config. The GitHub environment has `can_admins_bypass` true.
