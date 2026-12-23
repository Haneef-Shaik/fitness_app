# G19.app evidence

## Attempt 2 (23 Dec 2026): NF-04 re-measured. This section replaces attempt 1's NF-04 numbers and its account of their cause

**Corrected cause.** Attempt 1 blamed the card's cold start on the gym access answer. That was wrong. The verifier's trace showed `store-open` to `gyms-ready` took 41 to 65 ms. The wait the card added was `GymProvider`'s `loadGym` (gyms and plans), which held "Loading your workspace" over every route under `/gym/<id>` for 1.5 to 1.9 s. The rest is the account gate and the profile read, both before the gym screens exist. Attempt 1's reference picture was also the server-refreshed card, not the kept one, its phone-clock sample (n=31) included the start that filled the reference, and its "close to 3.1 s" expectation is withdrawn.

**Changed.** A linked member's card, check-in and permissions routes no longer wait for `loadGym`. The gym links of a live answer are kept in the member's encrypted store, so an offline cold start reaches the card.

**Build.** Android release, arm64-v8a, `--gym-pilot --checkin-probe --startup-trace`, commit `30587079` (clean tree). Same phone, application id, replay (`fitlog_g19app_replay`, 651xx) and network profiles as attempt 1. Each run started with a host load average under 6.

| What | Where |
| ---- | ----- |
| Offline cold start to the card, a check-in, delivery later (journey G19O, passed) | `phone/a2-offline/` |
| 30 cold starts and 30 check-ins, reference profile, with every start's stages and log lines | `phone/a2-reference/` |
| 30 cold starts and 30 check-ins, direct | `phone/a2-direct/` |
| RED output and mutation checks of this attempt | `red-30-attempt2.txt`, `red-31-attempt2-linked.txt`, `red-32-attempt2-review.txt`, `mutation-checks.txt` |

**Method.** `am start -W` opens the card by its link after a force-stop. Phone clock: the activity manager's launch line to `gym-card-cached` (the kept card committed with its Check in button). Host: a screenshot matching the reference in the header and the Check in band; the reference is the kept card (its read held by the proxy, so the "Showing what this phone saved" line is on it), with the server's card as a second reference. The direct run has no proxy to hold the read, so its host number is measured to the server's card and is an upper bound; its phone-clock number is the same measure as the reference run's. The starts that make the references are not counted.

**Result: box 2 is still not met on the reference profile.** 30 starts each, 0 failures, every start drew the card.

| profile | measure | p50 | p95 | max | attempt 1 p95 |
| ------- | ------- | --- | --- | --- | ------------- |
| reference | kept card committed, phone clock | 3715 ms | **3980 ms** | 4002 ms | 6134 ms |
| reference | card on screen, host screenshot | 4573 ms | **4797 ms** | 4820 ms | 8067 ms |
| direct | kept card committed, phone clock | 2811 ms | **2871 ms** | 2871 ms | 4004 ms |
| direct | card on screen, host screenshot (to the server's card) | 3910 ms | **4771 ms** | 5052 ms | 5830 ms |

All 30 reference frames matched the kept card. Budget: p95 under 3.5 s. Under it on the direct profile by the phone's clock only; over it on the reference profile by both measures.

**What remains, from the committed traces** (milliseconds between marks of the same start):

| step | reference p50 / p95 | direct p50 / p95 | owner |
| ---- | ------------------- | ---------------- | ----- |
| launch to session (process, bundle, fonts) | 1287 / 1395 | 1280 / 1356 | device start-up |
| session to account gate ready (`OnboardingGate`, a server round trip) | **1483 / 1672** | 923 / 979 | auth, not this goal's lane |
| gate to member cache open | 127 / 145 | 118 / 143 | data |
| cache open to store open (`openMemberStore` reads the profile from the server first) | **640 / 746** | 317 / 335 | data, not this goal's lane |
| store open to the card with Check in | 142 / 203 | 155 / 187 | this goal |

The gym part is now about 0.14 s. The two other large steps are outside this goal's lane: the account gate reads the account from the server before anything mounts, and `openMemberStore` asks the server for the profile first (the saved one only when the backend does not answer quickly). They are not all network time: with no shaping they still take 0.92 s and 0.32 s at p50. The part that changes with the network is about 0.9 s (1483 + 640 on the reference profile against 923 + 317 direct), which is the whole gap between the profiles (3715 against 2811 ms); the rest of those two steps is not broken down. Removing both steps entirely from each reference start would give p50 1568 ms, p95 1648 ms: that is a floor by arithmetic, not a measurement, since it removes their local work too. The measured direct p95 of 2871 ms is the better sign that taking the network wait off the start would bring it under 3.5 s.

PRD §23.1 names no network profile for this budget: "p95 <3.5 s process start→cached actionable own gym card, ≥30 cold starts; fresh-login network flow measured separately".

**AC08 again on this build** (30 check-ins each, 0 failed): reference scan to durable p95 95 ms, to result on screen p95 115 ms; direct 103 ms and 119 ms.

## Attempt 1 (21 Dec 2026): history. Its NF-04 numbers, cause and decision are superseded by the section above

| What                                                                                                          | Where                                                                                           |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Failing runs captured before each implementation (RED)                                                        | `red-01-data-and-visits.txt`, `red-02-screens.txt`, `red-03-staff-visits.txt`                   |
| Mutation checks (what was broken, which test failed)                                                          | `mutation-checks.txt`                                                                           |
| AC08 / NF-03: 30 check-ins, scan to durable result and to the result on screen, reference profile             | `phone/final-checkins/` (`G19C/g19-checkin-timing.json`)                                        |
| NF-04: 30 cold starts to the cached gym card, reference profile                                               | `phone/final-reference-2/` (`G19T/g19-cold-card-timing.json`)                                   |
| NF-04: 30 cold starts to the cached gym card, direct (no proxy)                                               | `phone/final-direct/` (`G19T/g19-cold-card-timing.json`)                                        |
| Journeys on the phone: online check-in (G19A), offline check-in delivered later with the original time (G19B) | `phone/final-reference/` (G19A and G19B passed; its G19T half is a failed first try, see below) |
| Replay and phone wrapper used                                                                                 | `tools/replay.mjs`, `tools/phone-run.sh`                                                        |
| The build                                                                                                     | `phone/build-apk.json`                                                                          |

## Device, build, method

- Device: OnePlus CPH2381, Android 14 (adb `f24d6dbc`), the suite's own application id `com.fitlog.app.journeys` (never `com.fitlog.app`), uninstalled after each run; phone lock held under the owner id `g19-app-implementer-a5cbbaafac9262545`.
- Build: Android release, arm64-v8a, `--gym-pilot --checkin-probe --startup-trace`, from commit `7e227dc3` (clean tree; sha256 in `phone/build-apk.json`). Later commits changed only `scripts/journeys` and the harness, not the app.
- Backend: disposable replay `fitlog_g19app_replay` on 651xx (never the shared 55321 stack), removed afterwards. Every account, gym and poster is synthetic.
- Network: `--network reference` is the fault proxy at 1024 kbit/s down, 256 kbit/s up, 300 ms round trip (the profile QA-3.cold used and the one the harness calls the reference 3G profile); `--network direct` has no proxy.
- Host load was under 8 at the start of each run (checked by `phone-run.sh`) and was between 2 and 4 during the cold-start runs.

## AC08 / NF-03: scan to durable result (box 1)

The probe build puts a "G19 test poster text" field and a "G19 test scan" button on the scan screen. The text goes down exactly the path a camera scan takes (`check(poster)`); nobody can hold a QR code up to a camera under automation. The clock starts when the poster text is handed to that path, so **camera decode time is not in the number**. The app logs `FLCHECKIN <stage> <ms since the scan> <phone wall clock>`; both stages are read on the phone, so no host or adb time is in them.

- `durable`: the local outbox record is written (the check-in is safe on the phone).
- `drawn`: the result screen (N-03) is on the screen. It does not wait for `gym_checkin_v1`.

30 check-ins, reference profile, no failed run, 9 of the 30 needed the screen put right between runs (see "Harness finding"); the timing of those runs is kept.

|                          | n   | min   | p50   | p95        | max    |
| ------------------------ | --- | ----- | ----- | ---------- | ------ |
| scan to durable          | 30  | 36 ms | 55 ms | **100 ms** | 117 ms |
| scan to result on screen | 30  | 56 ms | 77 ms | **131 ms** | 139 ms |

Budget: p95 under 3 s. Met, by a factor of more than twenty. The number does not depend on the network profile: nothing on the path waits for the network (the background send starts after the record is written).

## Attempt 1, superseded: NF-04 cold start (box 2)

The reference picture was the server-refreshed card, not the kept one, and the phone-clock sample of 31 included the start that filled the reference.

Method: force-stop; open the member's card by its link (`fitlog://gym/<gym>/card`, `am start -W`); time until a screenshot matches a reference of the steady card in its header and in a band around its Check in button (`screen-probe.mjs`, QA-3.cold's method, about 0.8 s of the harness number is tooling). The card is the copy kept on the phone: a first start fills it, and the reference run showed the Check in button before the picture was taken. The same starts are also read on the phone's own clock from the start-up trace (`FLTRACE gym-card-committed`, the Check in button committed, from the activity manager's launch line).

| profile   | measure                         | n   | p50     | p95         | max     | failures |
| --------- | ------------------------------- | --- | ------- | ----------- | ------- | -------- |
| reference | card drawn, harness screenshot  | 30  | 7751 ms | **8067 ms** | 8178 ms | 0        |
| reference | Check in committed, phone clock | 31  | 5139 ms | **6134 ms** | 6164 ms | 0        |
| direct    | card drawn, harness screenshot  | 30  | 5479 ms | **5830 ms** | 5834 ms | 0        |
| direct    | Check in committed, phone clock | 31  | 3686 ms | **4004 ms** | 4005 ms | 0        |

Budget: p95 under 3.5 s. **Missed on every measure.** Closest is the phone's own clock on the direct profile: 4.0 s at p95.

Attempt 1's account of where the time went (the shell waiting for the gym access answer) was **wrong**: see "Corrected cause" above. Its decision request is replaced by the one in the attempt 2 handoff.

## Harness finding (not an app fault)

After a few check-ins the gym card is left scrolled past its Check in button when the member returns from the result screen (`phone/debug-stuck/g19-stuck-run-6-attempt-2.png`); opening the card's own link again does not reset a screen that is already open. The timing step stops the app and opens the card again when that happens, and says so in the result (`recovered`). The stuck screens are kept as `g19-stuck-run-*.png` in `phone/final-checkins/`.

## Failed and discarded runs, all kept

- `phone/final-reference/G19T`: the first full try. The cold-start reference was a "Loading your workspace" frame (host load had risen), and only 5 check-ins were timed because the card was scrolled. Not used for any number above. G19A and G19B in the same folder passed and are the evidence for the two journeys.
- `phone/final-direct/G19T`: its cold-start half (30 starts, 0 failures) is used above; its check-in half stopped at 5 samples for the same scroll reason and is not used.
- `phone/final-reference-2/G19T`: its cold-start half is used above; its check-in half had the same scroll problem and is not used.
- Three earlier trial runs (3 starts each) were made to debug the harness and are not kept.
