# QA-3.rest evidence: what QA-3 left, attempt 2 (19 to 20 Dec 2026)

**Status: all four boxes met on the evidence below, with the limits stated.** Replay halves pass with mutants caught (the live-lease guard included). On the phone (OnePlus CPH2381,
adb `f24d6dbc`, Android 14) the phone halves of AC15, AC30, AC32 and AC29 (both choices) were written as journeys and pass, as do Reduce
Motion (with a steady-screen check), AC31 (denial, then a set and a meal still logged), daylight contrast (sign-in screens, five main
screens and the live logger; control edges under 3:1 are an accepted finding), the recovery-link keyboard at 100% and 200% text (an operator-made link is refused by design), and the time zone journeys. **TalkBack is not done:** owner decision
20 Dec 2026, "skip the TalkBack feature" (an accepted finding, not a Pass, not carried to QA-4). Cold start is measured n=30 direct and with the proxy on the build before the splash and its
cause settled; the app-side 3.5 s budget is QA-3.cold's. **One new finding:** on the merged build the cold-start probe (a screenshot-size test) fires on the splash at 1.7 s (see Cold start).

Replay: `fitlog_qa3rest_replay`, ports 632xx (API 63221), made by `tools/replay.mjs`. The shared 55321 stack was never used. Results
are in `replay/` (each file starts with the replay URL, time and commit). Phone results are in `phone/<run>/`: `summary.json`,
`junit.xml`, per-journey `actions.json`, screenshots, `device-settings.log` (every setting read before and read back after), and
`run.log`. Build: `build-apk.mjs`, `dirty: false`. Runs `e1` to `e9` used clean builds of `3a472a9e` (before main's DS-6 assets were merged); the final runs
`f*` and `g*` used clean builds of `676194c9` (the merge included): normal sha256 `2be15357...`, 200% text `2748548e...`. Later commits only change
scripts, flows, docs and evidence (flows and the runner are not in the APK).

The device settings the runs changed (Remove animations, TalkBack in the early runs, system time zone, stay-awake) were each read back as before:
`restored ... (saved ...)` lines in every `phone/*/device-settings.log` (and `run.log`), the app was uninstalled and the phone lock released.

Two `device-settings.log` files (`f6-a11y`, `g1-reduce-motion`) show `MISMATCH secure accessibility_enabled` (saved 1 now 0, or saved 0 now 1). That key
reads 1 while a uiautomator driver process of the wrapper is alive and is not a setting a run changed: the live read after the last run was
`accessibility_enabled 0`, `enabled_accessibility_services` empty, the three animation scales 1.0, zone Asia/Kolkata, stay-awake 0, no journeys app installed, lock absent.

## Scenario table

| Scenario / check | Result | Evidence |
| --- | --- | --- |
| AC15, replay part: edits after use leave the session, its sets and the exercise version unchanged | **pass** (6 checks) | `replay/verify-snapshots.txt` (`scripts/backend/verify-snapshots.mjs`, unchanged) |
| AC15, phone part: the member edits a custom exercise (renamed) and a custom food (120 to 200 kcal) after use; the old workout's detail still shows the exercise as it was and its set (10 x 30 kg), the diary still shows the meal at 120 kcal | **pass** (journey `SN`, 4 flows; the server check reads version 2 saved for both, the workout still holding exercise version 1 and its name, the meal 120 kcal from food version 1). The "Saved as version 2" notice is shown briefly and was not on the screen when looked for; the flow checks the food reads 200 kcal in the search instead | `phone/f4-AC15/` |
| AC16 time zone, replay part: every stored instant, start-local date and zone unchanged after two zone changes; a later row takes the new zone; another member untouched | **pass** (7 checks) | `replay/verify-timezone.txt`, new suite `scripts/backend/verify-timezone.mjs`; mutants m1 to m5 all caught, restored run passes: `replay/timezone-mutations.txt` (`tools/tz-mutate.sh`). `replay/verify-ac16-sql.txt`: the AC16 SQL fixture check passes on this replay |
| AC16 time zone, phone part: the phone set to Pacific/Kiritimati (UTC+14) through the shell (`service call alarm 3`, restored to Asia/Kolkata), then the member journeys MST (previous workout, volume, e1RM, a past workout edited), MSG (goals, weight edit and delete, unit change to lb) and MSF (diary) | **pass** for MST (4 flows), MSF (1 flow) and MSG (3 flows). MSG first FAILED at `ms-g-3-units` in `e4-timezone`: the flow waited for "Save preferences", which is below the fold when the phone zone differs (the app showed the longer "Use this phone's time zone (Pacific/Kiritimati)" button and kept the account zone Asia/Kolkata). The flow was fixed to wait for the weight chips; MSG then passes in the shifted zone (`e7`) and in the normal zone (`e8`) | `phone/e4-timezone/` (the failure, kept), `phone/e7-timezone-msg/`, `phone/e8-msg-normal-zone/`; rerun on the final build: MST, MSG and MSF pass in the shifted zone (`phone/f10-timezone/`) and MSG in the normal zone (`phone/f11-msg-normal-zone/`); the runner also reads the account afterwards (stored instants, weight unit) |
| AC30 export, replay part: worker builds the bundle inside the 24 h deadline (deadline asserted at 24 h from the request, on the test clock), only the member's rows, none of another member's, 48 h link expiry | **pass** (13 checks) | `replay/verify-account.txt` (existing suite, unchanged); deadline and no other member's ids also asserted in the crash suite |
| AC30 erasure, replay part: 6-step order, tombstone before `erased_at`, nothing left, other members untouched, restore does not resurrect | **pass** (11 checks) | `replay/verify-erasure.txt` (existing suite, unchanged) |
| AC30 export and erasure, phone part: Settings > Data and privacy > Request export; the export waits while the worker is down; ready row, its files and rows, "Save a copy" hands `fitlog-export-<date>.zip` to the share sheet; Delete account (type DELETE, password), the receipt, signed out on every device, the old password refused | **pass** (journey `WK`, 5 flows). Worker steps: exactly one export bundle; after the erasure no profile, auth user or set of the member is left and exactly one tombstone. Not on a screen: the 24 h deadline on the test clock and the no-double-erase rule (`replay/verify-account.txt`, `verify-erasure.txt`, `verify-worker-crash.txt`) | `phone/f1-workers-AC30-AC32/` (`g4` is the rerun on the final scripts) |
| AC32 worker crash, replay: `kill -9` of a real worker process in the middle of an export job (claimed), after the bundle is built, and of an erasure job at the object step, at the last step, and between appending the tombstone and confirming it; restarted each time; each job completes once (one bundle, one notice, one tombstone, one erase), a live lease keeps a job from a second worker, a set replayed under one operation id is stored once while the worker is down, the member's own read says "running" / the deletion reads in progress meanwhile, another member's rows untouched | **pass** (4 checks) | `replay/verify-worker-crash.txt`; suite `scripts/backend/verify-worker-crash.mjs`, process `scripts/backend/account-worker-cli.mjs`; mutants A, B, C all caught for their own assertion: `replay/worker-crash-mutations.txt` (`tools/crash-mutate.sh`) |
| AC32 worker crash, phone part: the worker is down while the phone logs a set (it reaches the account once); a real worker process is killed with `kill -9` in the middle of the export job (held at `claimed`, job `running`) and of the erasure job (held at `erase:objects`), then started again | **pass** (journey `WK`): each job was claimed twice (attempts 2) and completed once; the set arrived once (count 1, and still 1 two seconds later); the screens show "Preparing" then "Ready", and the signed-out receipt. Events per step are in `actions.json` > `modules` | `phone/f1-workers-AC30-AC32/` |
| AC29 on two devices, server rules | **pass** (15 checks, existing suite, unchanged): two devices' new sets merge; a same-set edit on a changed set is a conflict; a stale finish conflicts and the reviewed correction applies; replay of A's commit by B writes nothing; a queue never crosses accounts | `replay/verify-set-merge.txt` |
| AC29 on two devices on the phone: the phone, offline (fault proxy), removes the strongest set (5 x 100) of an old workout; a second client (the same member, a node script on the replay's own login and `apply_operation_v1`) changes the same set to 6 x 100 meanwhile; the phone reconnects; the Sync centre says "This changed on another device" and offers Keep server and Apply as correction | **pass for both choices**: Keep server leaves the second client's 6 x 100 live (journey `CK`); Apply as correction deletes that set, kept as history (journey `CC`); in both the 10 x 50, the other two workouts and the draft are untouched. Not on a screen: the second device's own conflict (`replay/verify-set-merge.txt`), new sets from two devices (merge by design, same file) and queues never crossing accounts (journey `SW`, QA-3) | `phone/f2-AC29-keep-server/` and `phone/g3-AC29-keep-server/` (Keep server), `phone/g2-AC29-correction/` (Apply as correction) (`f3` failed once at a missed Save tap in `ac29-2`: kept below as a flow fault, fixed) |
| Reduce Motion (the three animation scales at 0) | **pass**: tour of every tab, Settings and a set; each of Settings, Today, Food and Progress captured twice 1.5 s apart must match (a looping element fails; tolerance 0.05% of sampled pixels); AC01 chest day passes with the scales read back as 0.0 | `phone/g1-reduce-motion/` (earlier build: `phone/e1-reduce-motion/`; `f5` did not start: the Settings switch tap was missed twice, a retry loop was added) |
| AC31 denied permissions and push off | **pass**: primer, system prompt answered "Don't allow", "Reminders are off"; then a set (5 x 60) and a 400 kcal meal are still logged, each once (server check). The only runtime permission is notifications; no photo or camera prompt exists | `phone/f6-a11y/PERM/` (earlier build: `e2-a11y/PERM`) |
| Daylight contrast from light-theme phone captures | **pass for text**: 8 screens, lowest text 5.04:1 (Settings, live logger), none under AA (Welcome 5.72, Log in 5.72, Today 5.32, Train 5.32, Food 5.32, Progress 5.32). The live logger is read through Maestro's hierarchy (the phone's view-tree dump never idles on it): 27 text pieces, lowest 5.04:1. **Non-text contrast (WCAG 1.4.11, 3:1): accepted finding**: control edges are under 3:1 on every screen but the outlined buttons and fields (the lime "Get started" and "Log set" 1.16 to 1.17:1, tonal chips 1.14:1, row cards 1.08:1; outlined buttons 3.82:1); every label inside passes AA. Table in `docs/evidence/a11y-audit.md`. Not measured: direct sunlight | `phone/f6-a11y/CT/`, rerun with control edges `phone/h2-operator-link-contrast/CT/`, logger `phone/h1-logger-contrast/CL/` |
| New-password keyboard through a recovery link, normal and 200% text | **pass** both; the new password signs in. The link is the replay's reset mail (the app's own PKCE request). **An operator-made link (admin `generate_link`) is refused by design**: journey `RL` opens its implicit-flow redirect in the app and the app stays on Welcome, no new-password screen (`auth-callback.ts` accepts only `?code=` of a reset this device started, QA-1 F-1). So the keyboard check through an admin link cannot be done; this is the reason, not a gap in the run | `phone/f6-a11y/RC/`, `phone/f7-recovery-200/RC/`, `phone/h2-operator-link-contrast/RL/` |
| TalkBack | **Accepted finding: not done, owner decision 20 Dec 2026, "skip the TalkBack feature"** (not a Pass, not carried to QA-4). Noted evidence only, from before the decision: the five tabs were opened by double tap on named controls, every control had a name in the view tree, TalkBack was turned off and read back as before. The jest screen-reader audits (roles, names, targets) stand. After the decision the TalkBack steps were removed from the repository (only `tools/talkback-off.mjs`, the switch-off, remains) | `phone/f6-a11y/TB/` (earlier smoke) |
| Cold start, reference profile (1024/256 kbps, 300 ms RTT), n=30 | Build `3a472a9e`: Today usable p50 4.54 s, p95 4.69 s, max 4.72 s, 0 failures (the 3.5 s app budget is QA-3.cold's). Build `676194c9` (DS-6 splash merged): the probe reads p50 1.69 s, p95 1.81 s, but at that moment the screenshot still shows the splash and a spinner (see Cold start): **not a valid usable time** | `phone/e5-cold-start-reference/`, `phone/f8-cold-reference/` |
| Cold start, direct (no proxy), n=30 | Build `3a472a9e`: p50 3.91 s, p95 4.26 s, max 4.56 s, 0 failures. Build `676194c9`: screenshot-size probe p50 1.70 s, p95 1.82 s: **invalid**, it fires on the splash (see Cold start) | `phone/e6-cold-start-direct/`, `phone/f9-cold-direct/` |
| First tab tap after launch registers | not measured on its own; every journey flow launches, waits for the tab bar and taps a tab first, and none lost a tap in the runs above | indirect only |

## Cold start

**New finding on the merged build (20 Dec).** On `676194c9` (main's DS-6 splash merged) the probe fires at p50 1.69 s
(reference) and 1.70 s (direct), against 4.54 s and 3.91 s on `3a472a9e`. Those two new figures (f8, f9) are **not valid cold starts**. The
probe is a screenshot-size test (`bytes >= DRAWN_MIN_BYTES`, 100,000, in `scripts/journeys/run.mjs`), not a view-tree test. The first-run
frame `phone/f8-cold-reference/CS/cold-start-first-run-1.png` is the DS-6 splash mark with its spinner at 1.7 s and 105,811 bytes, so the
splash alone passes the size test. On the old build the frames before the screen drew were blank spinner frames of 28-47 KB (e5 trace:
28,924, 46,809, 29,485 bytes) and the drawn Today was 170,381 bytes at 4.59 s. A probe that is not fooled by the splash (the tab bar in the
view tree and a frame that is not the splash) and the 3.5 s budget are QA-3.cold's. The n=30 numbers below are the valid measurement (build before the splash change), with their cause.

**Method.** The signed-in journeys release build is force-stopped and started 30 times per profile (`CS` journey, `scripts/journeys/cold-start.mjs`).
"Today usable" is the first screenshot of at least 100,000 bytes (the old build's blank spinner frames are 28-47 KB, a drawn Today over 170 KB),
timed from the start command; the probe takes a screenshot about every 0.4 s, so a value is good to about 0.4 s. It is a size test, not a
view-tree test, and it is only valid on a build without the splash (see the finding above). Reference profile: the fault proxy shapes the traffic to 1024/256 kbps, 300 ms RTT; direct: no proxy.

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
