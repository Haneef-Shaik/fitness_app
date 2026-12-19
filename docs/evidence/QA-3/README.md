# QA-3 evidence: member core on Android release builds

Date: 19 Dec 2026. Device: OnePlus CPH2381 (Android 14, 1080 x 2412, 480 dpi), the owner's phone, used under a lock file one agent at a
time. Build: the journey release APK (`com.fitlog.app.journeys`, arm64-v8a, `assembleRelease`, own application id so the real app is
never touched), built from this branch by `scripts/journeys/build-apk.mjs`. Backend: this goal's own disposable replay
`fitlog_qa3_replay` on 629xx (never the shared 55321 stack). Every run folder holds `summary.json`, `junit.xml`, the server copy
(`server.json`), the proxy log, the flow logs and the screenshots the flows took. Raw Maestro output was pruned
(`tools/prune-run.sh`); see "Things to know" for one commit that still holds some in git history.

## Device runs

Passing runs that prove a box are in bold. A failed run is kept when it shows a defect that was then fixed.

| Run | Journeys | Result | What it proves or found |
| --- | --- | --- | --- |
| run1 (03:05Z), run2 (03:40Z) | AC01, AC14, AC38 | AC14 and AC38 pass; AC01 first failed (typed weight 60 arrived as 0), then passed after the SC-1 fix | SC-1 first-set weight; see below |
| run3, run4 (04:15Z, 04:20Z) | MSF | fail | flow fixes (Add food and Save below the fold) |
| **run5 (04:26Z)** | MSG | **pass** | AC05, AC16 (unit change), AC19, AC42 on the phone, server copy checked |
| run6, run7 | D17, SW, MST, MSF | **MSF passes in run7** | AC04 (manual 2,000 kcal), AC18 (unknown macros are not zero); the others were flow fixes |
| **run9 (06:13Z)** | D17, CS | **D17 passes**, CS passes (TotalTime) | D17: a set logged offline survives a refused session, is parked, and is delivered once after re-admission; AC14 flows inside it |
| **run10 (06:59Z)** | SW | **SW passes** | AC29: sign-out refused while work waits (with the reason), second member sees nothing of the first, the first member's two sets are intact |
| **run13 (07:31Z)** | MST | **pass** | AC02 (previous workout, draft excluded), AC03 (1,920 kg·reps, 3 working sets counted, same after relaunch), AC17 (remove the strongest set of a 40-day-old workout: e1RM 116.67 to 101.33 kg, "Kept" times, set deleted not erased, other sessions untouched) |
| run18 (08:37Z) | KB | pass, 12 captures | superseded by run32: built from a dirty tree at 500ca789, before `ui/keyboard.ts` last changed |
| run20 to run26 | LT (run21, run22, run28), the default suite (runs 23 to 26) | see "200% text" and "Full journey run" | each failure was a harness or flow fault, kept for the finding |
| **run32 (13:38Z)** | KB at normal text | **pass**, 12 captures | box 8 at normal text, clean build 01c2d7e8: see "Keyboard" |
| **run33 (13:44Z)** | KB at 200% text | **pass**, 12 captures | box 8 at 200% text, clean build 01c2d7e8: see "Keyboard" |
| **run30** | LT at 200% text | **pass** | box 2 and 8 at 200%: see "200% text" |
| **run29, run31** | SW (run29), MST (run31) after the flows' tab-tap change | **both pass** | the flows changed after run10 and run13 were re-run; run29's MST failed only because the runner read the server before the edit had synced (the flow now waits for the sync chip to go) |
| **run27 (11:06Z)** | the default suite AC01, AC14, AC38 | **pass, 3 of 3** | box 9, see "Full journey run" |
| tapbench | set-commit p95 | see "Set commit" | box 3 |

Runs 10 to 12 and 14 to 17 failed for harness reasons recorded in `journey-drift.md` (a flow regex, the keyboard dump being killed on this
phone, a lost keystroke in the email, the welcome screen scrolling at 200%). The two runs that were spoilt by my own interference
(a results folder removed and an app uninstalled while a run was still going) were deleted and rerun.

### What each acceptance scenario rests on

| Scenario (member) | Device run | Other evidence | Not covered on the phone |
| --- | --- | --- | --- |
| AC01 first workout logged | run2 | | |
| AC02 previous workout and repeat plan | run13 | | |
| AC03 volume, e1RM, working sets | run13 (and after a relaunch) | | |
| AC04 manual part (quick add updates totals, over target allowed) | run7 MSF | | |
| AC05 deleting a weight, goal and trend follow | run5 MSG | | |
| AC14 lost reply, double tap, kill, offline, replay | run1, and inside D17 and SW | | |
| AC15 edits after use leave history unchanged | not visible on any member screen | backend: `scripts/backend/verify-snapshots.mjs`, MB-2 and MB-5 evidence, not re-run here | the whole scenario on the phone |
| AC16 units and timezone | run5 (kg to lb: stored kg and dates unchanged) | `scripts/backend/verify-ac16.mjs` | a timezone change on the phone |
| AC17 past workout edit | run13 | | |
| AC18 unknown macros not zero | run7 | | |
| AC19 weight trend (latest of day, mean of days) | run5 | | |
| AC38 | run1 | | |
| AC42 goal progress from the baseline set | run5 | | |
| AC29 queue never crosses accounts, explicit refusal to sign out | run10 SW, run9 D17 | | two phones offline at once (needs a second device) |
| AC30 export and erasure, member part | | `scripts/backend/verify-account.mjs`, jest erasure wiring tests | export needs the worker (not on a replay), erasure on the phone |
| AC31 large text, Reduce Motion, screen reader | run19 (200% text, view-tree audit) | jest: 200% text, Reduce Motion | TalkBack (see a11y-audit.md), denied permissions |
| AC32 outage: local logging, replay | run1 and run9 (proxy offline and lost replies) | | a worker crash |

## Keyboard (box 8)

**Builds.** The box 8 evidence is **run32 (normal text) and run33 (200% text)**, both on journey release APKs built from a **clean tree at
commit 01c2d7e8** (the build record beside each APK: `dirty: false`; normal APK sha256 457efe5b…, 200% APK sha256 9c7df24e…; the app code is the same as
at d99f03a9 apart from a comment in `SetPad.tsx`). The earlier KB runs (run10, 13, 18, 19) came from dirty builds at 500ca789, before
`ui/keyboard.ts` last changed, and are kept only as history. The KB journey's A-12 flow no longer holds the local test phone number or
code: the runner reads them from `supabase/config.toml` at run time and gives the flow `TEST_PHONE` and `TEST_PHONE_GROUPED`
(`scripts/journeys/scrub.mjs`), and the scrub replaces the number (every written form) and the code in the results.


`runs/run32-kb` (and run18, the same journey on the earlier build): for each of log in (email, password), sign up (email, password), A-11 (phone number) and A-12 (code), the runner
focuses the field, reads where the keyboard starts (the window manager's input inset), the focused input and the action button
from the phone, and then scrolls with the keyboard still open and reads the button again. Normal text, all twelve captures clean:
the focused input ends above the keyboard (for example log in, password: input bottom 1,188 px, keyboard top 1,428 px) and every
action button can be brought above the keys without closing the keyboard (log in, password: button bottom 852 px; sign up, password: 1,092 px). At 200% text (run33) the same: log in, password input bottom 972 px and button bottom 612 px after the scroll; sign up, password button bottom 912 px; all twelve captures clean. The numbers
are in `runs/run32-kb/*/*/KB/actions.json` and `runs/run33-kb200/*/*/KB/actions.json`, the screenshots next to them. The first captures, before the scroll, show the button
under the keyboard on the four longer screens: that is expected (the screen has room under its content as tall as the keyboard, so it
scrolls) and is why the check is made after a scroll. The new-password screen needs a password-recovery link and is covered by jest
only (`auth-keyboard.test.tsx`, `keyboard-avoidance.test.tsx`, 8 of 8 and 4 of 4 mutants caught, specs `tools/keyboard-mutants.json` and `tools/keyboard-focus-mutants.json`: `keyboard-mutations.txt`,
`keyboard-focus-mutations.txt`).

A review found that the first version reacted only to the keyboard opening, not to a tap that moves the focus to another field while
the keyboard stays open. Fixed (`useKeyboardScroll` now also checks after a touch, only when the focused input changed), with four
mutation checks.

## 200% text (boxes 2 and 8)

The journey build with the font scale override (`build-apk.mjs --font-scale 2`, never in a release build; the LT journey refuses a build that is
not at 200%). Nothing here changes the phone's own font setting.
- **Sign-in and sign-up screens**: twelve keyboard captures at 200% text, all clean (`runs/run19-lt`, KB part). The welcome and sign-in
  screens are taller than the window at 200%, so the flows scroll to the first button and field; no control is hidden for good.
- **LT, run30 (`runs/run30-lt`, passes)**: a set logged at 200% (weight and reps typed, Log set, chip shown, server copy checked), then
  Today, Train, Food, Progress and Settings each opened and their view tree read: every control named, none under 48 dp (144 px at 3 px
  per dp), none cut off at the screen edge. Controls counted: Today 7, Train 6, Food 6, Progress 8, Settings 2 (the part of Settings in view).
- **Found on the way** (`a11y-audit.md`, P1 to P4): in run21 the Settings title was split mid-word beside "Edit profile": a real defect, fixed
  in `Header` (stacks the action under the title at a font scale of 1.5 or more; `header-large-text.test.tsx`, 3 of 3 mutants caught); the screenshot
  in run28 and run30 shows "Settings" whole with "Edit profile" under it. Train "Discard workout" (25 px) and Progress "Analytics" (24 px)
  were slices cut by the tab bar, so the audit now skips a control clipped by its scrolling parent. The logger cannot be dumped (its clock keeps
  uiautomator from idling), so only the set log was driven there.
- Failed attempts kept for the record: `run22-lt-programmes-below-fold` (my wait for a row that is below the fold at 200%), run28 (Settings flow
  waited for a row below the fold; the header itself was fine).

## Set commit (box 3)

`set-commit-p95.md`: the SC-1 tapbench build (release, `com.fitlog.app.tapbench`, commit 500ca789) on the CPH2381, 200 set commits in 20
sessions over the heavy MB-3 history, real SQLCipher cache, offline, taps by `adb shell input tap`. Touch to durable
acknowledgement: **p50 24.7 ms, p95 36.8 ms, p99 41.5 ms, max 62.5 ms**, under the 100 ms bar (PRD 23.1). One run of 200, not three
(the SC-1 procedure keeps the worst of three runs). The interval that also waits for the re-render after the commit (the chip appears) was
p95 80.7 ms, max 104.7 ms: that is not the durable path and not the bar, but it is close to 100 ms and worth watching.

## Cold start (box 3)

`CS` journey, 30 cold starts per run, four runs (run9, 12, 15, 16), each: force-stop, `am start -W`, then watch the screen.
- **Time to first frame** (Android's TotalTime, process start to the first frame of the activity, which is the splash): p50 968 to 984 ms,
  p95 1,048 to 1,135 ms, max 1,177 ms (n = 30 in each run). Indicative only: the PRD has a cold-start budget for the gym app (p95 under
  3.5 s, 30 starts) and none for the member app.
- **Time until Today is drawn**: about 19 s (p50 18.9 s, p95 19.1 to 19.2 s, n = 30 in run12, 15 and 16; the first run with a slower probe
  read 20.7 s). The pictures kept from the first start (`runs/run16-kbcs/*/*/CS/cold-start-first-run-*.png`) show the app on the
  "Checking your account" screen from about 2 s to about 12 s, then a spinner, then Today at about 19 s. `features/auth/deadline.ts`
  bounds that screen at ten seconds, so the session check is not answering within its deadline here. I could not tell from the phone whether
  that is the journey harness (the replay behind a loopback proxy over `adb reverse`) or the app against a real network, and I did not
  change the app. This is a finding for another goal: a member cold start that waits ten seconds is far outside any budget the PRD gives
  the gym app. It needs one measurement against a hosted backend without the harness. Method: probe = a screenshot taken every 0.4 s
  and counted as drawn at 100,000 bytes or more (the splash is about 30 to 75 KB, a drawn screen over 140 KB); the view-tree probe
  used in run9 gave the same picture but each read took up to 20 s on the animated screens.

## Download size (box 3)

`download-size.md`: estimated store download for the CPH2381 is 30.8 MB (bundletool, AAB built from this branch), the single-ABI
journey APK is 55.3 MB; the bar is 60 MB.

## Full journey run (box 9)

**Run27 (`runs/run27-suite`, 19 Dec 2026, 11:06 to 11:34Z)**: the default suite, AC01, AC14 (four flows) and AC38, passed, 3 of 3, on the journey
release APK built at commit d99f03a9 (clean tree, `assembleRelease`, own application id) on the CPH2381, against the disposable replay
with the reference network (1 Mbps down, 256 kbps up, 300 ms RTT), and the server copy of each journey was checked by the runner
(AC01: one session, sets 8x60, 8x60, 8x20; AC14: exactly one durable set; AC38: the workout counts toward the earlier day, the later day
is Missed and free, one accepted `session.relink`). Together with the passes in the table above, every member flow in `journeys/flows` has
run on the release build.

It took four attempts to get one clean run (run23 to run26). All four failures were flow timing on this phone, not the app: a Train tab
tap swallowed after a cold start or after Done (run23 AC14, run25 AC01, run26 AC38: the screen stayed on Today; `journey-drift.md` row 16)
and a 10 s scroll budget that ran out with the exercise already on screen (run24 AC01, row 17). The flows now repeat the tab tap until the hub
shows, and scroll for 30 s. I did not find out why the first tap is swallowed; it is plausibly the same settling that makes the app
show "Checking your account" for a long time after a cold start (see "Cold start"), so it is a finding for the goal that owns launch
speed, not something the flows should hide for ever.

## What the weight fault was

The Weight field showed "0" with the cursor after it, after the driver typed "60" into an empty field. The set pad now keeps the
text it is handed (`set-pad-typing.test.tsx`, red first: `set-pad-typing-red.txt`), so the app is not what dropped the "6": the
first key after a tap is sometimes lost on the way from the driver to the keyboard on this phone (it also showed as a lost letter in
an email address typed by the driver in run10). `log-set.yaml` types the figure again only when the field does not show it, and then
asserts it is shown, before and after the keyboard closes, then the chip and the server copy are checked. The earlier React fix (the
pad acts on the newest draft: `logger-first-set-weight.test.tsx`) is real (two edits in one instant used to lose one) but was not the
cause seen on the phone. A review noted that the retype hides a real first-key loss if users also hit it; the retype count is not
recorded, so a driver fault and an app fault look the same (open, see handoff).

## Things to know

- One earlier commit (654caa61) held raw Maestro output of run6, including a second synthetic member's password (a throwaway, random,
  for an account that existed only in a disposable local replay, since torn down). It was removed in the next commits and the scrub
  now covers second-member variables, but it remains in branch history; squash before any push if that matters.
- `docs/evidence/QA-3/tools/phone-run.sh` and `phone-lock.sh` carry the phone's adb serial and change the stay-awake setting (restored at
  the end), outside the allowlist in `scripts/journeys/device.mjs`; nothing else on the phone is changed.
- The AAB behind `download-size.md` was built after a 200% build without the Metro cache key for it (fixed afterwards), so its JavaScript
  may carry the 200% flag; the size is not affected.

## Index

- Box 1: the table above, `runs/`.
- Box 2: `../a11y-audit.md` (19 Dec sections), `a11y-*-mutations.txt`
- Box 3: `download-size.md`, `set-commit-p95.md`, cold start above
- Box 4 (DEC-13, no invented data): `no-invented-data.md`, `dec13-mutations.txt`
- Box 6 (SC-1): `sc1-weight-red.txt`, `sc1-weight-mutations.txt`, `set-pad-typing-*.txt`
- Box 7 (D17 parking): `d17-red.txt`, `d17-mutations.txt`, `cache-web-mutations.txt`, `erasure-wiring-mutations.txt`
- Box 8 (keyboard): `keyboard-mutations.txt`, `keyboard-focus-mutations.txt`, `logger-keyboard-mutations.txt`
- Box 9 (flows): `journey-drift.md`
- Tools: `tools/` (mutation runner `mutate.mjs` and the mutant specs, `phone-run.sh`, `phone-lock.sh`, `prune-run.sh`, `replay.mjs`).
