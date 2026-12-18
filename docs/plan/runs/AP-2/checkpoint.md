# AP-2 checkpoint

Branch plan/ap-2 (the board ref), fast-forwarded to main d5a10d50 at the start.

Done: F-04 session editor (new files only, member-store.ts untouched): `features/training/history/{session-edit-model,session-edit-apply}.ts`, `SessionEditScreen.tsx`, `SessionEditRows.tsx`, route `/session-edit`, copy `lib/i18n/session-edit-copy.ts` (en and hi), Edit workout button on F-03. Tests (61): model, apply, screen on the real store, rows in `train-states.test.tsx`. Mutation checks: 23 of 23 killed (`docs/evidence/AP-2/mutations.txt`). Reviews run (code, security, tdd); findings fixed except those listed in the handoff. No SQL: set.edit and set.delete already work on a completed workout (MB-4); "Add set" needs `apply_set_commit` to accept a finished workout, so it is left for another goal.

Device: replay `fitlog_ap2_replay` (624xx) is up in /private/tmp/claude-502/s/966233228089/scratchpad/ap2-replay (stop it with `node docs/evidence/AP-2/tools/replay.mjs stop <dir>`); release APK (application id com.fitlog.app.ap2journey) built from b0f4b753 in .../scratchpad/apk/fitlog-ap2-journey.apk. The phone lock was held by another agent (sc1perf); waiting for it.

Next: take the phone lock, seed (`server.mjs member`), run `journeys.sh` setup then ac17, captures in both themes, light-token check (+ negative control), `pnpm check`, expo export, handoff. Release the lock, stop the replay.
