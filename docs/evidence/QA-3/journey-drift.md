# QA-3 box 9: journey flows that had drifted from the screens

Date: 2026-12-19. Standing rule 11 (docs/23 section 9): journeys follow screens. This list was made by reading each flow
(`journeys/flows`) against the screens as they are now, and from the failures recorded by AP-2.relink and MB-1.offline on the
OnePlus CPH2381.

**State (19 Dec 2026, end of the goal).** Every flow below was run on the phone (OnePlus CPH2381, journey release build, replay on 629xx).
The default suite is AC01, AC14, AC38 (result in README.md, "Full journey run"); the on-request journeys written in this goal
(D17, SW, MST, MSG, MSF, KB, LT, CS) were run through `--only` and their results are listed in README.md.

**Builds.** The journey APKs for the keyboard evidence (run32 normal text, run33 200% text) were built from a clean tree at commit 01c2d7e8 (`dirty: false`). The default suite (run27) ran on a clean build of d99f03a9; the app code of the two commits differs only by a comment in `SetPad.tsx`, so the suite was not re-run. Earlier runs from dirty builds are kept as history only.

| # | Flow | Drift | Fix | Verified |
| --- | --- | --- | --- | --- |
| 1 | `common/add-planned-exercise.yaml` | After the first exercise is added, the editor lists it above its "Add exercise" button, so the second exercise ("Dumbbell bench press") is below the fold and `extendedWaitUntil: visible` failed (AC01 on the phone). | The wait is now a `scrollUntilVisible` on the exercise. | Yes: AC01 run2 |
| 2 | `common/sign-in.yaml` | The comment and the keyboard-hiding step were written when the soft keyboard covered the Password field. The shared `Screen` now keeps the input clear of the keyboard (QA-3 box 8). | Comment rewritten. The `hideKeyboard` stays, only so the next tap does not land on the key row. | Yes: all three journeys sign in |
| 3 | `common/sign-in.yaml` | The Google Password Manager "Save password?" sheet can cover Today after a sign-in. | After the sign-in the flow runs `dismiss-system-dialog.yaml`, which now presses Back when the sheet shows (never Save or Never) and waits for Today again. | The sheet did not appear on this phone, so the dismissal itself was not exercised; the step is a no-op when it is absent (runs pass) |
| 4 | `common/log-set.yaml` | It retyped the weight when the chip did not appear, which hid SC-1's lost first-set weight. | First removed (SC-1 fix), then put back in a narrower form after the phone run: the figure is typed again only when the field does not show it, and then asserted before and after the keyboard closes. See README.md for why. | Yes: AC01 run2 |
| 5 | `ac14-1-lost-response.yaml` | Its weight and reps are typed with a retype-if-missing block. | Left as is: the phone showed the driver does drop a first key, so the block is still needed. | Yes: AC14 run1 passes |
| 6 | Runner (`run.mjs`) | The flows had no way to read the keyboard geometry or move an account's status (needed by the keyboard and D17 journeys). | Added the `keyboardCheck` and `account` journey steps, a journey-build text-size override and a port block override (so this goal's runs stay off the shared stack). | `node --test scripts/journeys/*.test.mjs`: 77 pass |

| 7 | `common/sign-in.yaml` (and `kb-1`, `kb-3`, `kb-5`, `kb-6`) | At 200% text the welcome and sign-in screens are taller than the window, so the first button and the first field are below the fold and `extendedWaitUntil: visible` / `tapOn` failed. | Each now scrolls to the element first (`scrollUntilVisible`, a no-op when it is already shown). | Yes: LT and KB at 200% (run19, run22) and at 100% (run18, run23) |
| 8 | `common/sign-in.yaml` | A lost keystroke in the email (run10: "exampl.invalid") showed as "do not match" and the flow retyped only the password. | The retry block retypes the email too. | Yes (CS run12 onwards) |
| 9 | `d17-3-refused.yaml`, `d17-4-readmitted.yaml` | Written against the renewal-refusal screen ("This account is no longer available", "Go to sign in"); a disabled account shows "This account is not available" with "Sign out", and after re-enabling the app admits the kept session on relaunch with no sign-in. | Rewritten to those screens; part 4 accepts Today, the unavailable screen or the sign-in screen. | Yes: D17 run9 |
| 10 | `ms-t-2`, `ms-t-3` | Expected "e1RM 101.33 kg" and "Bench press"; Progress shows the best of all sessions (116.67 kg, from the old workout's 5 x 100) under the exercise's full name "Barbell bench press". | Expectations corrected (101.33 kg is asserted after the AC17 edit in `ms-t-4`). | Yes: MST run13 |
| 11 | `sw-5-other-member.yaml` | The regex `\\.` (two backslashes) never matched the empty-history text. | `\.` | Yes: SW run10 |
| 12 | `kb-2`, `kb-4` | Tapped the Password label with the previous field's keyboard open: the tap landed on the keyboard's tool row and opened Gboard's translate dialog. | The keyboard is hidden first, then the field is tapped (the app has to bring it above the keys again, which is what is measured). | Yes: KB run18 |
| 13 | all `ms-*`, `sw-*`, `d17-*`, `kb-*`, `lt-*` flows | `scrollUntilVisible` with its default 20 s timeout and 20% visibility timed out against the animated live-workout card. | `timeout: 60000`, `visibilityPercentage: 50` everywhere. | Yes |
| 14 | `lt-today.yaml` | Tapped the Today tab from the logger, which has no tab bar. | Starts with a relaunch. | Yes: LT run22 |
| 15 | Runner | `uiautomator dump` omits the keyboard window, is killed or answers "could not get idle state" on some screens, and on animated screens (Today with a workout, the logger) never idles. | The keyboard top comes from the window manager's inset (`dumpsys window`), reads are retried, and a screen that cannot be read fails only that capture or audit. The logger is not audited by view tree (its running clock). | Yes |
| 16 | `ac01-chest-day`, `ac14-1`, `ac38-relink`, `ms-t-1`, `ms-t-4`, `sw-5`, `lt-log-set`, `lt-train` (Train tab) | A tap on the Train tab right after a cold start or after Done is swallowed on this phone (run23 AC14, run25 AC01 and run26 AC38: the screen stayed on Today), so the next tap found nothing. | `common/open-train.yaml` repeats the tab tap (up to 3 retries) until the hub shows the expected text. | Yes: run27 |
| 17 | `common/add-planned-exercise.yaml` | The 10 s scroll budget for the second planned exercise ran out although the exercise was on the screen (run24, each scroll waits for a slow view-tree read). | 30 s. | Yes: run27 |
| 18 | `ms-t-4-edit-strongest.yaml` | Ended at the local "Saved" while the edit was still waiting to sync, so the runner's server check (run29) read the server too early. | Waits until "Saved on this device · waiting to sync" is gone. | Yes: run31 |
| 19 | `lt-settings.yaml` | Waited for "Units and language", which is below the fold at 200% text (run28). | Waits for the header action "Edit profile" (proves the stacked header), then scrolls to the rows. | Yes: run30 |
| 20 | `kb-6-code.yaml` | Held the local test phone number and code in its text (a verifier found it: `check-auth-config.mjs` refuses them in tracked files). | The flow types `${TEST_PHONE}` and matches `${TEST_PHONE_GROUPED}`; the runner reads both from `supabase/config.toml` at run time; the scrub covers the number, its forms and the code. | Yes: run32, run33 |

Flows read and found consistent with the screens (labels, routes and order unchanged since they were written): `ac14-2`,
`ac14-3`, `ac14-4`, `ac38-relink`, `open-active-workout`.

The journeys that this goal's boxes needed are written: keyboard (KB), D17, the member scenarios (MST, MSG, MSF), the switch of
user (SW), 200% text (LT) and cold start (CS). Their step lists and server checks are in `scripts/journeys/journeys.mjs` and
`verify-server.mjs`. Still not covered by a journey: AC15 (not visible on a screen), a timezone change, export and erasure on the phone.
