# Reference devices

Owner decision D20, 12 December 2026: the OnePlus CPH2381 is named as the reference Android device.
QA-11 box 3 completes this file with the network profile, and MB-3.fast, MB-3.perf, SC-1.perf and QA-3
measure on the device named here. An emulator figure never counts as a reference-device result.

## Reference Android device

| Field | Value |
|---|---|
| Role | Reference Android device (owner-named, 12 Dec 2026) |
| Model | OnePlus CPH2381 |
| adb serial | `f24d6dbc` |
| Android version, API level | Android 14, API 34 (`ro.build.version.release` = 14, `ro.build.version.sdk` = 34; security patch 2026-08-01), read 18 Dec 2026 |
| Build, chipset, RAM | Build `CPH2381_14.0.0.3000(EX01)` (`ro.build.display.id`); fingerprint `OnePlus/CPH2381/OP535DL1:14/UKQ1.230924.001/S.2558780-20402-20401:user/release-keys`; chipset Qualcomm SM6375 (`ro.soc.model`; `ro.hardware` = qcom), arm64-v8a; RAM `MemTotal: 5520148 kB` (about 5.3 GiB); storage UFS (`ro.boot.bootdevice` = 4804000.ufshc), `/data` is f2fs with `fsync_mode=nobarrier` |
| Connection | USB, adb |
| Measurements on it so far | SC-1 attempt 1, release build: tap-to-durable p95 170.6 ms over 200 commits in 20 sessions; touch to handler p95 59.9 ms; store write alone p95 111.8 ms (`docs/evidence/SC-1/tap-p95-CPH2381.md` on branch `plan/sc-1-logger-loop`); MB-3.fast, 18 Dec 2026, store durable commit p95 107.0 ms before and 34.0 ms after (worst of three, `docs/evidence/MB-3.fast/after.md`) |

The "to be read" fields were filled on 18 Dec 2026 by MB-3.fast, from `adb -s f24d6dbc shell getprop` and
`/proc/meminfo` with the phone on USB.

## Fixed network profile

To be set by QA-11 (box 3).

## Low-end reference (D20, applied by default 18 Dec 2026)

PRD §23.1 names a low-end reference (4 GB RAM, Android 12 class). Decision D20 is settled by default on
18 Dec 2026 (owner may overrule): the OnePlus CPH2381 alone is the reference phone, and no second phone is
bought or required. The low-end class is covered by an emulator profile with a 4 GB RAM limit, an Android 12
image and the fixed network profile, which QA-11 attempt 2 is to define and record here; it is a proxy and
never counts as a reference-device result. The PRD §23.1 and DEC-12 text that records this departure is
pending (QA-3 carries the edit, because `docs/PRD.md` had uncommitted owner changes on 18 Dec).
