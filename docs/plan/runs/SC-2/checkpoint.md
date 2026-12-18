# SC-2 checkpoint (attempt 1, branch plan/sc-2-train-history)

Worktree: .claude/worktrees/agent-a02e63967aba3903e. Base: main 457c008d.

## Done (committed, tests green)
- history model + F-01/F-02/F-07 History, F-03 workout detail (+ change times), F-05 previous + repeat, F-06 compare
  (`features/training/history/`), tests `history-model.test.ts`, `history-screens.test.tsx`.
- Shared frame: `parts/TrainFrame.tsx` (cached banner + support ref), `parts/use-action.tsx`, `parts/Ink.tsx`.
- C-01 hub (`TrainScreen.tsx`), E-01 start with Counts toward (`start/`), E-10 recovery card; tests `start-*.test`.
- Copy: `lib/i18n/training-copy.ts` (spread in en.ts/hi.ts). Routes added in `shell/routes.ts` (S? request in handoff).

## Next (order)
1. C-02..C-09 programmes (programmes list, detail, edit+day+prescription, archive) -> routes `/programmes`, `/programme-edit`.
2. D-01..D-04 library, detail, custom editor, muscles; E-05 add/swap.
3. E-02 session list sheet, E-06/E-07, E-12 plates, E-13 supersets (small LoggerView hook only).
4. C-08 schedule, F-04 edit set.
5. state-matrix test over all screens; then emulator 5710, replay fitlog_sc2_replay, APK, journeys (AC02/AC15/AC38/E-10), Light check + Figma sheets.
6. reviews, handoff.

## Resources
Emulator: not started. Replay: not started.

## Update (turn ~135)
- All screens committed; pnpm check green (jest 4203 pass, tsc, eslint, coverage ratchet, touched-format, plan check).
- Replay fitlog_sc2_replay up (dir scratchpad/sc2-replay, API 60921, DB port 60925: 60922 refused connections on this Mac so
  55322 maps to 60925 in tools/replay.mjs). AVD fitlog-sc2 copied from fitlog-sc6; emulator port 5710 (not yet started).
- Tools copied to docs/evidence/SC-2/tools (ports 609xx, emulator-5710, AVD fitlog-sc2). Next: build release APK, run journeys,
  captures, Figma sheets, mutation checks, reviews, handoff.

## Checkpoint after the 300-turn interruption (HEAD f0dbd366 + evidence)
Done-when boxes:
1. Screens with the 19.3 states, t() with en and hi: MET in code and jest (train-states.test.tsx table, 366 training+i18n tests, pnpm check green at 7d7fc386; re-run needed after the review fixes).
2. AC02, AC15, AC38, on a release APK through the UI: AC02 PASS, AC15 PASS (run.log). AC38 PARTIAL: Missed vs Today vs Unscheduled, no double completion PASS; the History/Schedule/Delete part FAILED in the script (not yet shown to be an app bug): next step is to run it by hand on a fresh ac38 member and fix the script or the app. Concurrent finish/relink needs a second actor and a server relink path: gap to state.
3. E-10 resume after kill on a release build: MET (run.log, e10 rerun at 10:59-11:00, server completed 1 1).
4. Dark and Light captures beside Figma frames: captures exist in docs/evidence/SC-2/captures (C-05 and F-07 may be wrong theme: recapture); NOT yet done: sheet.py (run from repo root), light-token-check.py, mutate.sh run.
Left: AC38 UI-by-hand, recapture C-05/F-07, sheets, light check, mutation run, merge main, pnpm check + native export, handoff.md.
Emulator 5710 and replay fitlog_sc2_replay (dir in scratchpad/sc2-replay, API 60921, DB 60925) are still running: stop both at the end.
