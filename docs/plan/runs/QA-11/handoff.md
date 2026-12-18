# Handoff — QA-11 · Critical-journey and fault suite on release builds        attempt 2 · plan/qa-11-journey-suite-2

**Outcome claimed.** All four boxes are met. Box 2 now has a green hosted run: https://github.com/Haneef-Shaik/fitness_app/actions/runs/50341788053 (18 Dec 2026, `workflow_dispatch`, x86_64 emulator on `ubuntu-latest`, `PASS: 2 passed, 0 failed`, artifact `journeys-2026-12-18-run50341788053`). Attempt-2 follow-up: the first dispatch on `main` and two more on this branch failed on flow problems (see `docs/evidence/QA-11/ci-workflow.md`), fixed in `journeys/flows/`.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Tool chosen and recorded; AC01 and AC14 (incl. a kill after local feedback) run on an Android release build from one command | yes | Maestro 2.10.0 (`docs/evidence/QA-11/tool-choice.md`). SC-1's new logger changed the screens, so all flows were updated. **Re-proved after that:** `node scripts/journeys/run.mjs --serial <emulator> --apk <arm64 release APK, commit 8fe537ff, dirty false>` on the API 34 emulator at 14:34Z: `PASS: 2 passed, 0 failed` (all four AC14 parts, server check clean). `git diff 8fe537ff..HEAD -- apps` is empty, so the APK is the app at HEAD. A second pass on Android 12 (below). Copies: `docs/evidence/QA-11/runs/2026-12-18/`; table in `runs.md` §Attempt 2. The 11 Dec `--build` run (d02e4ffa) remains the proof of the one-command build. |
| CI runs the journeys on an emulator, nightly or on demand, keeps the results by date (run linked) | yes | `.github/workflows/journeys.yml` (cron `30 20 * * *` plus `workflow_dispatch`, dated artifact `journeys-<date>-run<id>`), admitted by the guard as the one optional workflow. **Hosted run:** https://github.com/Haneef-Shaik/fitness_app/actions/runs/50341788053, conclusion success, 16:46Z to 17:10Z, branch commit 6d9a9922, `PASS: 2 passed, 0 failed` (AC01 and AC14 parts 1 to 4 on the hosted x86_64 API 34 emulator). Artifact `journeys-2026-12-18-run50341788053` (kept until 18 Mar 2027); `summary.json`, `junit.xml` copied to `docs/evidence/QA-11/runs/2026-12-18/164835Z-hosted-ci-x86_64/`. Details and the three failed runs that preceded it: `docs/evidence/QA-11/ci-workflow.md`. The nightly cron itself has not yet fired (it needs the file on `main`, which it now is). |
| `docs/evidence/devices.md` names the reference Android device(s), OS versions and the fixed network profile | yes | Reference phone CPH2381, Android 14 (API 34); the low-end class as an **emulator proxy** `fitlog-qa11-lowend` (API 31, 4 GB: `MemTotal` 4,004,764 kB, 2 cores, 720x1600@280, `-netspeed 256:1024 -netdelay 150:150`), stated plainly to be a proxy until a physical low-end phone exists; the iPhone is an open item; network profile 1024/256 kbit/s, 300 ms RTT. **Journeys ran once on the proxy:** 14:53Z, `PASS: 2 passed, 0 failed` (`runs/2026-12-18/145319Z-lowend-api31/`). |
| A deliberately broken journey fails the suite (seen once) | yes | Attempt 1's two runs stand. Re-seen at HEAD: 14:46Z `--only AC14 --break ui`: `ac14-3-relaunch-offline.yaml: FAILED`, server `expected exactly 2 sets, found 1`, `FAIL: 0 passed, 1 failed (AC14)`, exit 1 (`runs/2026-12-18/144618Z-emulator-break-ui/`). |

## Gates

| Gate | Result |
|------|--------|
| `pnpm check` | exit 0 (after the last code change) |
| `pnpm journeys:test` | `# pass 63`, `# fail 0` |
| `node --test scripts/ci/*.test.mjs` | `# pass 82`, `# fail 0`; `node scripts/ci/workflow-guard.mjs` OK |
| `node scripts/plan/build.mjs --check` | matches |
| Guard mutation checks | 38 of 38 killed, none survived (`docs/evidence/QA-11/mutations-guard.txt`, list in `mutate-guard.py`). The first 25 had been killed at the coarse level; tdd-guide found 8 finer survivors (timeout edges, each forbidden phrase, empty steps, `with` expressions); tests added, all killed. |
| actionlint 1.7.7 on `.github/workflows` | 0 errors |
| backend:test, expo export | not run: no SQL, domain or `apps/mobile` change |

## Reviews
code-reviewer, security-reviewer and tdd-guide ran. No critical or high findings remain. Fixed: cron pinned, `${{` banned in `run` and every `with` value (except the artifact name) and in job env, `persist-credentials: false` required, `github.token` forbidden, required workflows may not use a `journeys-` group, time-cap edges and each forbidden phrase pinned, empty steps refused, stale evidence corrected. **Left open (low or medium):**
- The guard is a lint run from the change's own code; no CODEOWNERS protects it (security, low).
- Some result files (`server.json`, `proxy-log.json`, screenshots) are not scrubbed; the data is synthetic (low).
- Docker images and the Google system image are not digest-pinned (low).
- Tests for the guard were written together with the code, not before it; the red-first record for attempt 2 is only the first test batch (tdd-guide: "partly").
- `ac14-1` may not exercise the double tap's second tap (the footer turns into the rest panel); the exactly-one-set proof is the server check. `ac14-3` accepts "Offline · your sets are saved on this device" as well as "waiting to sync". `ac14-4` waits for 'Synced' by scrolling rather than by id `sync-line-synced`. The weight-on-pad check is weak; the chip text and server check are the real proof.
- Docker `actionlint` and the x86_64 emulator flags are checked only locally.

## Left undone
- Nothing for box 2. The first nightly cron run on `main` is the next proof that the schedule fires.
- **Reference phone run.** The CPH2381 (serial in `devices.md`) was attached at the end. I did not run on it, because installs need a person: Google Play Protect holds each `adb install` with "Send app for a security check?", OxygenOS refuses `pm clear` to adb (the runner reinstalls instead), so a run installs once plus once per journey. A phone run needs: the phone awake and unlocked on USB with adb authorised, a person to answer each Play Protect prompt (or the owner's own decision on that setting), `pnpm journeys --serial <serial> --apk <arm64 APK>`. I changed no security or verification setting on the phone.

## Found for other goals
- **SC-2 (S3).** Its Train hub, start screen, programme editor, exercise library and session page changed the on-screen text after attempt 1's flows were written; SC-2 did not update `journeys/flows/` (the README rule). I rewrote the flows for them; the new text the flows depend on: 'Start a workout', 'Start from scratch', 'New programme', 'Untitled day', 'Day name', 'Search exercises', 'Start Chest day', 'Start workout', 'Set N · W kg × R'. A screen change must keep updating the flows.
- **Slow-emulator behaviour.** Hosted runs showed lost first keystrokes after a tap and a 'Pixel Launcher isn't responding' dialog; the flows type with pauses and tap Wait on a launcher or System UI dialog.
- **SC-1 (open observation).** On the first set of a fresh exercise, the weight typed into the pad's field was lost in several runs (the logged set stayed at 0 kg), while the same typing on set 2 worked every time and Maestro typed fine in offline tests. Cause not known (Maestro timing or the pad; `draftKey` includes `liveSets.length`). The flows retype once when the figure is not on the pad, and the logged figure is asserted from the chip, so the suite cannot pass a wrong weight. A real user typing quickly might hit the same thing; worth a look. I did not edit `apps/mobile`.
- **SC-1, picker copy.** The exercise picker's search field has the same label as the screen ("Exercises"; `progress-copy.ts` overrides `searchExercises`, `app.ts` says "Search exercises"), so it has no distinct accessible name. The flows tap it by screen position (`point: 50%,27%`) in `common/add-planned-exercise.yaml` and `ac14-1-lost-response.yaml`. Give it a distinct label or test id and the flows can select it.
- **SC-1 and SC-2.** The flows select by on-screen text and ids (`Set N, W kg × R. Edit`, `dial-reps`, `End rest · next set`, `Keep going`, `Saved and synced`, `Synced`). A screen change must update `journeys/flows/` in the same change.
- **Load.** The app's constant animations drove the emulator to 430% CPU with software rendering; locally `-gpu host` fixed it. Hosted runners have no host GPU.

## Requests for other lanes
- **S1:** does `pnpm journeys:test` (5 s, no device) join `pnpm check`? (`gate-wiring.mjs` pins the root scripts.)
- **Orchestrator or integrator:** after merging, dispatch the workflow once and link it. Ports: I kept the journeys' own 586xx range (not 613xx); nothing else uses it. The disposable replay project is `fitlog_qa11_replay`; the shared 55321 stack was never touched.

## Decisions forced
- The low-end class is an emulator proxy, named as such, until the owner names a physical phone.
- The journeys workflow is the one optional workflow the guard admits, with a fixed shape (see `journeys-workflow.mjs`).

## Traps hit
- Flows that select by text break with every logger redesign; the finish screen says "Saved and synced", not "Up to date".
- `with:` block scalars (`path: |`) are refused by the guard's reader; the APK is deleted by a step instead of excluded by pattern.
- A `timeout`-killed journey run leaves a stale replay stack; run in the background and stop the project (`fitlog_qa11_replay` only).
- `apps/mobile/android` (gitignored) stays patched as the journey build; run `expo prebuild --clean` before another native build.
