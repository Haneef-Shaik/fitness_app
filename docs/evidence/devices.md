# Reference devices and the test network profile

Owner decision D20, 12 December 2026: the OnePlus CPH2381 is the reference Android device. QA-11 box 3 (18 December
2026) completes this file: the network profile, the OS facts, and the low-end class that PRD §23.1 and docs/23 §7
require. MB-3.fast, MB-3.perf, SC-1.perf and QA-3 measure on the devices named here. **An emulator figure never counts
as a reference-device result.**

PRD §23.1 asks for three reference devices: a low-end Android (4 GB RAM, Android 12 class, about ₹8–10k), a current
Android and an older supported iPhone. Choosing and buying devices is the owner's. Change this file when a device
changes, and say so in the change.

## Android

| Slot (PRD §23.1) | Device | OS | Status |
|---|---|---|---|
| **Current Android (physical, reference)** | OnePlus Nord CE 2 Lite 5G, model `CPH2381`, adb serial `f24d6dbc`, USB | Android 14, API 34, OxygenOS 14 | **Reference, owner-named 12 Dec 2026.** Facts below. |
| **Low-end Android (emulator proxy)** | AVD `fitlog-qa11-lowend` (profile below) | Android 12, API 31 (`google_apis`, arm64-v8a) | **A proxy, not a physical device.** No physical phone of this class exists yet. It stands in until the owner names one; nothing may call it a device measurement, and a performance budget needs a physical low-end phone. |
| CI emulator (not a reference device) | Android Emulator, `pixel_6` profile, `google_apis` image | Android 14, API 34, x86_64 | Is set up to run the journeys nightly and on demand (`.github/workflows/journeys.yml`); no hosted run exists until the workflow is on `main`. Functional results only; never a performance result. |
| Local development emulator (not a reference device) | AVD `fitlog-qa11`, `pixel_6` profile, `google_apis` arm64-v8a, 4 GB | Android 14, API 34 | The journey suite's local device. Functional results only. |

Minimum supported Android is still the PRD's selected default, Android 10, pending DEC-12. The lowest Android any
journey has run on is 12 (the low-end proxy), so nothing here proves Android 10 or 11.

### Reference device: OnePlus CPH2381

| Field | Value |
|---|---|
| Role | Reference Android device (owner-named, 12 Dec 2026) |
| Model | OnePlus CPH2381 (OnePlus Nord CE 2 Lite 5G) |
| adb serial | `f24d6dbc` |
| Android version, API level | Android 14, API 34 (`ro.build.version.release` = 14, `ro.build.version.sdk` = 34; security patch 2026-08-01), read 18 Dec 2026 |
| Build, chipset, RAM | Build `CPH2381_14.0.0.3000(EX01)` (`ro.build.display.id`); fingerprint `OnePlus/CPH2381/OP535DL1:14/UKQ1.230924.001/S.2558780-20402-20401:user/release-keys`; chipset Qualcomm SM6375 (Snapdragon 695), arm64-v8a; RAM `MemTotal: 5520148 kB` (about 5.3 GiB); storage UFS, `/data` is f2fs with `fsync_mode=nobarrier` |
| Connection | USB, adb |
| Measurements on it so far | SC-1 attempt 1, release build: tap-to-durable p95 170.6 ms over 200 commits in 20 sessions (`docs/evidence/SC-1/tap-p95-CPH2381.md` on branch `plan/sc-1-logger-loop`); MB-3.fast, 18 Dec 2026, store durable commit p95 107.0 ms before and 34.0 ms after (worst of three, `docs/evidence/MB-3.fast/after.md`); MB-3.perf, 18 Dec 2026, store-level durable commit p95 34.5 ms (worst of three runs, release bench build, `docs/evidence/MB-3/commit-p95-reference-device.md`); this is the store time to durable acknowledgement, not tap-to-durable through the UI (that is SC-1.perf's box); SC-1.perf, 19 Dec 2026, tap-to-durable through the UI p95 36.8 ms (worst of three runs, 119.2 ms before the fix), touch-to-handler p95 about 22 ms, release bench build (`docs/evidence/SC-1.perf/tap-p95-CPH2381.md`); MB-1.offline, 19 Dec 2026, offline cold start with an expired token shows Today in 1.05 to 1.5 s (limit 3 s), release build, own app id `com.fitlog.app.mb1o` (`docs/evidence/MB-1.offline/run-log.md`); AP-2, 19 Dec 2026, AC17 edit-a-past-session journey on the release build with the own app id `com.fitlog.app.ap2journey`, 13 PASS (`docs/evidence/AP-2/journeys/run.log`); AP-2.relink, 19 Dec 2026, AC38 relink journey on the release build, own app id `com.fitlog.app.journeys`, 1 passed 0 failed (`docs/evidence/AP-2.relink/journey-run/`); QA-3, 19 Dec 2026, journey and tapbench release builds: set-commit p95 36.8 ms over 200 commits in 20 sessions, estimated Android download 30.8 MB for this device (universal APK 55.3 MB), cold start first frame p95 1.05 to 1.14 s (Today drawn at about 19 s, QA-3.rest) (`docs/evidence/QA-3/README.md`, `set-commit-p95.md`, `download-size.md`); QA-3.rest, 20 Dec 2026, journey builds: cold start n=30 each on `3a472a9e`, reference profile p50 4.54 s, p95 4.69 s, direct p50 3.91 s, p95 4.26 s, 0 failures (the 3.5 s budget is QA-3.cold's); daylight contrast, Reduce Motion, denied permissions, recovery-link keyboard at 200% and the AC15, AC29, AC30, AC32 and AC16 phone journeys pass; TalkBack skipped by owner decision (`docs/evidence/QA-3.rest/README.md`, `docs/evidence/a11y-audit.md`) |
| Journey runs on it | None complete. OxygenOS refuses `pm clear` to adb, so the runner reinstalls the app instead. Google Play Protect then holds each `adb install` with "Send app for a security check?", which needs a person at the phone. QA-11 changed no security or verification setting on the phone. See `docs/evidence/QA-11/runs.md` §The reference phone and the handoff. |

### Low-end class: the emulator proxy (`fitlog-qa11-lowend`)

Created on 18 Dec 2026 because PRD §23.1 requires a 4 GB, Android 12 class device and the owner has named none.

| Field | Value |
|---|---|
| System image | `system-images;android-31;google_apis;arm64-v8a` (Android 12, API 31) |
| Hardware profile | Created from the `pixel_6` definition, then set in `config.ini`: `hw.ramSize=4096` (4 GB), `hw.cpu.ncore=2` (two cores of the host), `hw.lcd.width=720`, `hw.lcd.height=1600`, `hw.lcd.density=280`, `vm.heapSize=256` |
| Launch | `emulator -avd fitlog-qa11-lowend -port 5750 -no-window -no-snapshot -no-audio -no-boot-anim -gpu host -netspeed 256:1024 -netdelay 150:150` |
| CPU throttle | The emulator has no clock throttle. The proxy is two cores instead of the reference phone's eight, on a Mac that is much faster per core than a budget phone's, so it **under-states** how slow a real low-end phone is. |
| Network | The reference profile below. The app reaches the backend only through the fault proxy on `adb reverse`, so the proxy applies the profile; the `-netspeed` and `-netdelay` launch flags set the same numbers on the emulated radio for anything else the emulator does. |
| Reads (from the emulator, 18 Dec 2026) | Android 12 (API 31), `ro.product.cpu.abi` arm64-v8a, model `sdk_gphone64_arm64`; `MemTotal` 4,004,764 kB (about 3.8 GB); `nproc` 2; screen 720x1600 at 280 dpi. The launch flags `-netspeed 256:1024 -netdelay 150:150` were accepted at boot. `-gpu host` is used on the Mac because software rendering (`swiftshader_indirect`) drove the emulator to 430% CPU on the app's constant animations; the hosted CI emulator has no host GPU and uses `swiftshader_indirect`. |
| Journey run on it | 18 Dec 2026 14:53Z, release APK `8fe537ff`: AC01 and AC14 both passed (`docs/evidence/QA-11/runs/2026-12-18/145319Z-lowend-api31/`). |
| What it can show | Whether the journeys pass on Android 12, with 4 GB and a small screen. |
| What it cannot show | Any timing budget (tap latency, cold start, frame rate). Those need a physical low-end phone. **It is an emulator proxy until a physical low-end phone exists.** |

To rebuild it: install the image with `sdkmanager "system-images;android-31;google_apis;arm64-v8a"`, run
`avdmanager create avd -n fitlog-qa11-lowend -k "system-images;android-31;google_apis;arm64-v8a" -d pixel_6`, then set
the keys above in `~/.android/avd/fitlog-qa11-lowend.avd/config.ini`.

## iPhone

| Slot | Device | Status |
|---|---|---|
| Older supported iPhone (physical) | Not chosen yet | **Open, owner decision** (PL-8 needs it). |

## The fixed test network profile

| Direction | Value |
|---|---|
| Down | 1 Mbps (1,024 kbit/s) |
| Up | 256 kbit/s |
| Round trip | 300 ms |

This is the profile docs/23 §7 fixes for 3G-like reproducibility (PRD §23.1). Actual radio tests are reported
separately and never mixed with results under this profile.

**How the journeys apply it.** The journey build talks only to the fault proxy (`scripts/journeys/fault-proxy.mjs`)
on the host, through `adb reverse`, so the same profile applies to an emulator and to a USB phone without root. For
each request the proxy waits half the round trip plus the upload time at 256 kbit/s before forwarding, and half the
round trip plus the download time at 1,024 kbit/s before answering. It is a per-request model: latency and
serialisation delay are exact, but concurrent requests do not share the bandwidth, and there is no packet loss or
jitter. `pnpm journeys` uses this profile by default (`--network reference`); `--network none` turns it off. The
profile in force is written into every run's `summary.json`.

**For measurements on a phone** (set-commit p95, cold start), the same numbers apply. A measurement note must say how
the profile was applied: through this proxy, or by a network shaper between the phone and the internet.

## Low-end reference (D20, applied by default 18 Dec 2026)

D20 named only the CPH2381. Whether a separate physical low-end phone is still wanted before QA-3 (D20 option A) or
the CPH2381 alone is the reference (option B, which needs the DEC-12 row in the PRD to record the departure and why)
has not been stated. Until the owner says so, the CPH2381 is the reference device, the emulator above is the
low-end proxy for functional runs only, and no performance claim is made for the low-end class.
PRD §23.1 names a low-end reference (4 GB RAM, Android 12 class). Decision D20 is settled by default on
18 Dec 2026 (owner may overrule): the OnePlus CPH2381 alone is the reference phone, and no second phone is
bought or required. The low-end class is covered by an emulator profile with a 4 GB RAM limit, an Android 12
image and the fixed network profile, which QA-11 attempt 2 is to define and record here; it is a proxy and
never counts as a reference-device result. The PRD §23.1 and DEC-12 text that records this departure is
pending (QA-3 carries the edit, because `docs/PRD.md` had uncommitted owner changes on 18 Dec).
