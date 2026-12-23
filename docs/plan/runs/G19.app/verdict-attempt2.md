# G19.app attempt 2 verdict: PASS (two boxes; cold start moved to G19.cold, OD23-G19CS)

Verifier: goal-verifier (read-only; this file written by the orchestrator from its JSON), 23 Dec 2026, branch plan/g19-app-visits at d60376b2.

Box 1 (AC08) met: 95 ms p95 durable, n=30. Box 3 met: pnpm check 316 suites, 5641 tests; 26 of 27 mutations killed (survivor: no test for a forget issued while the very first save is queued; the code handles it). Cold-start numbers reproduce from the raw files: reference 3980 ms p95, direct 2871 ms.

Follow-ups (low, not blocking):
1. A Settings sign-out while an access read is in flight can save the gym link again.
2. Some sign-out paths do not clear the kept links: onboarding, eligibility, NewPasswordScreen back to login, a session lost without a refusal. Use a removal counter and one clear on every sign-out path.
3. clearCachedCard returns early on an empty snapshot.
4. Offline delivery evidence is indirect (no server.json in G19O).
5. When G18.join merges, G19A, G19B, G19C, G19O and G19T still start with phone sign-in and need the email flow.
