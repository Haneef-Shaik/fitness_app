# Critical journeys (QA-11)

Acceptance scenarios from PRD §25 as scripted journeys on an Android **release** build, with fault injection. The
tool choice and the shape of a run are in `docs/evidence/QA-11/tool-choice.md`; devices and the network profile in
`docs/evidence/devices.md`.

| Journey | Flows | What the server check holds |
|---|---|---|
| AC01 Chest day planned, logged, finished and reloaded | `flows/ac01-chest-day.yaml` | one completed "Chest day" on its start-local date with exactly the three logged sets (8 × 60, 8 × 60, 8 × 20); no pending prescribed set invented |
| AC14 Double tap, lost response, kill after local feedback | `flows/ac14-1…4-*.yaml`, with proxy steps between them (`scripts/journeys/journeys.mjs`) | exactly two sets; one row per operation; the lost reply's operation was replayed; the app really was offline in part 2 |
| AC38 (relink half) A finished workout moves to the planned day it belonged to | `flows/ac38-relink.yaml`, data seeded first by `scripts/journeys/seed-relink.mjs` | the workout counts toward the earlier free day it was moved to; the later day is Missed and free; the workout's own date did not move; the app sent exactly one accepted `session.relink` |
| AP-7 (on request) A scanned product is reviewed and logged; an unknown barcode becomes a custom food | `flows/ap7-1-permission.yaml`, `ap7-2-product.yaml`, `ap7-3-unknown.yaml` | one food per barcode with its source line, each logged once through `food.save` and `meal.log`. The product is looked up live in Open Food Facts, so the phone needs internet; the flows type the number, so the camera's decoding is not exercised |

## Run it

Needs: Node and pnpm as for the repo, Docker (for the disposable Supabase replay), JDK 17, the Android SDK, Maestro
2.10.0 (`~/.maestro/bin` or on `PATH`), and one attached device or emulator (`adb devices`).

```sh
pnpm journeys --serial <serial> --build                       # build the release APK, then run AC01, AC14 and AC38
pnpm journeys --serial <serial> --apk <dir>/fitlog-journeys-arm64-v8a.apk   # reuse a build (its .json is checked)
pnpm journeys --serial <serial> --build --only AC14 --network none
pnpm journeys --serial <serial> --apk <apk> --only AC38    # the relink journey alone
pnpm journeys:test                                            # the runner's own unit tests
```

Options: `--abi x86_64` for an x86 emulator; `--results <dir>` (default `artifacts/journeys/`, gitignored);
`--stack-dir <dir>` to reuse a running journey replay and `--keep-stack` to leave the one it started running;
`--break ui|server` is a self-test that must make the suite fail (it looks for a set that was never logged, or
expects one set too many on the server).

Exit code: 0 when every requested journey passed, 1 when any failed, 2 for a usage or setup error.

On a shared phone: the journey build has its own application id (`com.fitlog.app.journeys`), and the runner refuses
any adb call on another package, so the real app and its unsynced work are never touched. Check nobody else is
installing to the phone before a run; a run takes about five minutes of device time.

Some phones need a person nearby during a run:
- OxygenOS and ColorOS refuse `pm clear` to adb unless "Disable permission monitoring" is on. The runner then
  reinstalls the app before each journey, so a run makes one install plus one per journey. Before every install it
  checks the APK again against the record taken at the start of the run.
- Google Play Protect may hold an install with "Send app for a security check?". Choose **Don't send**, so the APK
  is not uploaded to Google; the scan on the phone stays on. adb gives up on an install after three minutes:
  - the first install failing stops the run with exit 2, and no summary is written;
  - a reinstall before a journey failing fails that journey only, and the run goes on and exits 1.

  The runner uninstalls the app at the end, but an install that finishes after the run has ended stays on the
  phone. Remove it with `adb -s <serial> uninstall com.fitlog.app.journeys`.

Changing either device setting is the phone owner's decision.

## What a run leaves behind

- `artifacts/journeys/<date>/…` (gitignored). Maestro's output is scrubbed of the account's password and email and
  of the device id after every flow, and a phone run's logcat is deleted. Only `summary.json` and `junit.xml` may be
  copied into `docs/evidence/`; never the Maestro folders.
- `apps/mobile/android/` (gitignored, generated) stays patched as the journey build (its application id, the loopback
  network security config, a cold Metro cache). Run `pnpm exec expo prebuild --clean` in `apps/mobile` before any
  other native build from the same checkout.
- On a phone the runner uninstalls `com.fitlog.app.journeys` at the end (`--keep-app` keeps it); on an emulator it
  stays installed.

## When a screen changes

The flows select by visible English text from the catalog. A goal that changes a screen a journey passes through
updates the flow in the same diff and runs `pnpm journeys` on a release build.

Two things the logger's new screens taught the flows (18 Dec 2026, SC-1's set pad):
- Every logged set opens a rest panel; its "End rest · next set" button must be pressed before the next set, and a
  first heavy set opens the record screen ("Keep going"). `common/log-set.yaml` handles both.
- The weight and reps fields are typed with pauses, and the weight is checked on the pad before "Log set" is
  tapped, because a first keystroke was lost in some runs (cause unknown; an open observation for SC-1 in the QA-11 handoff). A wrong figure can never pass: the chip's own text
  (`Set N, W kg × R. Edit`) is asserted after logging.
