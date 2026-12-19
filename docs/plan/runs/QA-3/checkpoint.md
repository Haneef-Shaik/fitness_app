# QA-3 checkpoint (attempt 1, 19 Dec 2026, after the second interruption)

## Box by box
| Box | State |
| --- | --- |
| 1 member scenarios on a release build | AC01, AC14, AC38, AC05, AC16 (unit), AC18, AC19, AC42, AC04 manual, AC02, D17 part (AC14/AC29) passed on the CPH2381 with server checks (runs 1-7 and run9). AC03/AC17 (MST flows 2-4), SW part 5 (AC29 other member) and KB/LT/CS still need a clean device pass: see "Next". AC15, AC16 timezone and AC30 export/erasure are not on the device (backend suites and jest): say so in the handoff |
| 2 a11y audit | jest section done (`docs/evidence/a11y-audit.md`, 19 Dec). Device section to write after the LT run (view-tree audit at 200%, TalkBack = not doable, Reduce Motion = not done unless time) |
| 3 measurements | Download size DONE: `docs/evidence/QA-3/download-size.md` (30.8 MB estimate for the CPH2381, universal APK 55.3 MB). Cold start: CS journey (30 runs) in run9 (see its summary.json when finished). Set-commit p95: tapbench APK built at `/private/tmp/fitlog-qa3-tap/fitlog-sc1-tapbench.apk` (from 500ca789, built with --reset-cache), NOT yet run on the phone |
| 4 DEC-13 / no invented data | met (`no-invented-data.md`, ledger row written) |
| 5 PRD 23.1 and DEC-12 | met (worktree copy of docs/PRD.md) |
| 6 SC-1 weight bug | met (red evidence, fix, mutations); the journey flow `common/log-set.yaml` retypes a dropped first key: say so |
| 7 D17 parking | met in jest and on the phone (run9 D17 journey: flows 1-4 passed) |
| 8 keyboard | jest met; device captures: kb-1..kb-6 flows exist, run8 evidence was tainted by my own interference and deleted. The geometry check (`keyboardCheck`) reported "keyboard not open" after the flow although the screenshots show it open: the uiautomator dump after Maestro exits does not list the IME window. To do live: find a dump or dumpsys method that does (see Next) |
| 9 flows/journey | drift list in `journey-drift.md`; one full journey run passed earlier (AC01/AC14/AC38) |

## Code changes since the last handback
Metro cacheVersion now includes EXPO_PUBLIC_JOURNEY_FONT_SCALE (reviewer HIGH); `useKeyboardScroll` also reveals after a tap moves the focus
with the keyboard open (reviewer MEDIUM; mutation checks in `keyboard-focus-mutations.txt`); harness tests for the allowlist, scrub, LT build
guard (`needsFontScale`), KB captures, D17 wiring, p95. Committed as 6c74de01.

## State of things
- Phone lock: held by run9 (`qa-3-implementer-a02906719b6280fd9`); the run's wrapper releases it. If no `journeys/run.mjs` process is alive and the lock is mine, remove it and `adb uninstall com.fitlog.app.journeys`.
- Run9 (`docs/evidence/QA-3/runs/run9-ms`, journeys D17, SW, MST, CS on the old APK): untracked; prune with `zsh docs/evidence/QA-3/tools/prune-run.sh <run dir>` before committing. SW part 5 failed only because the flow regex had `\\.` (fixed in 6c74de01).
- Never touch the phone while a run is going and never delete a results dir of a running run: run8 was ruined by my own `rm`, `adb uninstall` and a second launch that removed the `adb reverse`.
- APKs built from the current code (keyboard focus fix): normal `/private/tmp/fitlog-qa3-apk2/fitlog-journeys-arm64-v8a.apk`, 200% `/private/tmp/fitlog-qa3-apk-200c/fitlog-journeys-arm64-v8a-text2.apk`. The older `/private/tmp/fitlog-qa3-apk/...` lacks the focus fix.
- Replay: running (port block 629, dir /private/tmp/fitlog-qa3-replay); stop at the very end with `JOURNEY_PORT_BLOCK=629 JOURNEY_PROJECT_ID=fitlog_qa3_replay node docs/evidence/QA-3/tools/replay.mjs stop /private/tmp/fitlog-qa3-replay`.
- AAB and bundletool in /private/tmp/fitlog-qa3-aab and /private/tmp/fitlog-qa3-bundletool (untracked temp). That AAB was built after a 200% build without the cache key fix, so its JS may carry the 200% flag: size is unaffected.

## Next (in order)
1. Run `--only D17,SW,MST,KB,LT,CS` as needed on the new APKs (LT and KB on the 200% APK; the rest on the normal one), one phone session at a time through phone-run.sh; prune; commit.
2. Fix the keyboard geometry capture (try `uiautomator dump` taken while the IME is up from inside the flow, or `dumpsys window` InputMethod frame; allowlist only an exact read-only call, with tests).
3. Tapbench p95: `zsh docs/evidence/QA-3/tools/phone-lock.sh node docs/evidence/SC-1/tools/tap-p95.mjs --serial f24d6dbc --package com.fitlog.app.tapbench --apk /private/tmp/fitlog-qa3-tap/fitlog-sc1-tapbench.apk --commit 6c74de01 --out docs/evidence/QA-3/set-commit-p95.md` (3 runs, keep worst; bar p95 under 100 ms).
4. Write README matrix, a11y-audit device section, journey-drift, handoff (erasure default and backend follow-up; synthetic B_PASSWORD in history of 654caa61; backend:test left to the integrator).
5. `pnpm check`, native expo export, `node --test scripts/journeys/*.test.mjs`; stop the replay; release lock; SubagentHandback.

Erasure default (coordinator, 19 Dec): parked sets stay encrypted, hidden and never sent until re-admission or `user_not_found`; a server-side erasure signal (and a retention rule for parked sets) is a follow-up for the backend lane (no migration here).
