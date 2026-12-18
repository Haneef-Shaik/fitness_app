# QA-11: journey runs on Android release builds

Every run below was started with one command, `pnpm journeys` (see `journeys/README.md`). Each run writes its
results to `artifacts/journeys/<UTC date>/<time>Z-<device>/` (gitignored).

The `summary.json` and `junit.xml` of each run named here are copied to `runs/2026-12-11/<time>Z-<label>/` next to
this file. Maestro output and the server rows stay local, because they hold test-account ids. Device serials are
never recorded: `<emulator>` and `<phone>` stand in for them.

All dates are UTC. 11 Dec 2026 evening UTC is the night of 12 Dec in India.

Common to every run:
- **Variant:** `release` (`gradlew assembleRelease`), applicationId `com.fitlog.app.journeys`, arm64-v8a. The local
  emulator and the phone are both arm64; CI builds x86_64.
- **Backend:** the disposable replay `fitlog_qa11_replay` (API 58621). The app reaches it only through the fault
  proxy on 58631.
- **Network:** the reference profile, 1024 kbit/s down, 256 kbit/s up, 300 ms RTT (`docs/evidence/devices.md`).
- **Emulator:** AVD `fitlog-qa11`, Android 14, API 34, google_apis arm64, 4 GB.

## Box 1: AC01 and AC14 on a release build, from one command

### The proof run: `--build`, 11 Dec 2026 20:13Z

- **Command:** `pnpm journeys --serial <emulator> --build`, run at commit `d02e4ffa`.
- **Build:** the build itself records commit `d02e4ffa5dff4cfec67944f7e0cbe6351a6ca69e`, with `dirty: false` for
  `apps/mobile` and `packages`. 53,019,541 bytes, sha256
  `ccbdd646f930a805e6aa0052d69d2694de97fd712d4ef724bb7e108012592619`.
- **Output:**

```
journeys AC01, AC14 on emulator-sdk_gphone64_arm64-android14; results in …/artifacts/journeys/2026-12-11/201311Z-emulator-sdk_gphone64_arm64-android14
BUILD SUCCESSFUL in 2m 14s
  AC01: AC01 Chest day planned, logged, finished and reloaded
    ac01-chest-day.yaml: passed
  AC14: AC14 Double tap, lost response and kill after feedback leave exactly one durable set
    ac14-1-lost-response.yaml: passed
    ac14-2-kill-after-feedback.yaml: passed
    ac14-3-relaunch-offline.yaml: passed
    ac14-4-replay.yaml: passed
PASS: 2 passed, 0 failed; …/2026-12-11/201311Z-emulator-sdk_gphone64_arm64-android14
exit 0
```

That one command did the whole run:
1. Built the APK.
2. Started the replay and seeded a fresh adult account per journey.
3. Reversed the proxy port and installed the APK.
4. Cleared the app before each journey and ran the flows through the proxy.
5. Read the server and checked it.
6. Removed the port reverse, closed the proxy and stopped the replay.

AC01 took 144 s and AC14 118 s. The copy is in `runs/2026-12-11/201311Z-emulator/`.

**AC14, from its proxy log and the server.** AC14's evidence is the server and the proxy log, not screenshots
alone (PRD §25).

| Log # | Time | Outcome | Operation | Status |
|---|---|---|---|---|
| 49–54 | 20:19:26–27 | **lost**: the server committed it, then the reply was dropped (the double tap and the app's retries) | `set.commit` 4fdffa0e | 200 ×6 |
| — | — | First set's chip shown. App force-stopped; proxy set to offline | | |
| 55–85 | 20:19:36–54 | refused, 31 requests while offline, including 3 retries of 4fdffa0e | | |
| — | — | Set 2 logged offline; "2 · 5 × 60 kg" shown; the app killed at once. On relaunch while offline: "Saved on this device · waiting to sync", chips 1 and 2, no chip 3 | | |
| 86 | 20:20:10 | passed, back online (replay) | `set.commit` 4fdffa0e | 200 |
| 87 | 20:20:10 | passed | `set.commit` a9d954b8 (the offline set) | 200 |

After the run the server held:
- one `in_progress` session, local date 2026-12-12;
- exactly two `performed_sets`, both 5 × 60 kg, with `mutation_id` 4fdffa0e… and a9d954b8….

That is one row per acknowledged operation. The double tap, six lost replies and the replay left no duplicate.
`checkAc14` reported no problems.

**AC01.** The server held one completed "Chest day" on its start-local date. Per exercise in `performed_sets`:
barbell bench press 8 × 60, 8 × 60, and dumbbell bench press 8 × 20. After a relaunch, History showed
"3 working sets" and "Up to date".

### Runs at later commits, same app

After `d02e4ffa` only the runner changed: the APK is checked again before every install, and a reinstall continues
when the app is missing. `git diff d02e4ffa..HEAD -- apps/mobile packages` is empty, so the APK above is still the
current app. At commit `7ba231ee`, the last code commit, `pnpm journeys --serial <emulator> --apk <the 201311Z APK>` ran at
11 Dec 2026 20:26Z. All five flows passed: `PASS: 2 passed, 0 failed`, exit 0. The copy is in
`runs/2026-12-11/202607Z-emulator/`.

### Earlier passing runs

- **`193846Z`** (`--build` at `de62fb1`, sha256 `4fb8ef90…`): PASS, 2 passed. Copy in `runs/2026-12-11/193846Z-emulator/`.
- **`200052Z`** (`--apk`, same build, after the sign-in flow dropped Maestro `clearState`): PASS, 2 passed. Copy in
  `runs/2026-12-11/200052Z-emulator/`.
- **Pre-review runs**, from 18:59Z with build `ca0d55a`:
  - `185904Z`: AC14 alone, FAIL, while the flows were being written.
  - `190051Z`: AC14 alone, PASS.
  - `190335Z`: the full `--build` command, PASS.

  These were not copied, because the review then tightened the server checks.

## Box 4: a deliberately broken journey fails the suite

Both runs used the `193846Z` APK through `--apk`. The runner checked that APK against its build record before
using it.

**`--break ui`**, 11 Dec 2026 19:46Z. The flow also asserts a third chip, which must not exist.

```
$ pnpm journeys --serial <emulator> --apk <the 193846Z APK> --only AC14 --break ui
    ac14-1-lost-response.yaml: passed
    ac14-2-kill-after-feedback.yaml: passed
    ac14-3-relaunch-offline.yaml: FAILED (exit 1)
FAIL: 0 passed, 1 failed (AC14); …/2026-12-11/194639Z-emulator-sdk_gphone64_arm64-android14
exit 1
```

Maestro: `[Failed] AC14 part 3, relaunch offline (28s) (Assertion is false: "3 · 5 × 60 kg" is visible)`.

**`--break server`**, 11 Dec 2026 19:49Z. The server check expects 3 sets where the app correctly keeps 2. Every
flow passes, so only the server check can fail this run.

```
$ pnpm journeys --serial <emulator> --apk <the 193846Z APK> --only AC14 --break server
    ac14-1-lost-response.yaml: passed
    ac14-2-kill-after-feedback.yaml: passed
    ac14-3-relaunch-offline.yaml: passed
    ac14-4-replay.yaml: passed
FAIL: 0 passed, 1 failed (AC14); …/2026-12-11/194917Z-emulator-sdk_gphone64_arm64-android14
exit 1
```

Problem written to its summary: `expected exactly 3 sets, found 2`.

Copies are in `runs/2026-12-11/194639Z-emulator-break-ui/` and `runs/2026-12-11/194917Z-emulator-break-server/`.

## The reference phone: three attempts, none completed

The phone is the OnePlus CPH2381 (Android 14, OxygenOS 14). All three attempts used the `193846Z` APK through
`--apk`. Before each one I checked that no other install was running and that no FitLog package was on the phone.

| Run | What happened | What was changed |
|---|---|---|
| `195200Z` | Both journeys failed before any flow ran: `adb shell pm clear failed (exit 255)`. OxygenOS refuses `pm clear` to adb with `java.lang.SecurityException: … does not have permission android.permission.CLEAR_APP_USER_DATA`. | The runner now reinstalls the app when `pm clear` is refused (`resetApp`). |
| `195400Z` | Both journeys failed in the sign-in flow. Maestro's `launchApp: clearState: true` is the same `pm clear`, and the same refusal came back. | `common/sign-in.yaml` no longer clears state, because the runner resets the app before each journey. The emulator still passed afterwards (`200052Z`). |
| `195723Z` | The first `adb install` timed out after 180 s, so the run stopped with exit 2 before any journey and wrote no summary. The phone showed Google Play Protect: "Send app for a security check?". | I chose **Don't send**, so the APK was not uploaded. The held install then finished, and I uninstalled `com.fitlog.app.journeys` by hand. The runner now marks the app installed before `adb install`, so cleanup removes an install that was held like this. |

After the last attempt the phone had no FitLog package and no port reverse.

**A phone run needs a person at the phone** while Play Protect prompts for installs, or an owner decision on the
phone's settings. On this phone a run installs the app once, plus once per journey. Until then, no journey result
on the reference phone exists, and none is claimed. Copies of the first two attempts are in
`runs/2026-12-11/195200Z-phone/` and `runs/2026-12-11/195400Z-phone/`.

## The run-page summary (the CI step, run locally)

`node scripts/journeys/ci/step-summary.mjs artifacts/journeys/2026-12-11/201311Z-emulator-sdk_gphone64_arm64-android14`
printed:

```
## Journeys

### 201311Z-emulator-sdk_gphone64_arm64-android14: PASS

emulator sdk_gphone64_arm64, Android 14; release build d02e4ff (com.fitlog.app.journeys); network reference (1024/256 kbps, 300 ms RTT)

| Journey | Result | Seconds | Title |
|---|---|---|---|
| AC01 | pass | 144 | AC01 Chest day planned, logged, finished and reloaded |
| AC14 | pass | 118 | AC14 Double tap, lost response and kill after feedback leave exactly one durable set |
```

## Attempt 2 (18 Dec 2026): the new logger, the low-end proxy and the break run

SC-1's logger replaced the screens the flows had been written against (set pad, rest panel, record screen, finish
screen, new chip labels), so every flow was updated (`journeys/README.md` §When a screen changes). The release APK
used below is the arm64 build recorded in each `summary.json` (`commit 8fe537ff`, `dirty: false`, package
`com.fitlog.app.journeys`); `git diff 8fe537ff..HEAD -- apps` is empty, so it is the app at HEAD. Copies are in
`runs/2026-12-18/`.

| Run (UTC) | Device | Command | Result |
|---|---|---|---|
| `143428Z-emulator-pass` | AVD `fitlog-qa11`, Android 14 (API 34), 4 GB | `node scripts/journeys/run.mjs --serial <emulator> --apk <the APK>` (the runner's own replay stack) | `PASS: 2 passed, 0 failed`: AC01 and AC14 (all four AC14 parts), server check clean |
| `144618Z-emulator-break-ui` | same | same, plus `--only AC14 --break ui` | `ac14-3-relaunch-offline.yaml: FAILED`, server `expected exactly 2 sets, found 1`; `FAIL: 0 passed, 1 failed (AC14)`, exit 1. A deliberately broken journey fails the suite. |
| `145319Z-lowend-api31` | AVD `fitlog-qa11-lowend`, Android 12 (API 31), 4 GB, 2 cores, 720x1600@280, launched with `-netspeed 256:1024 -netdelay 150:150` | same as the pass run | `PASS: 2 passed, 0 failed`. **An emulator proxy, not a physical low-end phone**; no timing is claimed. |

Earlier on the same day, before the flows were fixed, several runs failed on the flows (stale text, then a first
keystroke lost on the weight field, then the finish screen's new wording). They are not copied. The flows' check for
the figure on the pad is a retry for the lost keystroke; the logged figures are proved by the chip text
(`Set N, W kg × R. Edit`) and the server check, so a wrong weight cannot pass.

Hosted CI: green on 18 Dec 2026, run https://github.com/Haneef-Shaik/fitness_app/actions/runs/50341788053
(x86_64 emulator on `ubuntu-latest`, `PASS: 2 passed, 0 failed`), see `ci-workflow.md`; copy in
`runs/2026-12-18/164835Z-hosted-ci-x86_64/`.
