# QA-11 journey tool: Maestro

Decision, 12 December 2026 (QA-11 attempt 1). For the tracker's decision log.

**Chosen: Maestro CLI 2.10.0**, driving the Android release build as a black box, with flows in YAML under
`journeys/flows/`, and a Node runner (`scripts/journeys/run.mjs`, `pnpm journeys`) that owns the backend, the fault
proxy, the device and the server-side checks.

## Why

| Need (card, PRD §23.2 and §25) | Maestro | Detox | Appium |
|---|---|---|---|
| Runs on a **release** build, unchanged | Yes: drives any installed APK through the accessibility tree and adb. No test code in the app. | Needs a test build with its instrumentation and, in practice, a debug-like configuration for synchronisation. | Yes, but through a WebDriver server and per-device driver setup. |
| Process kill right after local feedback | `stopApp` (am force-stop) as the next step after the feedback assertion; also `adb shell am force-stop` from the runner | Possible | Possible |
| Emulator in CI and a USB phone locally, same flows | Yes (`--device <serial>`) | Emulator-first; real devices are harder | Yes |
| Selectors that need no app change | Visible text and accessibility labels, which every string already has through `t()` | testIDs in the app (other lanes' screen files) | Same as Maestro, more verbose |
| Cost and lock-in | Free, open source (Apache 2.0) CLI; nothing uploaded. The runner sets `MAESTRO_CLI_NO_ANALYTICS=1`. | Free | Free |

History: the v1 app had a Maestro suite that was deleted in the reset (QA-2's stale-path search lists it as
pattern S5, "the deleted Maestro suite"). This is a new suite, not a revival of those flows: none of them is reused.
QA-2's evidence search is a one-off record; it now also matches the new `journeys/` and `scripts/journeys/` files,
which are current, not stale.

## Limits accepted

- Text selectors follow the English catalog. When SC-1 and SC-2 redraw the logger and Train screens, the flows'
  selectors change with them (the goal that changes a screen updates the flow in the same diff, since QA-11's journey
  command becomes a gate for any goal whose card names a scenario on a release build, docs/23 §7).
- Maestro needs Java 17. Locally the runner uses `JAVA_HOME`, or `/opt/homebrew/opt/openjdk@17` when unset; CI uses
  `actions/setup-java`.
- Maestro's own output folders record the typed text of each step, which includes the synthetic account's password.
  That account exists only on the disposable replay, which is deleted at the end of every run. The runner removes
  the password from the logs it writes itself.

## How a run is shaped

1. A fresh disposable Supabase replay, `fitlog_qa11_replay` on 586xx ports, from the committed migrations and seeds
   (`scripts/journeys/stack.mjs`). Never the shared 55321 stack.
2. The release APK (`scripts/journeys/build-apk.mjs`): `expo prebuild`, `gradlew assembleRelease`, its own
   application id `com.fitlog.app.journeys` (so it never replaces a real install of `com.fitlog.app`), plain http to
   `127.0.0.1` only, the bundle pointing at the fault proxy.
3. The fault proxy (`scripts/journeys/fault-proxy.mjs`) between the app (`adb reverse tcp:58631`) and the replay:
   `pass`, `offline` and `lose-response` (the server commits the operation, its reply is dropped). It applies the
   reference network profile (`docs/evidence/devices.md`).
4. Per journey: a clean synthetic adult account, the Maestro flows with the fault steps between them, then the server
   copy checked (`scripts/journeys/verify-server.mjs`), because PRD §25 says screenshots alone cannot prove
   persistence.
5. Results under `artifacts/journeys/<UTC date>/<time>Z-<device>/`: `summary.json`, `junit.xml`, each journey's
   server rows, proxy log and Maestro output. Exit 0 only when every journey passed.
