# QA-11: the journeys in CI, and how far it is proved without a hosted run

Box: *CI runs the journeys on an emulator, nightly or on demand, and keeps the results by date (run linked).*

**Status: not met. There is no hosted run to link.** The workflow is written and checked locally; a hosted run needs
two things outside this goal: hosted CI itself (PL-1, waiting on the owner's push and branch protection), and an S1
change that admits the workflow file (below). Nothing here claims a hosted run.

## The workflow

`scripts/journeys/ci/journeys.yml` (draft location, see the next section). Job `journeys` on `ubuntu-latest`:

- triggers: `schedule` (nightly, 20:30 UTC = 02:00 India time) and `workflow_dispatch` (on demand). It never runs on
  `pull_request` or `push`, so it cannot stand in for or block a required check;
- `permissions: contents: read`, checkout with `persist-credentials: false`, every action pinned to a full commit
  SHA (checkout, setup-node and pnpm/action-setup at the same commits as `mobile-ci.yml`; setup-java v6.3.0,
  android-emulator-runner v2.38.0, upload-artifact v7.0.2, each resolved with `git ls-remote` on 12 Dec 2026);
- Maestro 2.10.0 from its GitHub release, checked against a pinned sha256 before it is unpacked (no `curl | bash`);
- KVM enabled, then `reactivecircus/android-emulator-runner` boots an API 34 `google_apis` x86_64 emulator
  (`pixel_6`, 4 GB) and runs the same one command as locally:
  `pnpm journeys --serial emulator-5554 --build --abi x86_64 --results artifacts/journeys`;
- **results by date:** the runner writes `artifacts/journeys/<UTC date>/<time>Z-<device>/`; the artifact is named
  `journeys-<UTC date>-run<run id>` and kept 90 days (the APK itself is left out); `ci/step-summary.mjs` writes the
  dated results table to the run page, so the run link shows them without a download.

## Why it is not in `.github/workflows/`

`scripts/ci/workflow-guard.mjs` (PL-1, lane S1) refuses any workflow file other than the three required ones, and
`.github/workflows/` is S1's folder (docs/23 §5). Dropping the file there would turn the required `backend` and
`ci-guard` checks red. Checked with the guard's own function on 12 Dec 2026:

```
$ node -e "import('./scripts/ci/workflow-guard.mjs').then(m => console.log(m.inventoryProblems([...m.listWorkflows(), { name: 'journeys.yml', type: 'file' }]).join('\n')))"
.github/workflows/journeys.yml is not one of the three reviewed workflows; another workflow could report a required check name, so a new one needs a reviewed change to this guard
```

The request to S1 is in the handoff: move the file to `.github/workflows/journeys.yml` and admit it in the guard as
a non-required workflow whose job id can never be `check`, `backend` or `ci-guard`, and which has no `pull_request`
or `push` trigger.

The branch leaves `.github/` untouched: `node scripts/ci/workflow-guard.mjs` prints "CI workflows as reviewed: …
no other workflow file", and `node --test scripts/ci/*.test.mjs` gives `# pass 60`, `# fail 0`.

## Local proof, as far as it goes

| Check | Command | Result (12 Dec 2026) |
|---|---|---|
| Workflow syntax, expressions, action inputs and the shell steps (shellcheck) | `docker run --rm -v "$PWD/scripts/journeys/ci:/w:ro" --workdir /w rhysd/actionlint:1.7.7 -color=false -verbose journeys.yml` | `Found total 0 errors`, exit 0 |
| The runner's unit tests (the workflow's first test step) | `pnpm journeys:test` | see the handoff's gates |
| The exact command the emulator step runs, on a local emulator | `pnpm journeys --serial <emulator> --build` (arm64-v8a locally; CI passes `--abi x86_64`) | see `runs.md` |
| The run-page summary | `node scripts/journeys/ci/step-summary.mjs artifacts/journeys` | see `runs.md` |

Not provable locally: the hosted runner itself, KVM on it, the x86_64 build, the emulator runner action, the Maestro
download and the artifact upload. `act` cannot boot a KVM Android emulator on a Mac, so a local `act` run would prove
nothing more than actionlint does; it was not used.
