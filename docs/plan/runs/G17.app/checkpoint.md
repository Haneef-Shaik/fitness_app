# G17.app checkpoint (attempt 1)

Branch `plan/g17-app-owner-screens`, worktree `.claude/worktrees/agent-a2dd0d434d6147ccc`.

## Done and committed
- Offline roster policy, store, sweeper (24h stop, 72h purge, allow-list), hardened gym outbox (classification, roster gate, resend, discard).
- Screens O-02 to O-11, O-15 to O-17, O-19, O-20 (register list, import, dues, reports, staff, export, coverage, renew, request, requests, correction, reconcile, payment) with route pins and More and Money entries.
- Tests for every screen, navigator cold-link and revocation tests, 26 mutation checks (all killed), `pnpm check` green.
- Review findings (code, security, tdd) fixed in 488cc66 except those listed as open in the handoff.
- Timed-setup procedure, sample file, timing sheet (owner-gated; no timing written).
- Evidence tooling: `docs/evidence/G17.app/{replay-app.mjs,seed-gym.mjs,build-apk.sh,signin.sh,capture-screens.sh,ui.mjs}`.

## Resume here if cut off
1. Device evidence: replay `fitlog_g17app_replay` (ports 590xx) at `/private/tmp/claude-502/s/599490142105/scratchpad/g17app-replay`, seeded by `seed-gym.mjs` (credentials in `scratchpad/creds.json`), APK in `scratchpad/apk`, emulator `emulator-5558` (AVD fitlog-mb3).
2. Captures into `docs/evidence/G17.app/captures/`, AC37 device journey, receipt print and share.
3. Stop and remove the replay: `node docs/evidence/G17.app/replay-app.mjs stop <dir>`; stop my emulator with `adb -s emulator-5558 emu kill`.
4. Write `docs/evidence/G17.app/README.md` and `docs/plan/runs/G17.app/handoff.md`; confirm `git diff main...HEAD -- apps/mobile/package.json` is empty.
