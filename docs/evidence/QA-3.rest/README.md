# QA-3.rest evidence: what QA-3 left, attempt 1 (19 Dec 2026)

**Status: partial.** Everything that needs only the disposable replay is done and passes. **Every check that needs the reference phone
(OnePlus CPH2381, adb `f24d6dbc`) is not run**: at the start of the device session the phone was asleep behind a six-digit PIN lock screen
(`mDreamingLockscreen=true`, `isKeyguardShowing=true`, the PIN pad `oplusos_kgd_security_pin_six_view` shown after a swipe). An agent does not
guess or change a lock, so the session stopped there ("if the phone isn't ready, checkpoint and report; no fallback"). The phone was polled
again three times over the rest of the session, still locked. Nothing was installed, no setting was changed (stay-awake read as 0 and left at 0),
the lock directory `/private/tmp/fitlog-phone.lock` was taken once for the check and removed by its owner.
A checkpoint (`docs/plan/runs/QA-3.rest/checkpoint.md`) says where to resume.

Replay: `fitlog_qa3rest_replay`, ports 632xx (API 63221), made by `tools/replay.mjs` (journey `stack.mjs`, Storage left on). The shared 55321
stack was never used. Results are in `replay/` (each file starts with the replay URL, time and commit).

## Scenario table

| Scenario / check | Result | Evidence |
| --- | --- | --- |
| AC15, replay part: edits after use leave the session, its sets and the exercise version unchanged | **pass** (6 checks) | `replay/verify-snapshots.txt` (`scripts/backend/verify-snapshots.mjs`, unchanged) |
| AC15, phone part (edit an exercise and a food after use, session detail and diary keep the old values) | **not run** (phone locked) | no screen change was made; flows not written |
| AC16 time zone, replay part: every stored instant, start-local date and zone unchanged after two zone changes; a later row takes the new zone; another member untouched | **pass** (7 checks) | `replay/verify-timezone.txt`, new suite `scripts/backend/verify-timezone.mjs`; mutants m1 to m5 all caught, restored run passes: `replay/timezone-mutations.txt` (`tools/tz-mutate.sh`). `replay/verify-ac16-sql.txt`: the AC16 SQL fixture check passes on this replay |
| AC16 time zone, phone part | **not run** (phone locked; also not yet established whether `adb` can change the time zone without root) | |
| AC30 export, replay part: worker builds the bundle inside the 24 h deadline (deadline asserted at 24 h from the request, on the test clock), only the member's rows, none of another member's, 48 h link expiry | **pass** (13 checks) | `replay/verify-account.txt` (existing suite, unchanged); deadline and no other member's ids also asserted in the crash suite |
| AC30 erasure, replay part: 6-step order, tombstone before `erased_at`, nothing left, other members untouched, restore does not resurrect | **pass** (11 checks) | `replay/verify-erasure.txt` (existing suite, unchanged) |
| AC30 export and erasure, phone part (Settings request, download on the phone, refused and signed-out state) | **not run** (phone locked) | |
| AC32 worker crash, replay: `kill -9` of a real worker process in the middle of an export job (claimed), after the bundle is built, and of an erasure job at the object step, at the last step, and between appending the tombstone and confirming it; restarted each time; each job completes once (one bundle, one notice, one tombstone, one erase), a live lease keeps a job from a second worker, a set replayed under one operation id is stored once while the worker is down, the member's own read says "running" / the deletion reads in progress meanwhile, another member's rows untouched | **pass** (4 checks) | `replay/verify-worker-crash.txt`; suite `scripts/backend/verify-worker-crash.mjs`, process `scripts/backend/account-worker-cli.mjs`; mutants A, B, C all caught for their own assertion: `replay/worker-crash-mutations.txt` (`tools/crash-mutate.sh`) |
| AC32 worker crash, phone part (set logged on the phone while the worker is down, accurate state on screen) | **not run** (phone locked) | the replay half of "a set logged while the worker was down syncs once" is in the crash suite |
| AC29 on two devices, server rules | **pass** (15 checks, existing suite, unchanged): two devices' new sets merge; a same-set edit on a changed set is a conflict; a stale finish conflicts and the reviewed correction applies; replay of A's commit by B writes nothing; a queue never crosses accounts | `replay/verify-set-merge.txt` |
| AC29 on two devices, the phone and a second client both offline, explicit conflict with review choices, each choice's end state | **not run** (phone locked; no second-client script exists yet that drives the app's own conflict review) | |
| Reduce Motion (animation scales 0) | **not run** (phone locked) | QA-3's jest Reduce Motion audits stand; not re-claimed |
| AC31 denied permissions and push off | **not run** (phone locked) | |
| Daylight contrast from phone captures | **not run** (phone locked) | |
| New-password keyboard (recovery link, normal and 200% text) | **not run** (phone locked) | QA-3's jest screen tests stand |
| TalkBack | **not run** (phone locked). The owner's yes (19 Dec, in this goal's task) allows switching it on for the run and restoring it; nothing was switched | to be done with the other phone items |
| Cold start, direct versus the 300 ms proxy | **not measured** (phone locked). Harness support is ready and tested: `pnpm journeys ... --only CS --network direct` runs the app straight against the replay with no proxy (`scripts/journeys/run.mjs`, `device.mjs`, tests in `run.test.mjs`, `device.test.mjs`) | see "Cold start" below |

## Cold start: what is known without the phone

Not a measurement and not a claim that a box is met. From QA-3's proxy log (`docs/evidence/QA-3/runs/run16-kbcs/.../CS/proxy-log.json`, 30 cold
starts): in every start all of the app's requests (account status, profile, consent, the twelve table pulls) were answered within about 2.4 s
of the first request, and then the app made **no request at all** for the roughly 19 s until Today was seen. The member's data is tiny
(0 foods, 20 exercises, no programme). So the wait after 2.4 s is not waiting on the network and is not data volume; it points at the app (work on
the JS thread or a client-side wait), not at the 300 ms proxy, whose cost would show as requests arriving late, not as 19 s of silence. This
is a lead only: a direct and a proxied run on the phone (`--network direct` against `--network reference`, n of 30 each) decide it, and a trace
is needed to find what the app waits on. The `OnboardingGate` deadline timer (`SERVER_WAIT_MS`) cannot fire while the JS thread is busy, which
would also explain "Checking your account" outlasting its 10 s bound.

## Tools

- `tools/replay.mjs`: create, start (Storage on), keys, stop for `fitlog_qa3rest_replay`.
- `tools/phone-run.sh`: QA-3's phone wrapper with this goal's own lock owner id and replay; not used (phone locked).
- `tools/tz-mutate.sh`, `tools/crash-mutate.sh`: the mutation checks above (replay-only; each restores what it changed).
