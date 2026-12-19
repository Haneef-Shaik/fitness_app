# AP-2.relink checkpoint (attempt 1, branch plan/ap-2-relink)

Done:
- Box 1: member-store.ts split (commit 4fb44928): 924 -> 775 lines, 261 suites / 4861 tests before and after; the store mutation script now follows moved text (`--files` filter added), 30 of 30 member-store mutants killed (docs/evidence/AP-2.relink/split-mutants.txt).
- Box 2 and 3 backend: domain `relink.ts` (rules, preview, payload and outcome schemas), contract 0.13.0, migration `20261221090000_ap2_session_relink.sql`, AC38 fixture with six relink scenarios (TypeScript `ac38.test.ts`, SQL `verify-schedule.mjs`), `verify-relink.mjs` (12 checks), `mutate-relink.mjs`, `replay-relink.mjs`, regenerated database.types.ts, RPC inventory row.
- Disposable replay: /private/tmp/fitlog-ap2relink-replay (project fitlog_ap2relink_replay, ports 6272x), tool docs/evidence/AP-2.relink/tools/replay.mjs. STOP IT when done: `node docs/evidence/AP-2.relink/tools/replay.mjs stop /private/tmp/fitlog-ap2relink-replay`.

Done since:
- Box 4: client (commits a07ec660, c34f150a, 0b7e5463): relinkLocally + store.relinkWorkout (queued as session.relink), RelinkSheet/RelinkStatus on the session detail screen, six states, en+hi, 14 store tests and 19 screen tests.
- Box 5 prepared (commit be6cd1f4): journeys/flows/ac38-relink.yaml, scripts/journeys/seed-relink.mjs, checkAc38, AC38 entry in journeys.mjs, README row; preflight on the journey replay passed (docs/evidence/AP-2.relink/journey-preflight.txt).
- Journey replay (fitlog_qa11_replay, 586xx) is RUNNING in /private/tmp/fitlog-ap2relink-journey: stop it with `node <scratchpad>/jstack.mjs stop` or `pnpm exec supabase stop --no-backup --workdir /private/tmp/fitlog-ap2relink-journey`.
- Release APK build: /private/tmp/fitlog-ap2relink-apk (built without the phone lock).

Blocked on: the phone (f24d6dbc) showed a secure lock screen (deviceLocked=1) at the first attempt; it cannot be unlocked from here. Retry: `zsh docs/evidence/AP-2.relink/tools/phone-run.sh /private/tmp/fitlog-ap2relink-journey /private/tmp/fitlog-ap2relink-results --apk /private/tmp/fitlog-ap2relink-apk/fitlog-journeys-arm64-v8a.apk` (takes the phone lock itself).

Next:
- UI/domain/store mutation checks with recorded output; full mobile test:ci (coverage ratchet); pnpm check; expo export; fresh `pnpm backend:test:replay-relink` after stopping my 627xx replay.
- Checks P1-P5 and P3b, then the reviewers, then the handoff.
