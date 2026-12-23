# G19.cold evidence: gym cold start to the cached card

## Method

- **Build.** Release APK of commit `8d42c9a0` (clean tree, sha256 `df244c7d…d35960`, `phone/build-apk.json`), application id
  `com.fitlog.app.journeys`, with the gym pilot, check-in probe and startup trace flags. Later commits on the branch touch only
  evidence and tools.
- **Device.** OnePlus CPH2381, Android 14, 5.3 GB RAM, over USB.
- **Server and network.** This goal's own replay (`tools/replay.mjs`, project `fitlog_g19cold_replay`, ports 642xx) behind the
  journey suite's fault proxy, reference profile: 1024 kbit/s down, 256 kbit/s up, 300 ms round trip.
- **Start.** A signed-in member joined to a gym. The app is force-stopped, then opened by `fitlog://gym/<id>/card`.
- **Timing (phone clock).** From the activity manager's `START` line for that link to the app's `FLTRACE gym-card-cached` line:
  the card drawn from what the phone kept, with **Check in** on it. 30 starts.
- **Command.** `zsh tools/phone-run.sh <results> <replay dir> --apk <apk> --only G19T`.

## Result: reference profile

| Measure, 30 cold starts | p50 | p95 | max | G19.app before (p50 / p95) |
|---|---|---|---|---|
| **Card drawn, phone clock (the budget: p95 under 3500 ms)** | 2385 ms | **2471 ms** | 2480 ms | 3715 / 3980 ms |
| Card on screen, host screenshot (includes polling; not the budget) | 3022 ms | 3420 ms | 3510 ms | 4573 / 4797 ms |

All 30 first matching frames are the kept card (`cached`); all 30 starts opened the gate and the profile from the phone
(`gate-from-phone`, `profile-from-phone`). Raw data: `phone/reference/g19-cold-card-timing.json` (per start: stages and the log
lines), `summary.json`, the two reference pictures.

| Stage (ms) | p50 | p95 | G19.app before (p50 / p95) |
|---|---|---|---|
| launch to session | 1333 | 1392 | 1287 / 1395 |
| session to gate ready | 859 | 901 | 1483 / 1672 |
| gate ready to cache open | 59 | 70 | 127 / 145 |
| cache open to store open | 20 | 26 | 640 / 746 |
| store open to card drawn | 115 | 158 | 142 / 203 |

The server's answer still arrives behind the screen (`gate-server` p50 2427, p95 2713 ms after launch).

**Where the rest of the time is.** `session to gate ready` no longer holds a network wait, yet takes 0.86 s. It contains the
phone's admission record (four reads of the device keystore, one after another) while the sign-in's own keystore reads run for
the three warm-up requests. That is a reading of the code, not a measurement: the interval was not broken down. It was left
because the budget is met with about 1 s to spare.

## Holding the phone

`phone/reference/lock.txt`: lock taken 14:20:51, released 14:41:31 (23 Dec), owner checked every 5 s, 248 checks, none lost.
The 30 cold starts ran 14:24:37 to 14:27:49, inside that window. Host load (1 min) was 7.30 at the start and 3.52 at release.

Another session took the lock at 14:11:48 to install for the owner. This goal's only earlier timing run (a 3-start smoke, not
used as evidence) had written its results by 14:11:38 and released the lock before 14:11:48. The next script started at 14:12:17,
was still waiting for host load, had never held the lock, and was stopped.

## Check-ins on the same build

30 check-ins, no failure: durable p95 94 ms, drawn p95 112 ms (`phone/reference/g19-checkin-timing.json`). 10 of them needed the
harness's one recovery: the card stays scrolled past its button after returning from the result, as G19.app recorded (9 of 30).
