# QA-3 evidence: member core on Android release builds

Date: 19 Dec 2026. Device: OnePlus CPH2381 (Android 14), adb serial taken from the lock script. Build: the journey release APK
(`com.fitlog.app.journeys`, arm64-v8a, `assembleRelease`, own application id so the real app is never touched), built from this
branch by `scripts/journeys/build-apk.mjs`; backend: the goal's own disposable replay `fitlog_qa3_replay` on 629xx (never the
shared 55321 stack).

## Device runs (journey suite, QA-11 harness)

| Run | Build commit | Journeys | Result | Files |
| --- | --- | --- | --- | --- |
| run1, 03:05Z | 799ffae3 | AC01, AC14 (4 flows), AC38 | AC14 pass, AC38 pass, AC01 FAIL: the typed first-set weight "60" arrived as "0" | `runs/run1-0305Z/` (summary.json, junit.xml) |
| run2, 03:40Z | 4657714b | AC01 (flow with an assert-after-type) | AC01 pass: 3 sets 8x60, 8x60, 8x20 on the server, session completed, reloaded | `runs/run2-0340Z/` |

Earlier runs of the day (AC01 at 02:38Z and 02:50Z) failed on the same weight and on a layout fault found by them: the live
logger's Weight and Reps fields sat behind the soft keyboard (the shared `Screen` fix covered sign-in only). Fixed in the
shared `useKeyboardScroll` hook, used by `Screen` and the logger frame (`logger-a11y.test.tsx`, `logger-keyboard-mutations.txt`).

## What the weight fault was

The Weight field showed "0" with the cursor after it, after the driver typed "60" into an empty field. The set pad now keeps the
text it is handed (`set-pad-typing.test.tsx`, red first: `set-pad-typing-red.txt`), so the app is not what dropped the "6": the
first key after a tap is sometimes lost on the way from the driver to the keyboard on this phone. `log-set.yaml` types the figure
again only when the field does not show it, and then asserts it is shown, before and after the keyboard closes, then the chip
and the server copy are checked. The earlier React fix (the pad acts on the newest draft: `logger-first-set-weight.test.tsx`)
is real (two edits in one instant used to lose one) but was not the cause seen on the phone.

## Index

- Box 4 (DEC-13, no invented data): `no-invented-data.md`, `dec13-mutations.txt`
- Box 2 (a11y): `../a11y-audit.md`, `a11y-*-mutations.txt`
- Box 6 (SC-1): `sc1-weight-red.txt`, `sc1-weight-mutations.txt`, `set-pad-typing-*.txt`
- Box 7 (D17 parking): `d17-red.txt`, `d17-mutations.txt`, `cache-web-mutations.txt`, `erasure-wiring-mutations.txt`
- Box 8 (keyboard): `keyboard-mutations.txt`, `logger-keyboard-mutations.txt`
- Box 9 (flows): `journey-drift.md`
- Tools: `tools/` (mutation runner `mutate.mjs` and the mutant specs, `phone-run.sh`, `replay.mjs`).

## Download size (box 3, partial)

The journey release APK is 55,291,311 bytes (55.3 MB, one ABI, arm64-v8a, no split by density). It is the same bundle and the
same native code as a store build with only the application id and the loopback network config differing, so 60 MB is not
exceeded by it. It is an APK, not the store download of an AAB, and the store build was not made in this pass: treat it as an
upper bound, not the NF-10 measurement. Set-commit p95 and cold start were not measured in this pass.
