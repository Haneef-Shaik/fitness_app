# QA-11: the journeys in CI, and how far it is proved without a hosted run

Box: *CI runs the journeys on an emulator, nightly or on demand, and keeps the results by date (run linked).*

**Status: the workflow is admitted and pushed; the hosted run (id 50341788053) is green.**
Attempt 2 (18 Dec 2026): hosted CI is green on main (PL-1), the workflow was moved into `.github/workflows/` and the
guard now admits it. This file describes the workflow and the guard; the run link and artifact are in
`docs/plan/runs/QA-11/handoff.md`.

## The workflow

`.github/workflows/journeys.yml`. Job `journeys` on `ubuntu-latest`:

- triggers: `schedule` (nightly, 20:30 UTC = 02:00 India time) and `workflow_dispatch` (on demand). It never runs on
  `pull_request` or `push`, so it cannot stand in for or block a required check;
- `permissions: contents: read`, checkout with `persist-credentials: false`, every action pinned to a full commit
  SHA (checkout, setup-node and pnpm/action-setup at the same commits as `mobile-ci.yml`; setup-java v6.3.0,
  android-emulator-runner v2.38.0, upload-artifact v7.0.2);
- Maestro 2.10.0 from its GitHub release, checked against a pinned sha256 before it is unpacked (no `curl | bash`);
- KVM enabled, then `reactivecircus/android-emulator-runner` boots an API 34 `google_apis` x86_64 emulator
  (`pixel_6`, 4 GB) and runs the same one command as locally:
  `pnpm journeys --serial emulator-5554 --build --abi x86_64 --results artifacts/journeys`;
- **results by date:** the runner writes `artifacts/journeys/<UTC date>/<time>Z-<device>/`; a step deletes the APK,
  then the artifact `journeys-<UTC date>-run<run id>` is kept 90 days; `ci/step-summary.mjs` writes the dated
  results table to the run page, so the run link shows them without a download.

**Changed 28 December 2026:** the replay and the APK build now run in their own step before the emulator boots
(`scripts/journeys/ci/prepare.mjs`), and the emulator step passes `--apk` and `--stack-dir` instead of `--build`. Built
beside the emulator, the APK starved it, and a frozen home screen covered the app.

## How the guard admits it

`scripts/ci/workflow-guard.mjs` keeps refusing every workflow file except the three required ones and this one
optional, non-required file. `scripts/ci/journeys-workflow.mjs` judges it: only `workflow_dispatch` and the one
reviewed nightly cron (never `push`, `pull_request`, `pull_request_target` or `workflow_run`); the job id is only
`journeys` (never `check`, `backend` or `ci-guard`) with no display name, `needs`, `if` or `strategy`; read-only
permissions; the `journeys-` concurrency group, which no required workflow may use; a hosted ubuntu runner and a
120-minute cap; no secret, token, `GITHUB_ENV`, `continue-on-error` or expression in `run`, `with.script` or `env`;
every action at a reviewed full commit. Tests: `scripts/ci/journeys-workflow.test.mjs`; mutation record:
`docs/evidence/QA-11/mutations-guard.txt`. The three required workflows are judged exactly as before, from both the
`backend` and the `ci-guard` job.

## Local proof, as far as it goes

| Check | Command | Result (18 Dec 2026) |
|---|---|---|
| Workflow syntax, expressions, action inputs and the shell steps (shellcheck) | `docker run --rm -v "$PWD/.github/workflows:/w:ro" --workdir /w rhysd/actionlint:1.7.7 -color=false -verbose journeys.yml` | `Found total 0 errors`, exit 0 |
| The runner's unit tests (the workflow's first test step) | `pnpm journeys:test` | see the handoff's gates |
| The exact command the emulator step runs, on a local emulator | `pnpm journeys --serial <emulator> --build` (arm64-v8a locally; CI passes `--abi x86_64`) | see `runs.md` |
| The run-page summary | `node scripts/journeys/ci/step-summary.mjs artifacts/journeys` | see `runs.md` |

Also proved locally on 18 Dec 2026: `node scripts/journeys/build-apk.mjs --abi x86_64` builds a release APK whose only native code is x86_64 and whose package is `com.fitlog.app.journeys` (aapt2). It cannot run on this arm64 Mac.

Not provable locally: the hosted runner itself, KVM on it, running the x86_64 build, the emulator runner action, the Maestro
download and the artifact upload. `act` cannot boot a KVM Android emulator on a Mac, so a local `act` run would prove
nothing more than actionlint does; it was not used.

## Hosted run: green (18 Dec 2026)

| Field | Value |
|---|---|
| Workflow | `.github/workflows/journeys.yml` ("Journeys"), started with `gh workflow run journeys.yml --ref plan/qa-11-journey-suite-2` (`workflow_dispatch`) |
| Run | https://github.com/Haneef-Shaik/fitness_app/actions/runs/50341788053 (id `50341788053`) |
| Started, finished | 18 Dec 2026, 16:46Z to 17:10Z (about 24 min) |
| Branch commit | `6d9a9922` (the flow fixes below on top of main `230880be`) |
| Conclusion | **success**, job `journeys` |
| Runner and device | `ubuntu-latest`, x86_64 Android emulator, API 34 (`google_apis`, `pixel_6`, 4 GB), release APK built on the runner (about 13 min, x86_64, package `com.fitlog.app.journeys`) |
| Result line | `PASS: 2 passed, 0 failed`: AC01 (5 min) and AC14 parts 1 to 4, server check clean |
| Artifact | `journeys-2026-12-18-run50341788053` (530,890 bytes, kept until 18 Mar 2027); no APK inside; `summary.json` and `junit.xml` copied to `runs/2026-12-18/164835Z-hosted-ci-x86_64/` |

Three earlier runs on the way failed (50329038688, 50333438566, 50338483578), and what they found (all in the flows, none in the workflow):
- Run 50329038688 (on `main`, 15:40Z): the first keystrokes after a tap were lost on the slow hosted emulator, so the
  password field stayed empty and the app answered "That email and password do not match". `common/sign-in.yaml` now
  types each field with pauses and an erase, and retypes the password once on that refusal.
- Run 50333438566: that fixed sign-in, then stopped on screens SC-2 had changed on `main` (the Train hub, the start
  screen, the programme editor, the session page). The flows were rewritten for them.
- Run 50338483578: an Android "Pixel Launcher isn't responding" dialog covered the app at start. `common/dismiss-system-dialog.yaml`
  taps Wait on a launcher, System UI or Google not-responding dialog; the app's own dialog is deliberately not matched.
- Run 50341788053: green.
