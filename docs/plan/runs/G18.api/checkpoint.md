# G18.api checkpoint (attempt 1)

Branch `plan/g18-api` (claimed on main at 1a1b7796). Replay: disposable `fitlog_g18_replay`, ports 6442x, never the shared stack.

## Done and committed
- Migrations 20261222090000 (H1 card, policies, older account read), 090100 (messaging adapter), 090200 (gym links).
- Suites: verify-gym-link (46 checks), verify-gym-messages (22), edits to tenancy, roles, permission fixture; contract 0.14.0 with `gymLink.ts` and tests; `database.types.ts` regenerated.
- `mutate-g18.mjs` (about 100 guard mutations), `replay-g18.mjs` and its unit test, `pnpm backend:test:replay-g18`.
- Review round 1 fixes (code, security and test reviews): unlink from an offboarded gym, payment note on `gym_account_v1`, attempt bound at claim, lock order, token length bound, invite body scrub trigger, registry rows, plpgsql lint.

## Left
- Final full mutation run output in `docs/evidence/G18.api/mutation-checks.txt`, fresh full replay in `fresh-replay-run.txt`, then `handoff.md` and the final report.
