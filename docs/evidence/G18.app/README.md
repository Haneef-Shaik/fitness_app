# G18.app evidence

| What                                                   | Where                                                                               |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Failing runs captured before each implementation (RED) | `red-01-*.txt` to `red-20-*.txt`                                                    |
| Mutation checks (what was broken, which test failed)   | `mutation-checks.txt`                                                               |
| AC07 on the phone, Android release build, gym pilot on | `phone/run-1/` (English, Hindi, decline, wrong phone), `phone/run-2-minor/` (minor) |
| Replay and phone wrapper used                          | `tools/replay.mjs`, `tools/phone-run.sh`                                            |

## The phone runs

- Device: OnePlus CPH2381, Android 14, adb `f24d6dbc`; build `com.fitlog.app.journeys`, release, arm64-v8a, built with `--gym-pilot` from commit
  `3850a81e` (sha256 in each `summary.json`). Backend: disposable replay `fitlog_g18app_replay` on 646xx (never the shared 55321 stack), removed afterwards.
- `run-1`: G18E (English), G18H (Hindi), G18D (decline), G18W (wrong phone) passed. G18M failed there for a harness reason ("the replay has no
  test number left"): the replay's phone block had 12 numbers and earlier trial runs had used them. It was run again alone against the same build in
  `run-2-minor` and passed. `tools/replay.mjs` now adds 40 numbers. Both folders together are the record.
- Each folder holds `summary.json`, `junit.xml`, per-journey `server.json` (the end-state read), the proxy log, the Maestro logs and the
  captures taken by the flows (`g18-*.png`). Secrets are scrubbed: the invite code, the one-time code and the phone numbers are Maestro
  variables, never in a flow file; no file here contains them.
- The phone was in its light appearance. The dark appearance of N-05 is covered by the screen test (`gym-permissions.test.tsx`, both schemes), not by a phone capture.
- The Hindi run chooses Hindi with the language chip on the welcome screen, as a member would, and the whole run (sign-in, setup step, join, card,
  Gym permissions) is in Hindi (`phone/run-1/G18H/g18-n05-*.png`).
