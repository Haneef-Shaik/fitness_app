# QA-3.rest evidence: what QA-3 left, attempt 1 (19 to 20 Dec 2026)

**Status: partial (box 1 phone halves in progress).** All replay halves pass with mutants caught. On the phone (OnePlus CPH2381, adb `f24d6dbc`, Android 14) the five
accessibility checks, the time zone journeys and the cold start measurement were run on clean builds of commit `3a472a9e` and pass,
and the cold start is measured and its cause settled (below; the app-side 3.5 s budget is now QA-3.cold's). The phone halves of AC15, AC30, AC32 and AC29 (screens driven on the phone) are **not run**.

Replay: `fitlog_qa3rest_replay`, ports 632xx (API 63221), made by `tools/replay.mjs`. The shared 55321 stack was never used. Results
are in `replay/` (each file starts with the replay URL, time and commit). Phone results are in `phone/<run>/`: `summary.json`,
`junit.xml`, per-journey `actions.json`, screenshots, `device-settings.log` (every setting read before and read back after), and
`run.log`. Build: `build-apk.mjs`, `dirty: false`, commit `3a472a9e` (normal, sha256 `0dda1a60...`; 200% text `d36ea5fa...`). Later commits only
change a flow, docs and evidence (flows are not in the APK).

The device settings the runs changed (Remove animations, TalkBack, system time zone, stay-awake) were each read back as before:
`restored ... (saved ...)` lines in every `phone/*/device-settings.log` (and `run.log`), the app was uninstalled and the phone lock released.

## Scenario table

| Scenario / check | Result | Evidence |
| --- | --- | --- |
| AC15, replay part: edits after use leave the session, its sets and the exercise version unchanged | **pass** (6 checks) | `replay/verify-snapshots.txt` (`scripts/backend/verify-snapshots.mjs`, unchanged) |
| AC15, phone part (edit an exercise and a food after use, session detail and diary keep the old values) | **not run** (no flow written; the screens "Edit exercise" and "Edit food" exist) | replay half above |
| AC16 time zone, replay part: every stored instant, start-local date and zone unchanged after two zone changes; a later row takes the new zone; another member untouched | **pass** (7 checks) | `replay/verify-timezone.txt`, new suite `scripts/backend/verify-timezone.mjs`; mutants m1 to m5 all caught, restored run passes: `replay/timezone-mutations.txt` (`tools/tz-mutate.sh`). `replay/verify-ac16-sql.txt`: the AC16 SQL fixture check passes on this replay |
| AC16 time zone, phone part: the phone set to Pacific/Kiritimati (UTC+14) through the shell (`service call alarm 3`, restored to Asia/Kolkata), then the member journeys MST (previous workout, volume, e1RM, a past workout edited), MSG (goals, weight edit and delete, unit change to lb) and MSF (diary) | **pass** for MST (4 flows), MSF (1 flow) and MSG (3 flows). MSG first FAILED at `ms-g-3-units` in `e4-timezone`: the flow waited for "Save preferences", which is below the fold when the phone zone differs (the app showed the longer "Use this phone's time zone (Pacific/Kiritimati)" button and kept the account zone Asia/Kolkata). The flow was fixed to wait for the weight chips; MSG then passes in the shifted zone (`e7`) and in the normal zone (`e8`) | `phone/e4-timezone/` (the failure, kept), `phone/e7-timezone-msg/`, `phone/e8-msg-normal-zone/`; the runner also reads the account afterwards (stored instants, weight unit) |
| AC30 export, replay part: worker builds the bundle inside the 24 h deadline (deadline asserted at 24 h from the request, on the test clock), only the member's rows, none of another member's, 48 h link expiry | **pass** (13 checks) | `replay/verify-account.txt` (existing suite, unchanged); deadline and no other member's ids also asserted in the crash suite |
| AC30 erasure, replay part: 6-step order, tombstone before `erased_at`, nothing left, other members untouched, restore does not resurrect | **pass** (11 checks) | `replay/verify-erasure.txt` (existing suite, unchanged) |
| AC30 export and erasure, phone part (Settings request, download on the phone, refused and signed-out state) | **not run** | replay halves above |
| AC32 worker crash, replay: `kill -9` of a real worker process in the middle of an export job (claimed), after the bundle is built, and of an erasure job at the object step, at the last step, and between appending the tombstone and confirming it; restarted each time; each job completes once (one bundle, one notice, one tombstone, one erase), a live lease keeps a job from a second worker, a set replayed under one operation id is stored once while the worker is down, the member's own read says "running" / the deletion reads in progress meanwhile, another member's rows untouched | **pass** (4 checks) | `replay/verify-worker-crash.txt`; suite `scripts/backend/verify-worker-crash.mjs`, process `scripts/backend/account-worker-cli.mjs`; mutants A, B, C all caught for their own assertion: `replay/worker-crash-mutations.txt` (`tools/crash-mutate.sh`) |
| AC32 worker crash, phone part (set logged on the phone while the worker is down) | **not run** | the replay half of "a set logged while the worker was down syncs once" is in the crash suite |
| AC29 on two devices, server rules | **pass** (15 checks, existing suite, unchanged): two devices' new sets merge; a same-set edit on a changed set is a conflict; a stale finish conflicts and the reviewed correction applies; replay of A's commit by B writes nothing; a queue never crosses accounts | `replay/verify-set-merge.txt` |
| AC29 on two devices, the phone and a second client both offline, explicit conflict review | **not run** (no second-client script drives the app's own conflict review) |  |
| Reduce Motion (the three animation scales at 0) | **pass**: RM tour (every tab, Settings, a set) and AC01 chest day with the scales read back as 0.0 | `phone/e1-reduce-motion/` |
| AC31 denied permissions and push off | **pass** (primer, system prompt answered "Don't allow", "Reminders are off", app carries on). The only runtime permission is notifications; no photo or camera prompt exists | `phone/e2-a11y/PERM/` (screens `perm-1` to `perm-6`) |
| Daylight contrast from light-theme phone captures | **pass**: 5 screens, lowest text 5.04:1 (Settings), none under AA; not direct sunlight | `phone/e9-contrast-rerun/CT/contrast-*.png`, `CT/actions.json` (rerun on the final harness: the first run, `phone/e2-a11y/CT`, ran while a mutation check had left the contrast step's retry pause and its "kept changing" failure switched off in `run.mjs`; it measured the same numbers, all five screens settled, but the rerun is the evidence); table in `docs/evidence/a11y-audit.md` |
| New-password keyboard through a recovery link, normal and 200% text | **pass** both; the new password signs in. The link is the replay's reset mail (the app's own PKCE request), not an admin-generated link | `phone/e2-a11y/RC/`, `phone/e3-recovery-200/RC/` |
| TalkBack | **pass for operation by double tap** over Today, Train, Food, Progress, Settings, every control named; the spoken text is **not captured** (no log on this phone); TalkBack turned off and the setting read back as before | `phone/e2-a11y/TB/` (`talkback-*.png`, node names in `actions.json`) |
| Cold start, reference profile (1024/256 kbps, 300 ms RTT), n=30 | Today usable p50 4.54 s, p95 4.69 s (the 3.5 s app budget moved to QA-3.cold on 20 Dec). 0 failures of 30. "Checking your account" shows in the early frames and Today was usable in all 30 within 4.72 s (limit 10 s) | `phone/e5-cold-start-reference/CS/actions.json` |
| Cold start, direct (no proxy), n=30 | Today usable p50 3.91 s, p95 4.26 s, max 4.56 s; 0 failures | `phone/e6-cold-start-direct/CS/actions.json` |
| First tab tap after launch registers | not measured on its own; every journey flow launches, waits for the tab bar and taps a tab first, and none lost a tap in the runs above | indirect only |

## Cold start

**Method.** The signed-in journeys release build is force-stopped and started 30 times per profile (`CS` journey, `scripts/journeys/cold-start.mjs`).
"Today usable" is the first view dump in which the tab bar shows "Train", timed from the start command; the probe samples about every 0.4 s, so
a value is good to about 0.4 s. Reference profile: the fault proxy shapes the traffic to 1024/256 kbps, 300 ms RTT; direct: no proxy.

| Profile | n | Today usable p50 | p95 | max | Failures |
| --- | --- | --- | --- | --- | --- |
| Reference | 30 | 4.54 s | 4.69 s | 4.72 s | 0 |
| Direct | 30 | 3.91 s | 4.26 s | 4.56 s | 0 |

**The ~19 s gap QA-3 saw was the harness.** The probe loop was synchronous and starved the in-process fault proxy, which delayed every reply.
Fixed in `scripts/journeys/cold-start.mjs` and `run.mjs` (async probe); `--network direct` separates the proxy from the app.

**What the app did about it (committed, `199e8b88` and earlier).** The account status and the profile are read together; the profile's user
lookup and its read go together; the gym roles and the consent are asked at sign-in so the shell does not wait for a network call before
it shows the tabs (`shell/access-prefetch.ts`). Reference p50 went from about 5.56 s to about 4.4 s on trial builds.

**What is left (for QA-3.cold: budget p95 3.5 s at the reference profile, not met here).** From traces: the first Today render commits about 2.2 s after
the JS bundle loads (module load is about 0.8 s after process start), and about 1 s more passes before the first visible Today frame (the
native tab bar mounting and its first paint). Drawing fewer cards did not help (a staged-render trial changed nothing). The direct figure
(p95 4.26 s) is already above 3.5 s, so this is app start-up cost, not the network. It needs start-up work in the shell (native tabs and
bundle size) or a changed budget. That is QA-3.cold, not a claim that the budget is met.

## Tools

- `tools/replay.mjs`: create, start (Storage on), keys, stop for `fitlog_qa3rest_replay`.
- `tools/phone-run.sh`: the phone wrapper (lock, load gate, screen-lock check, Play Protect watcher, logcat with codes redacted, device settings and their restore, uninstall, release).
- `tools/device-settings.sh`: apply, restore and verify Remove animations, TalkBack and the system zone.
- `tools/double-tap.mjs`, `tools/talkback-off.mjs`: TalkBack driving.
- `tools/tz-mutate.sh`, `tools/crash-mutate.sh`: the mutation checks above (replay-only; each restores what it changed).
