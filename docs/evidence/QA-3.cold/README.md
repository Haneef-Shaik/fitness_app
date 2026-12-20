# QA-3.cold evidence: cold start to Today (attempt 1, 20 Dec 2026)

**Result: the 3.5 s p95 budget is NOT met on the harness figure.** On the final build the reference profile reads p50 4.19 s, p95 4.41 s, and direct reads p50 3.75 s, p95 4.01 s (n=30 each, 0 failures, 0 lost first taps). The start-up work cut the reference figure by about 0.4 to 0.5 s and the direct figure by about 0.1 s. The remaining cause is below. Nothing here is owner acceptance: that is for the coordinator to record against box 3.

Phone: OnePlus CPH2381 (adb `f24d6dbc`, Android 14), own app id `com.fitlog.app.journeys`, own disposable replay `fitlog_qa3cold_replay` (ports 640xx, API 64021, proxy 64031; the shared 55321 stack was never used). Reference profile: the fault proxy shapes the traffic to 1024/256 kbps, 300 ms RTT. Direct: no proxy shaping.

## Builds

| Build                                        | Commit                                            | Clean         | Used for                                 |
| -------------------------------------------- | ------------------------------------------------- | ------------- | ---------------------------------------- |
| `apk-base` (no trace)                        | `3397d646` (probe and harness on main's app code) | `dirty:false` | baseline, n=30 each                      |
| `apk-trace` / `t1` / `t2` / `t3` (trace on)  | `caa0edcd`, `8ebc318c`, `0b6893a9`, `4b7ceb85`    | `dirty:false` | per-stage profile only, never the budget |
| `apk-final` (no trace), sha256 `5c46df06...` | `cc72dfaf` (final app code)                       | `dirty:false` | final n=30 each                          |
| `apk-final-fs2` (200% text)                  | `cc72dfaf`                                        | `dirty:false` | LT, RC, KB (see Journeys)                |

Commits after `cc72dfaf` change only evidence and the handoff.

## Method

- The harness (`scripts/journeys/run.mjs`, journey `CS`, `cold-start-run.mjs`, `cold-start.mjs`) signs in once, then 30 times: waits 3 s, `force-stop` (set-up, outside the clock), starts the app with `am start -W`, and takes a screenshot about every 0.4 s until it matches Today.
- **The probe is visual** (`screen-probe.mjs`): the header band and the tab bar band of the screenshot are compared with a steady reference screenshot of Today taken in the same run. It cannot fire on the DS-6 splash (the old probe was a screenshot-size test, and the splash is 105 KB: `probe-mutations.txt`, test "the splash, which is as large as Today, is not Today", real PNG fixtures).
- The time is the host clock when the probe first says yes, measured from the start command. It is a **conservative upper bound**: it includes about 0.4 s from the command to the app launch (adb plus the `am` process) and about 0.4 s of screenshot latency, so the figure is roughly 0.8 s above the moment Today was on the screen.
- The first tab tap: when Today is drawn the harness taps the Train tab (position read from the view tree, the lowest node of that name) and polls until the Train tab bar is drawn (limit 5 s). The reported tap time includes the `input tap` command and a screenshot, so about 1.0 s of it is tooling. `tapFailures` is the count of runs where it did not register.
- "Checking your account" (10 s bound, `features/auth/deadline.ts`, unchanged): Today is only drawn after the gate admits the account. Every measured start reached Today by 4.46 s at the latest (reference) and 4.19 s (direct), so the panel showed for under 4.5 s in every measured start; none came near 10 s. The bound is also tested in `offline-cold-start.test.tsx`: "never shows 'Checking your account' for longer than ten seconds from the moment the gate mounts, whatever the early read does" (an early read that never answers, begun 4 s before the gate mounts).
- Trace profile: builds with `EXPO_PUBLIC_STARTUP_TRACE=1` log `FLTRACE <stage> <ms> <phone clock>`; `scripts/journeys/trace-summary.mjs` reads `adb logcat -v epoch` and takes each stage from the phone's own `START` line of the launch, so the trace has no tooling overhead in it. The trace figures are in `trace/*.json`. The runs include one non-cold launch (the sign-in) that is an outlier in every file; medians and nearest-rank p95 ignore it, but `t1` and `t2` have too few runs (9 to 11) for a p95, so only medians are quoted for them.

## Results (n=30, 0 failures, 0 lost taps in each)

| Profile   | Build                | Drawn p50  | Drawn p95  | Max    | First tab tap p50 / p95 (incl. about 1.0 s tooling) | Evidence              |
| --------- | -------------------- | ---------- | ---------- | ------ | --------------------------------------------------- | --------------------- |
| Reference | baseline `3397d646`  | 4.57 s     | 4.77 s     | 4.80 s | 1.01 / 1.06 s                                       | `baseline/reference/` |
| Direct    | baseline `3397d646`  | 3.88 s     | 4.02 s     | 4.09 s | not recorded                                        | `baseline/direct/`    |
| Reference | **final `cc72dfaf`** | **4.19 s** | **4.41 s** | 4.46 s | 1.04 / 1.08 s                                       | `final/reference/`    |
| Direct    | **final `cc72dfaf`** | **3.75 s** | **4.01 s** | 4.19 s | 1.03 / 1.08 s                                       | `final/direct/`       |

Run-to-run variation is about 0.1 s: an earlier run on `c9a2d75b` (before the last fix, which does not touch the normal path) read reference p50 4.21 / p95 4.29 s and direct p50 3.81 / p95 3.89 s. The trace build `4b7ceb85` read p50 4.17 / p95 4.28 s on the reference profile. `am start -W` TotalTime p50 is 0.85 to 0.96 s throughout.

**App-side figure on the phone's own clock** (trace build `4b7ceb85`, reference profile, n=31 launches, `trace/t3.json`): Today committed (first render of the Today screen in React) at median 2.99 s and p95 3.07 s from the launch, against 3.24 s median at baseline. This is what the app itself spends; it is below 3.5 s, but it is not a screenshot and does not include the frame reaching the screen, so it is a supporting figure and **not** claimed as the box's figure.

## Where the time goes (reference profile, median from launch, `trace/`)

| Stage                                 | Baseline (`trace0`) | Final-code trace (`t3`) |
| ------------------------------------- | ------------------- | ----------------------- |
| JS bundle running (`layout-module`)   | 0.81 s              | 0.79 s                  |
| Splash hidden (fonts and theme ready) | 0.94 s              | 1.11 s                  |
| Signed-in start known                 | 1.55 s              | 1.29 s                  |
| Account check answered (`gate-ready`) | 2.24 s              | 2.42 s                  |
| Workspace store open                  | 3.01 s              | 2.74 s                  |
| Today committed                       | 3.24 s              | 2.99 s                  |

## What was changed in the shell (test first, mutation checked, see `*-mutations.txt`)

1. The cold start (stored session, `getSession`) begins when the app's code loads, not when the first screen mounts (`beginColdStart`). Its verdict has no age limit, because a refused start must still reach the hook after a slow mount (D17); the reads it warms keep the 15 s limit.
2. On a signed-in start, the account check, the profile read and the gym roles are asked at once (`warmOnline`), keyed per account, once only, dropped on sign-out and refusal (in the hook, and in the gate when it refuses or finds the account taken back). A failed early read is looked at again once afresh unless it is the server's refusal (`freshAfterFailure`). The 10 s gate bound, `COLD_START_WAIT_MS`, `WORKSPACE_WAIT_MS`, the profile timeout and the offline path are unchanged.
3. The consent read is no longer started early (it is off the way to Today and each extra request costs the 256 kbps uplink).
4. The root navigator opens Today without the slide (`animation: 'none'` for `index` and `(member)`): the first frame used to be mid-slide.
5. A member still in notices or setup drops the early profile (a read before activation must not be what the workspace opens on): found by the full jest run, caught by two tests.

## Remaining cause

- The device-side floor: the bundle is running at 0.8 s and fonts and splash at 1.1 s before the shell can start; Today is committed about 3.0 s after launch on the phone's own clock. The direct figure barely moved (3.88 to 3.75 s p50) because without the shaped network the time is the device's JavaScript start-up, not requests.
- On the reference profile the account check still takes about 1.2 s after the sign-in is known, because it is bandwidth and request-count bound on the 256 kbps uplink (the account status, the profile row, the profile read and the gym roles are about six requests). Asking them earlier overlaps them with mounting; it cannot shorten the chain. A single backend call that returns the whole cold-start read (account status, profile, roles) would remove about one round trip and several requests: that is a migration in the backend lane and is out of this goal's scope (see the handoff).
- About 0.8 s of every figure above is the harness (command to launch, screenshot latency). The budget as written ("Today drawn") is measured here with that included, so the miss on the harness figure is smaller on the phone's own clock (about 3.0 s committed), but it is still a miss on the method that was run.
- Headroom: the restated drawn limit of 4.5 s leaves only 0.09 s of headroom on the reference profile (p95 4.41 s), and run-to-run variation is about 0.1 s, so a later run can land on either side of the limit.

## Journeys on the phone (final build `cc72dfaf`, all pass)

| Run                                               | Mode                                | Journeys                                                                       | Result              | Evidence                  |
| ------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------ | ------------------- | ------------------------- |
| Normal build                                      | none                                | AC01, AC14, AC38, D17, SW, WK, SN, CK, CC, RL, CL, PERM, CT, MST, MSG, MSF, KB | 17 passed, 0 failed | `journeys/main/`          |
| Normal build                                      | Remove animations (`reduce-motion`) | RM, AC01                                                                       | 2 passed, 0 failed  | `journeys/reduce-motion/` |
| Normal build                                      | phone zone Pacific/Kiritimati       | MST, MSG, MSF                                                                  | 3 passed, 0 failed  | `journeys/timezone/`      |
| 200% text build (`apk-final-fs2`, `fontScale: 2`) | none                                | LT, RC, KB                                                                     | 3 passed, 0 failed  | `journeys/text200/`       |

Each ran under `tools/phone-run.sh` (the phone lock, own app id, the replay `fitlog_qa3cold_replay`), with the settings read back as before (`restored ... (saved ...)` lines in each `run.log`), the app uninstalled and the lock released. TalkBack was not touched (owner decision 20 Dec 2026). An earlier suite run on `c9a2d75b` was stopped when a late fix changed the app and is not evidence. The folders keep each journey's `actions.json`, `server.json`, proxy log and junit, not the screenshots.

## Files

- `baseline/{reference,direct}/`, `final/{reference,direct}/`: `summary.json`, `junit.xml`, `run.log`, `CS/actions.json` (every sample), the first-run, Today and Train reference screenshots, `server.json`, `proxy-log.json`.
- `trace/`: per-stage summaries of the trace builds.
- `probe-mutations.txt`, `cold-start-mutations.txt`, `app-mutations.txt`: mutation checks, every mutant caught.
- `tools/`: `phone-run.sh` (lock, settings, logcat filtered to the trace and launch lines), `device-settings.sh`, `replay.mjs` (port block 640).
