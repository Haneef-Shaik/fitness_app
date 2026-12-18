# G13.test evidence: email and phone sign-in, by password or code, on fixed test codes

Environment: the disposable replay `fitlog_g13_replay` (ports 607xx, `scripts/backend/replay-g13.mjs`), never the shared stack at 55321.

| File                                                                | What it is                                                                                                                                                                                                                                                      |
| ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mutations.txt`                                                     | Config mutations on the replay and the named sign-in checks that failed.                                                                                                                                                                                        |
| `replay-verify.txt`                                                 | `pnpm backend:test:replay:g13` on a fresh replay: the sign-in suite and the identity suites.                                                                                                                                                                    |
| `journeys-run-1.txt`, `journeys-run-2.txt`, `journeys-run-2-j6.txt` | Attempt 1. Run 1 is not valid (see below). Superseded by the attempt 2 runs.                                                                                                                                                                                    |
| `journeys-attempt2-runA.txt`                                        | Attempt 2, run A: J1 to J6 and J8 on one release APK, one run, started below load 8: 52 PASS, 1 FAIL. The FAIL is a script error in J7 (it waited out the 60 s before pressing Back, so the second request was no longer inside the window), not an app defect. |
| `journeys-attempt2-runB-J7.txt`                                     | Attempt 2, run B: J7 alone, after the script fix, same APK and replay: 0 failures. J7 (Hindi rate-limited line and Hindi expiry) is proved in run B, every other journey in run A.                                                                              |
| `backend-chain-replay.txt`                                          | The `pnpm backend:test` chain on the disposable replay, including `backend-ci lint`; three steps are skipped by name and counted.                                                                                                                               |
| `bundle-scan.txt`                                                   | The scan of the exported bundle and of the release APK, with a positive control.                                                                                                                                                                                |
| `captures/`                                                         | Screens in dark and light. Taken only before a number or code is typed, or after the app masked or cleared it: no test number and no code is in any capture.                                                                                                    |
| `tools/`                                                            | `build-apk.sh` (release APK against the replay, URL `http://10.0.2.2:60721` baked), `journeys.sh`, `drive.mjs` (emulator-5690 only), `cap.sh`.                                                                                                                  |

Method: Android 14 emulator (AVD `fitlog-ms2`, started with `-port 5690 -read-only`, headless), release APK built from the commit named in each run record,
backend = the replay. The driver types the test numbers and the fixed code from the replay's own `config.toml` and never prints them.

Rerunning: `build-apk.sh`, `journeys.sh`, `cap.sh` and `drive.mjs` take `G13_SERIAL` (default `emulator-5690`), `G13_API_PORT` (`60721`),
`G13_MAIL_PORT` (`60724`) and `G13_PROJECT` (`fitlog_g13_replay`), so another session can point them at its own emulator and replay. The blind tap
on A-12 assumes a 1080x2400 screen. `journeys.sh` refuses to start above a one-minute load of `G13_MAX_LOAD` (8); a FAIL line means rerun the whole run.

What went wrong before run 2, so it is not repeated (none of it was an app defect):

1. Three of my own wait loops each started `journeys.sh` against the one emulator once the host load fell, so three copies tapped the same
   screen at once. Run 1 and the first attempts at run 2 were hit by this. Only one copy may run, and it is started once.
2. A-12 re-labels its resend button every second for 60 s ("Resend in N s"). `uiautomator dump` cannot dump a window that never goes
   idle ("could not get idle state"), so a wait for A-12 text only succeeds after the countdown ends. Waits for A-12 are now 75 s plus
   25 s of slack, and the one step that must be inside the 60 s (the rate-limit check) presses Change number by coordinates.
3. `hidekeys` pressed BACK to close the keyboard; with no keyboard up, BACK leaves the app. It now presses BACK once, only while the keyboard
   is shown. Every FAIL line now also says whether the app was in the foreground.

Nothing in the app changed between the runs.

## Where each error state is proved

Journeys are on the release APK (emulator, replay). Every state is also rendered from the real screens in Jest, in both languages, and asserted
against the literal English and Hindi text (`apps/mobile/src/features/auth/__tests__/auth-code-states.test.tsx`, which does not call `t()` for
its expectations, so a missing translation fails it).

| State                                                             | English journey | Hindi journey   | Jest en and hi |
| ----------------------------------------------------------------- | --------------- | --------------- | -------------- |
| malformed number                                                  | J1              | J5              | yes            |
| code of the wrong length                                          | J1              | J5              | yes            |
| wrong code, tries left                                            | J1              | J5              | yes            |
| five wrong codes, locked                                          | J2              | J5              | yes            |
| rate-limited line (second request inside 60 s)                    | J2              | J7              | yes            |
| code expired after five minutes                                   | J6              | J7              | yes            |
| wrong password on a phone log-in                                  | J3              | J8              | yes            |
| unverified phone logs in by password: told to verify, sent a code | J3              | J8              | yes            |
| new code after the lock, after the wait                           | J2              |                 |                |
| sms failed (`sms_send_failed`)                                    | not on a device | not on a device | yes            |
| phone sign-in off (`phone_provider_disabled`)                     | not on a device | not on a device | yes            |
| lost connection while verifying                                   |                 |                 | yes            |

Why the two states are Jest only. **sms failed** is what Auth answers when a number that is not a test number is sent to the placeholder provider:
the replay would make a real outbound HTTPS call to api.twilio.com with a fake account id and fail. Nothing is sent, but it is a call to a real
service, and this goal does not make those. **Phone sign-in off** is what Auth answers when phone sign-up is switched off in its settings. The
journeys run against the one config the goal ships, which has it on; reaching it means restarting the replay on a different config and rebuilding
nothing else, which a second journey session could do (set `[auth.sms.twilio] enabled = false`, restart the replay), but the answer the app maps is
the same `phone_provider_disabled` that the Jest test feeds the real screen, and the integration suite fails fast with its own message on that config.
