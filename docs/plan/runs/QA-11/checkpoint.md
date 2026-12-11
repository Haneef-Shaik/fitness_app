# QA-11 checkpoint (attempt 1, branch plan/qa-11-journey-suite)

## Done
- Entry gate: MB-3 and DS-5 Done. Branch renamed.
- `scripts/journeys/`: replay stack (`fitlog_qa11_replay`, 586xx), release APK build (`com.fitlog.app.journeys`,
  loopback-only cleartext), fault proxy (pass/offline/lose-response + reference network profile), seed, device guard,
  server checks, dated results, runner `pnpm journeys`, `pnpm journeys:test` (32 tests).
- `journeys/flows/`: AC01 and AC14 (4 parts). AC14 passed via the runner on AVD fitlog-qa11 (emulator-5580), AC01 flow
  passed standalone.
- Workflow draft `scripts/journeys/ci/journeys.yml` (actionlint 1.7.7 exit 0) + `ci/step-summary.mjs`.
- `docs/evidence/devices.md`, `docs/evidence/QA-11/tool-choice.md`, `journeys/README.md`.

## Next
- Full one-command run with --build on emulator-5580 (running), copy summary to docs/evidence/QA-11/.
- `--break ui` and `--break server` runs (box 4).
- One short phone run with --apk (check no other install in progress; uninstall com.fitlog.app.journeys after).
- Mutation checks of the runner's guards, reviews, handoff.

## Surprises
- `scripts/ci/workflow-guard.mjs` refuses any workflow file other than the three reviewed ones, so the journey workflow
  cannot live in `.github/workflows/` without an S1 guard change: the draft sits in `scripts/journeys/ci/`.
- Root `test`/`check` scripts are pinned by `scripts/quality/gate-wiring.mjs`; journey tests get their own script.
- Maestro must run without spawnSync: the fault proxy lives in the runner's process.
