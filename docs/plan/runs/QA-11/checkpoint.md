# QA-11 checkpoint (attempt 1, branch plan/qa-11-journey-suite)

## Done
- Entry gate: MB-3 and DS-5 Done. Branch renamed.
- `scripts/journeys/`: replay stack (`fitlog_qa11_replay`, 586xx), release APK build (`com.fitlog.app.journeys`,
  loopback-only cleartext), fault proxy (pass/offline/lose-response + reference network profile), seed, device guard
  (exact adb allowlist), server checks (AC01 per exercise; AC14 status-aware fault checks), APK check, output scrubbing,
  dated results, runner `pnpm journeys`, `pnpm journeys:test` (58 tests, all pass).
- `journeys/flows/`: AC01 and AC14 (4 parts). Pre-review full run passed on AVD fitlog-qa11 (emulator-5580).
- Workflow draft `scripts/journeys/ci/journeys.yml` (actionlint 1.7.7 exit 0) + `ci/step-summary.mjs`.
- `docs/evidence/devices.md`, `docs/evidence/QA-11/tool-choice.md`, `ci-workflow.md`, `mutations.txt` (50/50 killed).
- Reviews (code, security, tdd) done once; critical/high fixed (commits db441af, 5f541fb, de62fb1).

## Next
- Final full run `pnpm journeys --serial emulator-5580 --build` (started after de62fb1), then `--break ui`,
  `--break server` (box 4), one short phone run with `--apk` (arm64 build needed for the phone).
- `docs/evidence/QA-11/runs.md`; `pnpm check` (first try had one unrelated jest timeout in owner-screens under gradle
  load: re-run when the build is idle); handoff.

## Surprises
- `scripts/ci/workflow-guard.mjs` refuses any workflow file other than the three reviewed ones, so the journey workflow
  cannot live in `.github/workflows/` without an S1 guard change: the draft sits in `scripts/journeys/ci/`.
- Root `test`/`check` scripts are pinned by `scripts/quality/gate-wiring.mjs`; journey tests get their own script.
- Maestro must run without spawnSync: the fault proxy lives in the runner's process.
