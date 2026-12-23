# G22.api attempt 1 verdict: PASS, rebase required before merge

Verifier: goal-verifier (read-only; this file written by the orchestrator from its JSON), 23 Dec 2026, branch plan/g22-api at a3882bdf.

Both boxes met. 14 of 14 mutations caught. Gates pass on the branch; backend proven on a disposable replay (pnpm backend:test not run, shared stack).

Before merge (implementer):
1. Rebase onto main; six conflicted files (keep both sides in package.json, gym-fixtures.mjs, verify-gym-tenancy.mjs, database.types.ts; contract.ts stays 0.19.0; manifest.json takes main's).
2. Rename both migrations to sort after 20261227090000 (use 20261227100000 and 20261227100100, below G18.join's 20261228), and update replay-g22.test.mjs and gymChallenges.ts.
3. verify-account.mjs actor-reference count 45 to 51.
4. Delete the branch's 0.19.0.json, regenerate the snapshot and database.types.ts.
5. Re-run all gates.

Open, not blocking: challenge opt-in history is kept after unlink or erasure (R-4/DEC-04); private streak capped at 104 weeks; the registry reason for gym_member_commands says it stores the alias but the code strips it.
