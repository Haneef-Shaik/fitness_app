# G17.app checkpoint (attempt 5)

Branch `plan/g17-app-owner-screens`, worktree `.claude/worktrees/agent-a2dd0d434d6147ccc`.

## Done and committed

- Attempts 1 and 2: screens, offline roster, outbox, AC37 journey, receipts, import with the fixed backend (see the handoff).
- Attempt 3: the member import takes a picked CSV or .xlsx file (decoder, table rules, delimiter sniffer, .xlsx reader with limits, picker seam, preview with row issues, English and Hindi refusals), review fixes, device journey on a release build, read-backs, privacy check, rewritten timed-setup procedure for goal `G17.app.timed`. Its claim "`pnpm check` exit 0 at `9e5e749`" was **false**: the check exited 1 (touched-format, `native-picker.test.ts` unformatted; it ran while that file was still untracked). Corrected in the handoff.
- Attempt 4: bounded streaming zip reader, the 1904 date system, phone reshaping, namespace-prefixed XML, bounded cell text, duplicate-entry and row-order refusals, device re-walk.
- Attempt 5 (after the verifier failed attempt 4 on one defect): a number in a date column is read as a date only when its cell is date-formatted (`import/date-styles.ts`, `xlsx.ts`, `table.ts`, English and Hindi row sentences). RED `6212eb5`, fix `31d3d3c`, more tests `a1112f3` and `521d1df`, fixtures `65bffa3`. Mutation checks 42 of 42 killed. Figures corrected and measured with timestamps. Device re-walk on a release build of `521d1df`. Reviews done.
- Attempt 5 follow-up (the coordinator corrected the spec): built-in ids 18 to 21 and 45 to 47 are times, not dates. RED `30ba175` (7 failing tests), fix `2391068` (id table only). Mutation harness run once, alone: 47 of 47 killed. No device re-walk (pure id table; the verifier re-walks on the final head).
- Merge of main (after attempt 5 passed): `git merge main` at `5448ee3`, one conflict (`gym-outbox.ts`, six hunks) resolved by hand, merge commit `340bf06`; review fixes `fe29fa6` (RED), `68677b2` (fix), tests `8bd9b20`, `ee70979`. Merged-code device journey (offline payment, 150-row import) with `merge-*` captures. See the handoff, "Merge of main".
- Gates at the final head: see the Gates table of the handoff (real output quoted there).

## If cut off

Nothing is half done. The replay and emulator are torn down at the end of the run; if they are still up, stop them with
`node docs/evidence/G17.app/replay-app.mjs stop <replay dir>` and `adb -s emulator-5558 emu kill`, then confirm `docker ps -a` and `docker volume ls` show no `g17app` entries. After any `build-apk.sh` run, `git checkout -- apps/mobile/package.json` and check `git diff main --numstat -- apps/mobile/package.json` shows `3 0` (three dependency lines).
