# AP-2 checkpoint

Branch plan/ap-2 (the board ref), fast-forwarded to main d5a10d50 at the start.

Done: F-04 session editor (new files only, member-store.ts untouched): `features/training/history/{session-edit-model,session-edit-apply}.ts`, `SessionEditScreen.tsx`, `SessionEditRows.tsx`, route `/session-edit`, copy `lib/i18n/session-edit-copy.ts` (en and hi), button on F-03. Tests: `session-edit-model.test.ts`, `session-edit-screen.test.tsx` (real store, workout three days old), rows added to `train-states.test.tsx`. No SQL: set.edit/set.delete already work on a completed workout (MB-4); Add set needs `apply_set_commit` to accept a finished workout, so it is left for another goal.

Next: mutation checks of the guards, reviews, pnpm check, then the phone journey (lock /private/tmp/fitlog-phone.lock, replay fitlog_ap2_replay on 624xx, per-run application id com.fitlog.app.ap2journey), captures in both themes, light-token check, handoff.
