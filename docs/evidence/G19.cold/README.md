# G19.cold evidence: gym cold start to the cached card

## Method

- **Build.** Release APK of commit `fa06c8ad` (clean tree, sha256 `0cba641a…9405`, `phone/build-apk.json`): the goal's code on
  `main` 5e0d1403, so it includes the email-only sign-in screens and PL-11. Application id `com.fitlog.app.journeys`, with the gym
  pilot, check-in probe and startup trace flags. Commits after it on the branch change only evidence, tools and docs.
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
| **Card drawn, phone clock (the budget: p95 under 3500 ms)** | 2288 ms | **2415 ms** | 2422 ms | 3715 / 3980 ms |
| Card on screen, host screenshot (includes polling; not the budget) | 3088 ms | 3379 ms | 3395 ms | 4573 / 4797 ms |

All 30 first matching frames are the kept card (`cached`); all 30 starts opened the gate and the profile from the phone
(`gate-from-phone`, `profile-from-phone`). Raw data: `phone/reference/` (per start: stages and the log lines).

| Stage (ms) | p50 | p95 | G19.app before (p50 / p95) |
|---|---|---|---|
| launch to session | 1316 | 1421 | 1287 / 1395 |
| session to gate ready | 764 | 804 | 1483 / 1672 |
| gate ready to cache open | 61 | 80 | 127 / 145 |
| cache open to store open | 19 | 46 | 640 / 746 |
| store open to card drawn | 112 | 184 | 142 / 203 |

**Where the rest of the time is.** `session to gate ready` no longer holds a network wait, yet takes 0.76 s. It contains the
phone's admission record (reads of the device keystore, one after another) while the sign-in's own keystore reads run for the
warm-up requests. That is a reading of the code, not a measurement: the interval was not broken down. It was left because the
budget is met with about 1 s to spare.

**What this run does not cover.** Every start had an access token still valid, because the member had signed in minutes before.
The next section measures the other case.

## Result: access token run out (supplementary)

A member who arrives after a quiet hour has a sign-in whose access token has ended, and the start waits for its renewal (up to
1.2 s, then opens offline). To measure it, the replay's access tokens were given a 93 s life (`tools/replay.mjs jwt <dir> 93`;
the app renews 90 s early), so each of the 30 starts found the token run out; 29 sent a renewal before the card was drawn. Same
build, device and profile. The journey harness keeps a token of its own for minutes, so `tools/fresh-harness-tokens.mjs` renews
that one inside the harness process; it does not touch the app's traffic.

| Measure, 30 cold starts | p50 | p95 | max |
|---|---|---|---|
| **Card drawn, phone clock** | 3287 ms | **3406 ms** | 3437 ms |
| Card on screen, host screenshot | 4105 ms | 4374 ms | 4425 ms |

- **On the phone's clock it is within the 3500 ms budget, by 94 ms.** `launch to session` is 2179 / 2623 ms (p50 / p95) against
  1316 / 1421 with a live token.
- **The harness marks this run FAIL**, because it also holds the host-screenshot clock to 3500 ms and that reads 4374. The goal's
  budget is on the phone's clock.
- 28 starts got the renewal inside the wait (p95 3406 ms); 2 opened offline (p95 3148 ms).
- Host load at most 3.52 during the starts, lock held throughout. `phone/expired-token/`, summary by
  `python3 -I tools/summarise-expired.py <results>/G19T <results>/lock.txt`.
- An earlier attempt read p95 3352 ms (host 4395) but 20 of its starts ran at a load of 8 or more (up to 14); not kept.

Not waiting for the renewal when the admission is recent would remove most of the 0.86 s. That changes how an offline start is
decided (D15), so it was not done here.

## Offline start

`G19O` (no network: cold start to the card, then a check-in delivered later) passed on the same build (`phone/offline/`). Its
first attempt ended before its second flow because Maestro lost its connection to the phone (`'deviceInfo' failed: INTERNAL`).

## Holding the phone, and host load

`phone/reference/lock.txt`: the lock's owner and the host's 1-minute load every 5 s for the whole run (258 samples), no sample
lost the lock. During the 30 cold starts (15:33:30 to 15:36:47, 23 Dec) the load peaked at **2.81**; over the whole run, which
includes installing and signing in, it peaked at 7.64. No timing run started at a load of 8 or more.

Earlier runs, none of them the evidence:

- **3-start smoke** (14:04 to 14:11). Released the lock before 14:11:48, when another session took it to install for the owner.
  The next script was still waiting for load, had never held the lock, and was stopped.
- **First 30-start run** (cold starts 14:24:37 to 14:27:49). Other agents' work loaded the host (10.9 seen at 14:26). Discarded.
  It ran build `8d42c9a0` and read p50 2385, p95 2471, max 2480 ms (within budget; its `lock.txt` has no load samples).
- **First expired-token attempt.** It failed with "JWT expired" before any timing.
- **Before the rebase** (`phone/pre-merge/`, commit `8d42c9a0` on the older `main`): p50 2388, p95 2454, max 2475; load up to
  7.97 during the starts. Superseded by the build above; kept as a comparison. The merge did not slow the start.

## Check-ins on the same build

30 check-ins, no failure: durable p95 101 ms, drawn p95 118 ms (`phone/reference/g19-checkin-timing.json`). 10 of them needed the
harness's one recovery: the card stays scrolled past its button after returning from the result, as G19.app recorded (9 of 30).
