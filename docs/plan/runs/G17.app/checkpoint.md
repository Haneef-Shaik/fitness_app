# G17.app checkpoint (attempt 3)

Branch `plan/g17-app-owner-screens`, worktree `.claude/worktrees/agent-a2dd0d434d6147ccc`.

## Done and committed
- Attempts 1 and 2: screens, offline roster, outbox, AC37 journey, receipts, import with the fixed backend (see the handoff).
- Attempt 3: the member import takes a picked CSV or .xlsx file (decoder, table rules, delimiter sniffer, .xlsx reader with limits, picker seam, preview with row issues, English and Hindi refusals), review fixes, device journey on a release build, read-backs, privacy check, rewritten timed-setup procedure for goal `G17.app.timed`.
- Gates at the code head: `pnpm check` exit 0 (131 suites, 2,736 tests), native export exit 0.

## If cut off
Nothing is half done. The replay and emulator are torn down at the end of the run; if they are still up, stop them with
`node docs/evidence/G17.app/replay-app.mjs stop <replay dir>` and `adb -s emulator-5558 emu kill`, then confirm `docker ps -a` and `docker volume ls` show no `g17app` entries.
