# G18.api checkpoint (attempt 2)

Branch `plan/g18-api`. Replay: disposable `fitlog_g18_replay`, ports 6442x, never the shared stack (stopped at the end).

## Done and committed
- Attempt 1 (boxes 1-3, H1 for register notes, tags, external ID): migrations 20261222090000, 090100, 090200, suites, contract 0.14.0.
- Attempt 2 (box 4 verifier failure, staff-typed ledger text): RED check d23aa1c8 first (`docs/evidence/G18.api/attempt2-red.txt`), then migration 20261222090300 (member branch of `gym_record_read` closed on nine tables, strip helpers, `gym_freezes_view`, card and account read without staff text), contract 0.15.0 (card gains `freezes`), fixture `gym-permissions.v1.json` (member none on the nine tables), suite updates (link 49 checks, roles 23, messages repeatable), 27 new H1 mutations with `expect`, messages mutations re-run clean.
- Gates: fresh `pnpm backend:test:replay-g18` green (25 suites), `pnpm check` exit 0, `node --test scripts/backend/*.test.mjs` 252 pass, mutation runner 84/84 link and 45/45 messages.

## Left
- Nothing: all evidence and the handoff are written. Handoff: `docs/plan/runs/G18.api/handoff.md`.
