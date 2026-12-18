# Durable commit p95: how it is measured and how to run it on the reference device

The goal MB-3.perf (split out of MB-3 on 6 Dec 2026), whose one box is: *durable commit p95 is under 100 ms over at least 200 commits in 20 sessions, on a release build on
the reference Android device.* PRD 23.1 row "Set commit".

**Status (18 Dec 2026): met on the reference device.** The harness ran on the OnePlus CPH2381 three times on a release build:
worst p95 34.5 ms over 200 commits in 20 sessions (`commit-p95-reference-device.md`, `-run1.md`, `-run2.md`, `-run3.md`). The
steps below were run by an agent, not the owner. `docs/evidence/devices.md` names the reference device.

## What is measured

The time from calling `store.logSet(...)` to it resolving. The store resolves only after `cache.write` has finished, and
`cache.write` is one SQLCipher upsert on the keyed connection, so that is the time to the durable acknowledgement.

- It is the data layer: validation, the new session and the outbox record, the JSON serialisation of the member's data, and
  the encrypted write. It does not include the React tap handler or the render. **SC-1 measures tap to durable through the UI
  on the same device** (its own box), so the two numbers add up to the PRD budget.
- Real code: the production store and the production SQLCipher cache. Nothing is mocked.
- Offline, every commit stays in the outbox, as in a gym with no signal. That is the worst case for the data written per
  commit, because the outbox only grows.
- A heavy member: 238 exercises, 500 foods, 120 completed workouts of 18 sets, 600 meals, 90 body entries (about 2 MiB of data
  in the cache). `apps/mobile/src/data/commit-benchmark-seed.ts`.
- 20 workouts of 10 commits = 200 commits, 1100 ms between commits (a real rest is longer; 1.1 s keeps the run short and
  stays outside the 1 s double-tap window). Each commit is a different set, so the double-tap guard never drops one.
- Guards against a vacuous result: a commit that was not queued stops the run, and after the run the script checks that the
  number of set commits found in the durable outbox equals the number timed.
- Percentiles are nearest rank, recomputed by `scripts/perf/commit-p95.mjs` from the raw samples in the log.

## Files

| File | Role |
|---|---|
| `apps/mobile/src/data/commit-benchmark.ts` | the runner and the percentile function (unit tested) |
| `apps/mobile/src/data/commit-benchmark-seed.ts` | the deterministic heavy member |
| `apps/mobile/src/data/commit-benchmark-report.ts` | the log lines (`FITLOG_MB3_COMMIT_BENCHMARK meta / samples / done`) |
| `apps/mobile/src/data/CommitBenchmarkScreen.tsx` | the screen a benchmark build shows instead of the app |
| `scripts/perf/commit-p95.mjs`, `commit-p95-lib.mjs` | drives one device with `adb -s`, parses the log, writes the evidence file (unit tested) |

A normal build never runs the benchmark. `MemberProvider` shows the benchmark screen only when the app was built with
`EXPO_PUBLIC_COMMIT_BENCHMARK=1`; the value is fixed when the JavaScript is bundled. The benchmark uses a synthetic account
id (`00000000-0000-4000-8000-0000000000b3`), no sign-in and no network.

## Steps on the reference device (run by an agent)

Needs the Android SDK, JDK 17 and the phone with USB debugging on. Replace `<serial>` with the phone's id from `adb devices`
(run `adb devices` once to read it; every later command names it with `-s`).

1. Build the benchmark release APK (from the repository root):

   ```sh
   cd apps/mobile
   export JAVA_HOME=/opt/homebrew/opt/openjdk@17 ANDROID_HOME=$HOME/Library/Android/sdk
   pnpm exec expo prebuild --platform android --no-install --clean
   git checkout package.json            # prebuild rewrites two scripts there; revert it
   cd android
   # Own application id, so the benchmark build can never replace, or be uninstalled over, the real app and its unsynced work:
   sed -i '' "s/applicationId 'com.fitlog.app'/applicationId 'com.fitlog.app.bench'/" app/build.gradle
   grep applicationId app/build.gradle   # must show com.fitlog.app.bench
   EXPO_PUBLIC_COMMIT_BENCHMARK=1 NODE_ENV=production \
     ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
   ```

   The APK is `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`. It is the release variant (Hermes, minified
   JavaScript), signed with the generated debug keystore, which is fine for evidence and is not a store build. `android/` is
   gitignored; do not commit it.

2. Install it on a clean phone and keep the phone as it would be in use (battery saver off, screen on, plugged in or above
   50 percent charge, no other app running):

   ```sh
   adb -s <serial> uninstall com.fitlog.app.bench
   adb -s <serial> install apps/mobile/android/app/build/outputs/apk/release/app-release.apk
   adb -s <serial> shell input keyevent KEYCODE_WAKEUP
   ```

3. Run the measurement and write the evidence file (about 5 minutes):

   ```sh
   node scripts/perf/commit-p95.mjs \
     --serial <serial> \
     --package com.fitlog.app.bench \
     --apk apps/mobile/android/app/build/outputs/apk/release/app-release.apk \
     --reference-device "<make and model, for example Pixel 7a>" \
     --out docs/evidence/MB-3/commit-p95-reference-device.md
   ```

   The script refuses a debuggable build, refuses a log that is partial or inconsistent, and treats a serial that starts with
   `emulator-` or reports `qemu` as an emulator whatever `--reference-device` says.

4. Repeat steps 2 and 3 twice more and keep the worst of the three runs as the result (a cold phone and a warm phone differ).
   Name the files `...-run2.md` and `...-run3.md`.

5. Open the evidence file. The result file decides MB-3.perf: it is met only if the file says **Meets the bar on the reference device** (p95 under 100 ms,
   at least 200 commits, 20 sessions). Then the owner (or an agent session) records MB-3.perf Done through `scripts/plan/status.mjs`.

6. If p95 is 100 ms or more: do not change the bar or the sample. The cache already writes only the rows that changed, so the
   next step is to profile the SQLCipher transaction itself (journal and sync settings, WAL checkpoints). See
   `commit-p95-decision.md`.

7. Remove the benchmark data: `adb -s <serial> uninstall com.fitlog.app.bench`. Never uninstall `com.fitlog.app` on a phone that is in use: its unsynced offline work is only on the phone.

## What the emulator run means

`commit-p95-emulator.md` is labelled **Indicative, emulator, not the reference device**. An emulator is emulated hardware (the
host's storage and an emulated CPU), so its number is neither a pass nor a fail for the box. It shows that the harness works
end to end on a release build and gives a first order of magnitude.
