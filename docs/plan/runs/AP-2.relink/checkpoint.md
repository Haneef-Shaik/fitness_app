# AP-2.relink checkpoint (attempt 1, branch plan/ap-2-relink)

Done:
- Box 1: member-store.ts split (commit 4fb44928): 924 -> 775 lines, 261 suites / 4861 tests before and after; the store mutation script now follows moved text (`--files` filter added), 30 of 30 member-store mutants killed (docs/evidence/AP-2.relink/split-mutants.txt).
- Box 2 and 3 backend: domain `relink.ts` (rules, preview, payload and outcome schemas), contract 0.13.0, migration `20261221090000_ap2_session_relink.sql`, AC38 fixture with six relink scenarios (TypeScript `ac38.test.ts`, SQL `verify-schedule.mjs`), `verify-relink.mjs` (12 checks), `mutate-relink.mjs`, `replay-relink.mjs`, regenerated database.types.ts, RPC inventory row.
- Disposable replay: /private/tmp/fitlog-ap2relink-replay (project fitlog_ap2relink_replay, ports 6272x), tool docs/evidence/AP-2.relink/tools/replay.mjs. STOP IT when done: `node docs/evidence/AP-2.relink/tools/replay.mjs stop /private/tmp/fitlog-ap2relink-replay`.

Next:
- SQL mutation run result (docs/evidence/AP-2.relink/mutations-sql.txt), domain mutation checks, fresh `pnpm backend:test:replay-relink`.
- Box 4: client: transport/api for session.relink (hint kept), store.relinkWorkout (new module, member-store.ts must stay < 800), preview screen on SessionDetail (six states, en+hi), tests.
- Box 5: Android release journey flow journeys/flows/, phone lock protocol, evidence in docs/evidence/AP-2.relink/.
