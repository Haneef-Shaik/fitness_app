# G13.test evidence: email and phone sign-in, by password or code, on fixed test codes

Environment: the disposable replay `fitlog_g13_replay` (ports 607xx, `scripts/backend/replay-g13.mjs`), never the shared stack at 55321.

| File                    | What it is                                                                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mutations.txt`         | Config mutations on the replay and the named sign-in checks that failed.                                                                                     |
| `replay-verify.txt`     | `pnpm backend:test:replay:g13` on a fresh replay: the sign-in suite and the identity suites.                                                                 |
| `journeys-run-1.txt`    | First run. Not valid evidence: it was run beside other copies of the same script (see below). Kept so the history is honest.                                 |
| `journeys-run-2.txt`    | J1 to J5 on the final release APK: 0 failures.                                                                                                               |
| `journeys-run-2-j6.txt` | J6, the app ends a code after five minutes, on the same APK.                                                                                                 |
| `bundle-scan.txt`       | The scan of the exported bundle and of the release APK, with a positive control.                                                                             |
| `captures/`             | Screens in dark and light. Taken only before a number or code is typed, or after the app masked or cleared it: no test number and no code is in any capture. |
| `tools/`                | `build-apk.sh` (release APK against the replay, URL `http://10.0.2.2:60721` baked), `journeys.sh`, `drive.mjs` (emulator-5690 only), `cap.sh`.               |

Method: Android 14 emulator (AVD `fitlog-ms2`, started with `-port 5690 -read-only`, headless), release APK built from the commit named in each run record,
backend = the replay. The driver types the test numbers and the fixed code from the replay's own `config.toml` and never prints them.

What went wrong before run 2, so it is not repeated (none of it was an app defect):

1. Three of my own wait loops each started `journeys.sh` against the one emulator once the host load fell, so three copies tapped the same
   screen at once. Run 1 and the first attempts at run 2 were hit by this. Only one copy may run, and it is started once.
2. A-12 re-labels its resend button every second for 60 s ("Resend in N s"). `uiautomator dump` cannot dump a window that never goes
   idle ("could not get idle state"), so a wait for A-12 text only succeeds after the countdown ends. Waits for A-12 are now 75 s plus
   25 s of slack, and the one step that must be inside the 60 s (the rate-limit check) presses Change number by coordinates.
3. `hidekeys` pressed BACK to close the keyboard; with no keyboard up, BACK leaves the app. It now presses BACK once, only while the keyboard
   is shown. Every FAIL line now also says whether the app was in the foreground.

Nothing in the app changed between the runs.
