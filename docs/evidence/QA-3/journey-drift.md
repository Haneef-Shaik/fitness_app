# QA-3 box 9: journey flows that had drifted from the screens

Date: 2026-12-19. Standing rule 11 (docs/23 section 9): journeys follow screens. This list was made by reading each flow
(`journeys/flows`) against the screens as they are now, and from the failures recorded by AP-2.relink and MB-1.offline on the
OnePlus CPH2381.

**Honest state: the fixes below are made and the runner changes are unit-tested, but no journey was run on the phone in this
pass, because the phone was locked (secure lock screen) for the whole session. Box 9's "one full journey run on the release
build passes" is therefore NOT met.** Re-run order is in the checkpoint.

| # | Flow | Drift | Fix | Verified |
| --- | --- | --- | --- | --- |
| 1 | `common/add-planned-exercise.yaml` | After the first exercise is added, the editor lists it above its "Add exercise" button, so the second exercise ("Dumbbell bench press") is below the fold and `extendedWaitUntil: visible` failed (AC01 on the phone). | The wait is now a `scrollUntilVisible` on the exercise. | Not on the device |
| 2 | `common/sign-in.yaml` | The comment and the keyboard-hiding step were written when the soft keyboard covered the Password field. The shared `Screen` now keeps the input clear of the keyboard (QA-3 box 8). | Comment rewritten. The `hideKeyboard` stays, only so the next tap does not land on the key row. | Not on the device |
| 3 | `common/sign-in.yaml` | The Google Password Manager "Save password?" sheet can cover Today after a sign-in. | After the sign-in the flow runs `dismiss-system-dialog.yaml`, which now presses Back when the sheet shows (never Save or Never) and waits for Today again. | Not on the device |
| 4 | `common/log-set.yaml` | It retyped the weight when the chip did not appear, which hid SC-1's lost first-set weight. | The retype fallback is removed (SC-1 fix, box 6); a lost weight now fails the journey. | Jest only (`logger-first-set-weight.test.tsx`) |
| 5 | `ac14-1-lost-response.yaml` | Its weight and reps are typed with a retype-if-missing block that SC-1's fix makes unnecessary. | Left as is. **Open**: remove the block once a phone run shows the first-set weight holds. | Not run |
| 6 | Runner (`run.mjs`) | The flows had no way to read the keyboard geometry or move an account's status (needed by the keyboard and D17 journeys). | Added the `keyboardCheck` and `account` journey steps, a journey-build text-size override and a port block override (so this goal's runs stay off the shared stack). | `node --test scripts/journeys/*.test.mjs`: 77 pass |

Flows read and found consistent with the screens (labels, routes and order unchanged since they were written): `ac14-2`,
`ac14-3`, `ac14-4`, `ac38-relink`, `open-active-workout`.

New journeys that this goal's boxes need and that are **not yet written** (they need the phone to be authored against):
keyboard check on the five sign-in and sign-up screens; D17 (log offline, account disabled, relaunch, refusal, re-enable,
sets sent exactly once); the member scenarios AC02, AC03, AC05, AC15 to AC19, AC42, the manual meal of AC04, and the
member parts of AC29 to AC32.
