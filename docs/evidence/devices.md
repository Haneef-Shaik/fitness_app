# Reference devices and the test network profile

Written by QA-11 on 12 December 2026. PRD §23.1 and docs/23 §7 ask for three reference devices: a low-end Android
(4 GB RAM, Android 12 class, ₹8–10k), a current Android and an older supported iPhone. This file records the exact
models and OS versions in use, and the one fixed network profile every journey and measurement uses. Choosing and
buying devices is the owner's (lane You). Change this file when a device changes, and say so in the change.

Device facts below were read from the device itself with `adb shell getprop` and `/proc/meminfo` on 12 December 2026.
No hardware serial is recorded here or in any committed evidence; the journey runner labels a device by model and
Android version (`scripts/journeys/device.mjs`).

## Android

| Slot (PRD §23.1) | Device | OS | Hardware | Status |
|---|---|---|---|---|
| Current Android (real device) | **OnePlus Nord CE 2 Lite 5G**, model `CPH2381` | Android 14 (API 34), OxygenOS 14 | Qualcomm SM6375 (Snapdragon 695), arm64-v8a, 6 GB RAM (`MemTotal` 5,520,144 kB), 1080 × 2412 at 480 dpi | **In use.** The owner's on-device test phone since 11 December 2026, attached over USB (adb). No journey run has completed on it yet. OxygenOS refuses `pm clear` to adb (the runner reinstalls instead), and Google Play Protect may stop an `adb install` with a "send app for a security check?" prompt that needs a person at the phone. See the phone attempts in `docs/evidence/QA-11/runs.md`. |
| Low-end Android (real device) | Not chosen yet | Android 12 class | 4 GB RAM, ₹8–10k | **Open, owner decision.** Until one is named, the performance budgets of §23.1 have no low-end result, and nothing may claim one. The CPH2381 is not a stand-in: it has 6 GB RAM and Android 14. |
| CI emulator (not a reference device) | Android Emulator, `pixel_6` profile, `google_apis` system image | Android 14 (API 34) | x86_64, 4 GB RAM (`ram-size: 4096M`), swiftshader GPU | Runs the journeys nightly and on demand (`scripts/journeys/ci/journeys.yml`). Functional results only; never a performance result. |
| Local emulator (not a reference device) | AVD `fitlog-qa11`, `pixel_6` profile, `google_apis` arm64-v8a image | Android 14 (API 34) | arm64-v8a, 4 GB RAM, host GPU, on the development Mac | The journey suite's local development device. Functional results only. |

Minimum supported Android is still the PRD's selected default, Android 10, pending DEC-12. No device here is below
Android 14, so no result here proves Android 10 to 13.

## iPhone

| Slot | Device | Status |
|---|---|---|
| Older supported iPhone (real device) | Not chosen yet | **Open, owner decision** (PL-8 needs it). |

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
