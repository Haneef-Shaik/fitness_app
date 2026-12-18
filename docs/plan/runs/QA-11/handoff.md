# Handoff — QA-11 · Critical-journey and fault suite on release builds        attempt 1 · plan/qa-11-journey-suite

**Outcome claimed.** One command (`pnpm journeys`) builds an Android release APK, injects faults and runs AC01 and
AC14 on it, including a process kill after local feedback, and checks the server. A broken journey fails the suite.
The reference devices and the network profile are recorded. The CI workflow is written and checked locally, but
**it has no hosted run**, so box 2 is not met.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| The journey tool is chosen and recorded, and AC01 and AC14 (including a process kill after local feedback) run on an Android release build from one command | yes | **Tool:** Maestro 2.10.0, recorded in `docs/evidence/QA-11/tool-choice.md` (compared with Detox and Appium).<br>**Proof run:** `pnpm journeys --serial <emulator> --build` at d02e4ffa (build record: commit d02e4ffa, `dirty: false`, sha256 `ccbdd646…`). Output ended `PASS: 2 passed, 0 failed`, exit 0. Detail and copy in `docs/evidence/QA-11/runs.md` §Box 1 and `runs/2026-12-11/201311Z-emulator/summary.json`.<br>**Process kill:** AC14 force-stops the app after the first set's chip (proxy offline), logs set 2 offline and kills the app at once. On relaunch the flow sees "Saved on this device · waiting to sync" with chips 1 and 2 only. After reconnecting, the proxy log shows the replay and the server holds exactly 2 sets, one per acknowledged `mutation_id`, with 6 lost replies and no duplicate.<br>**At HEAD:** a run with the same APK passed (`pnpm journeys --serial <emulator> --apk <that APK>` at 7ba231ee, 20:26Z, `PASS: 2 passed, 0 failed`, exit 0; `runs/2026-12-11/202607Z-emulator/`). |
| CI runs the journeys on an emulator, nightly or on demand, and keeps the results by date (run linked) | **no** | **No hosted run exists to link.** The workflow `scripts/journeys/ci/journeys.yml` is written: schedule plus `workflow_dispatch`, API 34 emulator, dated artifact `journeys-<date>-run<id>` kept 90 days, and a step summary.<br>**Checked locally:** actionlint 1.7.7 found 0 errors; `step-summary.mjs` output is in runs.md.<br>**Blockers, outside this goal:** (1) hosted CI, PL-1, which waits on the owner; (2) an S1 change to `scripts/ci/workflow-guard.mjs`, which refuses any fourth workflow file in `.github/workflows/`. See `docs/evidence/QA-11/ci-workflow.md` and the requests below. |
| `docs/evidence/devices.md` names the reference Android device(s), their OS versions and the fixed network profile | yes | `docs/evidence/devices.md` names:<br>• current Android: OnePlus Nord CE 2 Lite 5G `CPH2381`, Android 14 (API 34), OxygenOS 14, SM6375, 6 GB;<br>• low-end Android and iPhone: recorded as open owner decisions, with no stand-in claimed;<br>• the CI and local emulators: not reference devices;<br>• the fixed profile: 1024/256 kbit/s, 300 ms RTT, and how the proxy applies it. No serial is recorded. |
| A deliberately broken journey fails the suite (seen once) | yes | Both runs are in `docs/evidence/QA-11/runs.md` §Box 4.<br>• `--break ui`: exit 1. `ac14-3-relaunch-offline.yaml: FAILED`, Maestro `Assertion is false: "3 · 5 × 60 kg" is visible`, then `FAIL: 0 passed, 1 failed (AC14)`.<br>• `--break server`: every flow passed and the server check failed with `expected exactly 3 sets, found 2`, then `FAIL: 0 passed, 1 failed (AC14)`, exit 1. |

## Acceptance evidence

QA-11 is not the last prover on any of its rows, so `docs/plan/ACCEPTANCE.md` is not edited.

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC14 | Release APK d02e4ffa on emulator API 34 (AVD `fitlog-qa11`), reference network, replay `fitlog_qa11_replay`, 11 Dec 2026 20:13Z | pass: 2 durable sets, no duplicate, after a double tap, lost replies, a kill after local feedback and an offline replay | `docs/evidence/QA-11/runs.md` §Box 1 | no (not last prover) |
| AC29 | none | not covered by this goal's journeys | — | no |
| NF-07 | Emulator only; no run on the reference phone completed (see Left undone) | — | `docs/evidence/QA-11/runs.md` §The reference phone | no |
| PD-04 | The suite exists, so a ledger result can now be reproduced on a release build | — | `journeys/README.md` | no |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Standard check | `pnpm check` (after the last code commit, 7ba231ee) | exit 0. `Formatting verified: the 24 touched JavaScript and TypeScript files match Prettier`; jest `Tests: 3356 passed, 3356 total`; `plan.json and board.html match GOALS.md` |
| Journey unit tests | `pnpm journeys:test` (`node --test scripts/journeys/*.test.mjs`) | `# pass 63`, `# fail 0` |
| CI guard unchanged | `node scripts/ci/workflow-guard.mjs`; `node --test scripts/ci/*.test.mjs` | OK; `# pass 60`, `# fail 0` |
| Workflow lint | `docker run --rm -v "$PWD/scripts/journeys/ci:/w:ro" --workdir /w rhysd/actionlint:1.7.7 -color=false -verbose journeys.yml` | `Found total 0 errors` |
| backend:test | not run | nothing under `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` changed |
| expo export | not run | nothing under `apps/mobile/` changed (`git diff --name-only main...HEAD -- apps/mobile` is empty) |

The first `pnpm check` attempt ran while a gradle build was going. One unrelated jest test,
`owner-screens.test.tsx` "O-03 register list", exceeded its 5 s timeout under that load. Re-run on an idle machine,
all 3356 passed.

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| MB-3 | The outbox keeps one durable row per operation id across retries, lost replies, kills and offline periods | Yes, on a release build. 6 lost replies of one `set.commit` plus 3 offline refusals and a replay left exactly one server row for it (`mutation_id` = operation id). |
| MB-3 | The app shows "Saved on this device · waiting to sync" offline, then "Up to date" after sync | Yes. AC14 parts 3 and 4, and AC01's History. |
| DS-5 | The finish and History screens show the summary ("Workout summary", "Work put in.", "3 working sets") | Yes. AC01's text selectors found them. |

## Mutation checks

`node scripts/journeys/mutate-guards.mjs` breaks each guard in the suite in turn and runs `pnpm journeys:test`, then
restores the sources. The result is `58 of 58 mutants killed; sources restored`. Each line of
`docs/evidence/QA-11/mutations.txt` gives the guard, how it was broken and the test(s) that failed. Examples:
- `stack.mjs: outside 586xx port guard` → `if (false)` → failed "a port the journey replay does not map … is refused";
- `fault-proxy.mjs: offline cuts open connections` → failed "setMode offline cuts an open keep-alive connection";
- `run.mjs: a reinstall refuses an APK changed since the check` → failed "every install checks the APK again";
- `verify-server.mjs` AC14 fault checks, each one, → the matching `checkAc14` tests.

## Review findings left open

Reviewers: code-reviewer, security-reviewer and tdd-guide on the whole branch, then code-reviewer and
security-reviewer on the follow-up diff. Every critical and high finding is fixed. The medium finding in the
follow-up (a reinstall stopped by a missing app) and the security low (an APK not checked again before a reinstall)
are fixed too. Left open:
- **Medium · `package.json`.** `pnpm journeys:test` is in no enabled gate. The root `test`/`check` scripts are pinned
  by `scripts/quality/gate-wiring.mjs` (S1), and the CI workflow is a draft. It runs as the first step of
  `journeys.yml` once that is admitted. A request to S1 is below.
- **Low · `build-apk.mjs`.** `apps/mobile/android/` (gitignored) stays patched as the journey build after a run.
  Documented in `journeys/README.md`; run `expo prebuild --clean` before another native build.
- **Low · `build-apk.mjs:49` (`patchManifest`).** The journey build keeps `android:allowBackup="true"`, so on the
  reinstall path a phone could in principle restore an Auto Backup. Not confirmed for `adb install`. At worst it
  causes a false failure, never a false pass. Left open because changing it changes the APK after the proof runs.
- **Low.** `build()`, `stack.start/stop` and `readDevice` shell out and are covered only by the device runs, not by
  unit tests.
- **Low · `scripts/journeys/ci/journeys.yml`.** The CI artifact includes the scrubbed Maestro folders. The setup-node
  pin's comment says `# v7`; it is v7.1.0, copied from `mobile-ci.yml`.
- **Low · `fault-proxy.mjs`.** The request body cap is 8 MB.
- **Low.** `main` in `run.mjs` and `createFaultProxy` are a little over 50 lines.
- **Low · `fault-proxy.test.mjs`, keep-alive test.** The socket-open assert runs inside `setImmediate`, so a failure
  shows up as an uncaught exception, although it still fails the test.
- **Coverage gap.** AC01's midnight case is not covered, and nor is AC29.

## Left undone, and why

- **Box 2: there is no hosted CI run.** It needs PL-1 (owner) and an S1 guard change.
- **No completed journey run on the reference phone.** The phone needs a person at it:
  - OxygenOS refuses `pm clear` to adb. Fixed: the runner reinstalls instead.
  - Maestro's `clearState` hit the same refusal. Fixed: it was removed from the sign-in flow.
  - Google Play Protect then held an install with "Send app for a security check?". I chose "Don't send" (nothing
    uploaded) and uninstalled the app by hand.

  A phone run needs either the owner present to answer the prompts, or the owner's choice on the phone's settings.
  None of the boxes requires a phone run.

## Found for other goals

- **SC-1 and SC-2 (S3).** The flows select by on-screen text ("Log set", "Weight (kg)", "Saved on this device ·
  waiting to sync", "Workout summary", "Work put in.", "3 working sets"). A screen change must update
  `journeys/flows/` in the same change (README §When a screen changes).
- **Owner decisions.** Choose the low-end Android and the older iPhone (PRD §23.1). Decide how phone runs get past
  Play Protect: a person at the phone, or a settings choice.
- **QA-2.** Its stale-path search pattern S5 now matches the new Maestro files under `journeys/flows/`. Check whether
  it needs an allowance.

## Requests for other lanes' files

- **S1 (`.github/workflows/`, `scripts/ci/workflow-guard.mjs`).**
  - Move `scripts/journeys/ci/journeys.yml` to `.github/workflows/journeys.yml`.
  - Admit it in `workflow-guard.mjs` as a non-required workflow. Its job id must never be `check`, `backend` or
    `ci-guard`, and it must have no `pull_request` or `push` trigger.
  - Once hosted CI runs, trigger it once with `workflow_dispatch` and link the run in the ledger evidence.
- **S1 (`scripts/quality/gate-wiring.mjs`, root `check`).** Decide whether `pnpm journeys:test` joins `pnpm check`.
  It takes about 5 s and needs no device.
- **Shared files I changed (minimal).**
  - Root `package.json`: two scripts, `journeys` and `journeys:test`.
  - `.gitignore`: `artifacts/journeys/`.
  - `docs/evidence/devices.md`: new, named by the card.

## Decisions forced (for the tracker decision log)

- **The journey tool is Maestro** (CLI 2.10.0, YAML flows, text selectors), not Detox or Appium.
  - Why: it runs on a release build without test hooks in the app, it works on both an emulator and a USB phone,
    and the flows are short.
  - Record: `docs/evidence/QA-11/tool-choice.md`.
- **Faults are injected by a host-side proxy**, not by a radio shaper or app flags. The app talks only to
  `127.0.0.1:58631` through `adb reverse`. The proxy has three modes (pass, offline, lose-response) and applies the
  reference network profile per request.
- **The journey build has its own application id** (`com.fitlog.app.journeys`) and an exact adb allowlist, so the
  real app on a shared phone is never touched.
- **The journey workflow is a draft outside `.github/workflows/`** until S1 admits it.

## Traps hit

- `spawnSync` for Maestro froze the in-process proxy. The result was "No connection" and an empty proxy log. Maestro
  now runs asynchronously.
- The build recorded the commit at the end of the build, after other commits had landed. It now records the commit
  before the build starts.
- OxygenOS refuses `pm clear` to adb (`SecurityException`, `CLEAR_APP_USER_DATA`), and Maestro's `clearState` uses
  the same call.
- Google Play Protect's "Send app for a security check?" holds `adb install` until a person answers. An install held
  like that can finish after adb has timed out, so the runner now marks the app installed before the install.
- `scripts/ci/workflow-guard.mjs` refuses any extra workflow file, and the root scripts are pinned by `gate-wiring`.
- The `sb_secret__internal__` string inside the APK bundle is a supabase-js literal, not a key. The service key is
  never in the build.
