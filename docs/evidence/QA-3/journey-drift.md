# QA-3 box 9: journey flows that had drifted from the screens

Date: 2026-12-19. Standing rule 11 (docs/23 section 9): journeys follow screens. This list was made by reading each flow
(`journeys/flows`) against the screens as they are now, and from the failures recorded by AP-2.relink and MB-1.offline on the
OnePlus CPH2381.

**State.** The fixes below were run on the phone (OnePlus CPH2381, journey release build, replay on 629xx) on 19 Dec 2026:
AC01 passes in run2 (see `README.md`), AC14 (four flows) and AC38 pass in run1. The suite on this phone is AC01, AC14, AC38 only,
so "one full journey run on the release build passes" is met for the journeys that exist; the new journeys (keyboard, D17 and the
member scenarios of box 1) are not written yet.

| # | Flow | Drift | Fix | Verified |
| --- | --- | --- | --- | --- |
| 1 | `common/add-planned-exercise.yaml` | After the first exercise is added, the editor lists it above its "Add exercise" button, so the second exercise ("Dumbbell bench press") is below the fold and `extendedWaitUntil: visible` failed (AC01 on the phone). | The wait is now a `scrollUntilVisible` on the exercise. | Yes: AC01 run2 |
| 2 | `common/sign-in.yaml` | The comment and the keyboard-hiding step were written when the soft keyboard covered the Password field. The shared `Screen` now keeps the input clear of the keyboard (QA-3 box 8). | Comment rewritten. The `hideKeyboard` stays, only so the next tap does not land on the key row. | Yes: all three journeys sign in |
| 3 | `common/sign-in.yaml` | The Google Password Manager "Save password?" sheet can cover Today after a sign-in. | After the sign-in the flow runs `dismiss-system-dialog.yaml`, which now presses Back when the sheet shows (never Save or Never) and waits for Today again. | The sheet did not appear on this phone, so the dismissal itself was not exercised; the step is a no-op when it is absent (runs pass) |
| 4 | `common/log-set.yaml` | It retyped the weight when the chip did not appear, which hid SC-1's lost first-set weight. | First removed (SC-1 fix), then put back in a narrower form after the phone run: the figure is typed again only when the field does not show it, and then asserted before and after the keyboard closes. See README.md for why. | Yes: AC01 run2 |
| 5 | `ac14-1-lost-response.yaml` | Its weight and reps are typed with a retype-if-missing block. | Left as is: the phone showed the driver does drop a first key, so the block is still needed. | Yes: AC14 run1 passes |
| 6 | Runner (`run.mjs`) | The flows had no way to read the keyboard geometry or move an account's status (needed by the keyboard and D17 journeys). | Added the `keyboardCheck` and `account` journey steps, a journey-build text-size override and a port block override (so this goal's runs stay off the shared stack). | `node --test scripts/journeys/*.test.mjs`: 77 pass |

Flows read and found consistent with the screens (labels, routes and order unchanged since they were written): `ac14-2`,
`ac14-3`, `ac14-4`, `ac38-relink`, `open-active-workout`.

New journeys that this goal's boxes need and that are **not yet written** (they need the phone to be authored against):
keyboard check on the five sign-in and sign-up screens; D17 (log offline, account disabled, relaunch, refusal, re-enable,
sets sent exactly once); the member scenarios AC02, AC03, AC05, AC15 to AC19, AC42, the manual meal of AC04, and the
member parts of AC29 to AC32.
