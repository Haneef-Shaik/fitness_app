# G20.app attempt 1 verdict: PASS

Verifier: goal-verifier (read-only; this file written by the orchestrator from its JSON), 23 Dec 2026, branch plan/g20-app at 32441a6a.

- Box 1 (unknown evidence never a confirmed absence; contact and verification separate): met.
- Box 2 (calling or chat app only on a deliberate tap; no automated AI call): met.
- Mutations: 23 of 23 from mutate.py and 8 of 8 of the verifier's own, caught by the named tests.
- Gates: pnpm check pass (mobile 308 suites, 5529 tests), native export pass. Not run on a device or against a live server.

Non-blocking follow-ups:
1. screens/CallsScreen.tsx keeps the loaded lists after a refusal (42501), so Try again redraws old names and contact buttons while loading, and they stay if that retry fails offline.
2. calls/OutcomeSheet.tsx keeps a hidden absence_capture choice in the draft when a capture gap appears while the sheet is open (the server refuses it with capture_not_complete).
3. gym_calls_v1 still returns absence and praise alerts for archived members (app filters them; fix on the server in S2/G23).
