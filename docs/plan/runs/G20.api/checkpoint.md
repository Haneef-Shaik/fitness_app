# G20.api checkpoint (attempt 1)

Complete. Everything is committed on plan/g20-api: red suites first (f29a6ffd), migrations and contract 0.17.0, mutation runner, review fixes, and a last hardening pass (contactAllowed, route hints, title-only expect validator, 15 more mutations).
Final proofs: 106 of 106 mutations caught on a clean replay, suites repeatable (twice more), `pnpm backend:test:replay-g20` 31 suites green, `pnpm check` exit 0. Nothing left to resume; the handoff is docs/plan/runs/G20.api/handoff.md.
