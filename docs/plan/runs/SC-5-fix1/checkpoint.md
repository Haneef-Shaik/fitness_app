# SC-5-fix1 checkpoint

Follow-up fix, no board card. Branch `plan/sc-5-fix1-offline-cold-start` from main 98ffcc8.

- [x] Orientation: read OnboardingGate, auth-rules, session-actions, first-run, SC-5 docs. Own replay `fitlog_sc5_replay` (569xx) started from the scratchpad dir `sc5fix1-replay`.
- [ ] Step 1: temporary capture build (diagnostic logging in the gate), reproduce on emulator-5556, record the real error.
- [ ] Step 2: tests first with the real shapes (red), then the fix (green).
- [ ] Step 3: release build with the fix, offline journeys, SC-5 J1-J5 re-run.
- [ ] Step 4: mutation checks, reviews, gates, handoff, teardown.
