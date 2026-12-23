# PL-6 attempt 1 verdict: PASS

Verifier: goal-verifier (read-only; this file written by the orchestrator from its JSON), 23 Dec 2026, branch plan/pl-6 at 0aaef907.

Both boxes met. 15 of 15 re-run mutations caught by the intended check. Gates: pnpm check, native export, backend unit 293/293. pnpm backend:test not run (shared stack); replay passed except the known stale verify-account count (27 expected, 40 found, none from PL-6).

Merge notes: conflicts with plan/g21-api in package.json and scripts/backend/verify-account.mjs. Keep both replay scripts, verify-push.mjs in backend:test, private.gym_programme_copies, private.push_tokens and private.push_deliveries in the table list, and G21's count of 45; rerun verify-account and verify-push on the merged tree.

Low findings:
1. The "with notifications denied" app test failed once in a baseline run under load; passed otherwise (may be load-sensitive).
2. verify-erasure failed 5 of 11 on a heavily reused stack; 11/11 on fresh stacks; cause not established.
3. NewPasswordScreen and signOutThisDevice skip releasePushDevice() (the auth.sessions cascade covers it when the server is reached; only an offline sign-out is exposed).
