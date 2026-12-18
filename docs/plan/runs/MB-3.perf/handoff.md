# Handoff — MB-3.perf · Durable commit p95 on the reference Android device        attempt 1 · plan/mb-3-perf · see HEAD in the result block

**Outcome claimed.** On the reference phone (OnePlus CPH2381, Android 14, release benchmark build, the unchanged harness, heavy member, 200 commits in 20 sessions) the durable commit p95 is 32.8, 34.5 and 33.1 ms over three runs with a reinstall before each; the worst, 34.5 ms, is the result and is under the 100 ms bar.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Durable commit p95 is under 100 ms over at least 200 commits in 20 sessions, on a release build on the reference Android device (the OnePlus CPH2381 named in `docs/evidence/devices.md`), recorded in `docs/evidence/MB-3/commit-p95-reference-device.md`, which must say "Meets the bar on the reference device" (an emulator figure never counts) | yes | `docs/evidence/MB-3/commit-p95-reference-device.md` (worst of three, run 2: p95 34.5 ms, p50 29.1, p99 48.6, max 77.8, 200 commits, 20 sessions, 200 set commits found in the durable outbox; the file says "Meets the bar on the reference device"). Runs: `-run1.md` p95 32.8 ms, `-run2.md` 34.5 ms, `-run3.md` 33.1 ms. The harness generated each file and checked the sample, the release (not debuggable) build and that the serial is not an emulator. |

## Acceptance evidence

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| NF-01 (set commit p95 <100 ms tap to durable, 200 commits in 20 sessions) | CPH2381, release benchmark APK sha `78d6ab72...181787c4` built from `90696847`, 18 Dec 2026 | store share p95 34.5 ms (worst of three) | `docs/evidence/MB-3/commit-p95-reference-device.md` | no: not the last prover (SC-1.perf, QA-3 and QA-4 follow) |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Benchmark release build | `expo prebuild --platform android --no-install --clean`, `git checkout package.json`, `sed` of the application id to `com.fitlog.app.bench`, `EXPO_PUBLIC_COMMIT_BENCHMARK=1 NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` | `BUILD SUCCESSFUL in 1m 48s`; `android/` is gitignored and not committed; `package.json` reverted |
| Device run x3 | `node scripts/perf/commit-p95.mjs --serial f24d6dbc --package com.fitlog.app.bench --apk <apk> --reference-device "OnePlus CPH2381" --out ...` | exit 0 each; "Sample size bar met", "p95 under 100 ms yes (Reference device run)" |
| `pnpm check` | not run | the diff is evidence markdown only (no source, test, config or board file changed) |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| MB-3.fast handoff | store durable commit p95 about 32-35 ms on the CPH2381 | Held, independently re-measured from a fresh build: 32.8 / 34.5 / 33.1 ms. |
| MB-3 procedure | the harness refuses a debuggable build, a partial log and an emulator serial | Used as is; the script ran unchanged and exited 0 each time. |
| devices.md | CPH2381, serial `f24d6dbc`, Android 14 | Held (`getprop` read by the script: Android 14, API 34, arm64-v8a, emulator no). |

## Method and conditions (also in the result file)

- Build: commit `90696847` (the MB-3.perf claim commit, branched from main, which carries the MB-3.fast store: `row-writer.ts`, `row-index.ts`, `session-parse.ts`), one APK for all three runs, SHA-256 `78d6ab7247512c13e08b1673d4e0a71d14e004af1f8e6d28dfc9fb74181787c4`.
- Phone: OnePlus CPH2381, Android 14 (API 34), battery 100 percent on USB, screen awake and unlocked (`svc power stayon usb`, then `svc power stayon false`; the value was 0 before and reads 0 now), battery saver off, nothing else in the foreground, Google Play Protect gave no prompt, no security or verification setting touched. `com.fitlog.app` untouched; the phone also carries the SC-5 build `com.fitlog.app.sc5s`, untouched.
- Phone lock `/private/tmp/fitlog-phone.lock` taken (waited for MB-1.offline and SC-5.staff to finish), released after the third run. Bench app uninstalled afterwards (`Success`; `pm list packages | grep fitlog` shows only `com.fitlog.app.sc5s`).
- Host load (1 min average before / after each run): 2.61/2.81, 2.72/5.37, 5.00/3.14; all under the limit of 8.
- Run starts (UTC): 17:38:35, 17:44:19, 17:48:25 on 18 Dec 2026.

## Mutation checks
None: no code changed (the card is a measurement; the harness is unit tested under MB-3).

## Review findings left open
Diff is evidence markdown and one doc status paragraph only. code-reviewer and security-reviewer: no material findings (numbers recomputed from the raw samples match; no secrets or personal data; the serial is already public in devices.md). Fixed their low findings (commit wording, dangling pointer, generated-line label). Left open:
- low · `scripts/perf/commit-p95.mjs` `describeBuild`: the DEBUGGABLE-build refusal is private, calls adb and has no unit test; `renderEvidence` ignores the release flag. Candidate for a small harness-hardening item (tdd-guide gaps 1 and 2).
- low · `scripts/backend/commit-p95.test.mjs`: no boundary tests for p95 exactly 100 ms, 199 commits, 19 sessions (tdd-guide gap 3). The harness was not touched here, on purpose.
- low · host load, battery, Play Protect and build-log lines are recorded by me in the handoff, not by a committed artifact; the SHA-256 ties the three runs to one APK, and the build ran from a clean tree at `90696847` (`git status` clean, `package.json` reverted, `android/` ignored).

## Left undone, and why
- Tap-to-durable through the UI is not measured here by design (SC-1.perf, same phone). The earlier estimates (about 94-96 ms; the 170.6 ms SC-1 figure minus the 73 ms MB-3.fast saved gives about 98 ms) are close to the bar and are only estimates; the real figure is SC-1.perf's to record, and nothing here claims it.
- Cold-phone repeat: each run followed a reinstall but the phone was not rebooted between runs.

## Found for other goals
- SC-1.perf: the store share is 34.5 ms worst case on the CPH2381, so the UI share has about 65 ms of the 100 ms budget, and the estimates say that may be tight.

## Requests for other lanes' files
- `docs/evidence/devices.md` (QA lane), "Measurements on it so far" row: add "MB-3.perf, 18 Dec 2026, store durable commit p95 34.5 ms worst of three (`docs/evidence/MB-3/commit-p95-reference-device.md`)". Not edited here.
- `docs/plan/status.json`: the orchestrator records MB-3.perf; the NF-01 ledger row stays open until its last prover.

## Decisions forced (for the tracker decision log)
None.

## Traps hit
- The harness writes one generated file per run, but the card keeps the worst of three in the first file. Run 1 was not the worst (run 2 was), so the first file is run 2's record with a summary of the three on top, and run 1 is kept as `-run1.md`.
- `adb shell settings put global stay_on_while_plugged_in` needs WRITE_SECURE_SETTINGS and is refused; `adb shell svc power stayon usb|false` is the permitted way and was used.
- The first call to take the phone lock waited about 10 minutes behind MB-1.offline and SC-5.staff runs.
