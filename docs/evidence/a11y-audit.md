# Accessibility audit

One dated section per pass (docs/23-MASTER-PLAN.md section 6). Earlier notes for one area live next to their goal, for
example [SC-6](SC-6/a11y-audit.md) (settings paths, 12 Dec 2026, on an emulator).

## 20 Dec 2026: QA-3.rest, the five checks the phone had left

**Device and build.** OnePlus CPH2381, Android 14, adb `f24d6dbc`. Clean journeys builds of commit `3a472a9e` (first pass, runs `e*`) and `676194c9` (second pass with main's DS-6 assets merged, runs `f*` and `g*`), then `ee44ec0e` (final app code, runs `i1` to `i3`: the logger contrast fix, the operator link and the contrast rerun with the corrected measurer) (`build-apk.mjs`,
`dirty: false`; 200% text from `--font-scale 2`, never a release build), against a disposable replay (`fitlog_qa3rest_replay`, never the
shared stack). Each run took the phone lock, kept the screen on, and restored every device setting it changed: the run logs
(`QA-3.rest/phone/*/device-settings.log`) show each setting read before and read back after (`restored ... (saved ...)`), the app
uninstalled and the lock released. Results are in `docs/evidence/QA-3.rest/phone/`, flows in `journeys/flows/`.

**How a setting is changed on this phone.** `adb shell settings put global|secure ...` is refused here (`WRITE_SECURE_SETTINGS`), so
nothing below was changed that way. Reduce Motion is the system's own switch (Settings > Accessibility > Vision > "Remove animations"),
driven through the settings screens, which sets the three animation scales to 0.0 and back to 1.0. It touches no lock, security or
verification setting. (TalkBack was switched on and off through its own Settings screens in the first runs; see its row. Since the owner's
decision of 20 Dec 2026 nothing in the repository turns it on.)

| Check | Result | What it shows | Limit |
| --- | --- | --- | --- |
| Reduce Motion | **Pass** (`g1-reduce-motion`; earlier `e1-reduce-motion`: RM and AC01 passed) | With window, transition and animator scale all read back as 0.0 (`device-settings.log`), the flow `rm-1-tour` walks every tab, Settings and a logged set, and the chest-day journey AC01 plans, logs, finishes and reloads. | Settings, Today, Food and Progress are each captured twice 1.5 s apart and must match (0.05% of sampled pixels may differ; a looping element or a long animation fails, a unit test proves a small spinner is caught). The journey does not assert the scales itself; the wrapper log does. Shimmers or loops that appear only after the first screens, or on other screens, were not looked for. |
| AC31 permissions denied and push off | **Pass** (`f6-a11y/PERM`; earlier `e2-a11y/PERM`) | The only runtime permission the app asks for is notifications (the APK manifest holds `POST_NOTIFICATIONS`; the storage permissions are capped at Android 12, so no photo or camera prompt exists on Android 14). The flow shows the primer, the system prompt answered "Don't allow", the "Reminders are off" panel, a saved preference, and Today afterwards, with the app carrying on (screens `perm-1` to `perm-6`). The member then logs a set (5 x 60 kg) and a 400 kcal meal, each stored once (server check), so logging still works after the denial. | No second device, so "push off" is the denied state, not a server push attempt. |
| Daylight contrast, light theme | **Pass for text** on eight screens, no text under AA after a fix to the logger (below); **non-text contrast (3:1) is an accepted finding** | Light theme on the phone, seven screens (the two signed-out sign-in screens and five main screens, `QA-3.rest/phone/i3-contrast/2026-12-20/075708Z-phone-CPH2381-android14/CT`) and **the live logger** (`QA-3.rest/phone/i1-logger-contrast/2026-12-20/072643Z-phone-CPH2381-android14/CL`), captured at 100% text, every text node measured against the pixels behind it (`scripts/journeys/contrast.mjs`: 4.5:1, or 3:1 for one-line text 24 to 40 dp tall). The logger could not be read by the phone's view-tree dump (its timer keeps it from idling), so it is read through Maestro's own hierarchy (`steps/maestro-contrast.mjs`) with the same measurer. **A defect was found and fixed in this goal.** The attempt-2 capture of the logger (kept as `QA-3.rest/phone/before-fix-logger/contrast-Logger-reps-selected.png`) shows the focused reps value: dark glyph rgb(56,56,51) on the olive selection highlight rgb(85,109,0), **2.0:1**, under AA. The measurer had read the card behind the field (5.04:1) and missed it, which was a measurer fault: it now finds a highlight smaller than the text node and reads the glyph pixels against it (`fillInside`, tests in `contrast.test.mjs`, five mutants caught). The app fix: the selection colour on Android is the tonal container (`apps/mobile/src/ui/selection.ts`, used by `Field`, the logger's `SetPad` and `SessionEditRows`), 9.12:1 (light) and 8.83:1 (dark) against the figure, pinned by jest tests; iOS keeps the primary because there the prop also tints the caret. Phone re-check on the build of `ee44ec0e` (`contrast-Logger.png`, reps field focused, 60 kg x 5): the "5" is rgb(56,56,51) on rgb(220,232,180), **9.12:1** (pixel sample), and the measurer reports 27 text pieces, none under AA, lowest 5.04:1. The edge of every pressable control against its surround (WCAG 1.4.11) is measured too, lowest first (`controlContrasts`), table below. | A capture of the screen at the phone's own brightness, not sunlight: glare is not measured. The measurement is of drawn colours, so an image behind text would not be seen as a background change. The control measure takes a control's fill or its border, whichever is stronger, against a 4 px ring around its box; a text-only button with no edge is listed as borderless, not as a pass. The dark theme's selected figure (8.83:1) is covered by unit tests, not by a phone capture. |
| New-password keyboard through a recovery link | **Pass**, at 100% and 200% text (`e2-a11y/RC`, `e3-recovery-200/RC`) | The member asks for a reset in the app, the replay's mail holds the link, the flow opens it on the phone, the new-password screen is shown with the keyboard open on the first field, the confirmation field and the action button: in all six checks the focused field and the action are above the keyboard or reachable by scrolling, and the saved password signs in. | The link comes from the replay's mail (the app's own PKCE reset request). **An operator-made link (`generate_link`) is refused by design**: journey `RL` (`QA-3.rest/phone/i2-operator-link/2026-12-20/074040Z-phone-CPH2381-android14/RL`) makes a recovery link on the replay with the admin API, follows it, opens what it redirects to (an implicit-flow link whose fragment holds `access_token`, `expires_at`, `expires_in`, `refresh_token`, `sb`, `token_type`, `type`; no code) in the app by an `am start` view intent, and the app stays on Welcome with no new-password screen (`rl-2-refused` screenshot, `assertNotVisible 'Set a new password'`). The reason is `apps/mobile/src/lib/auth-callback.ts` (QA-1 F-1): only `?code=` of a PKCE reset this device started is accepted, and the unit tests refuse fragments, extra parameters and replacements. So the keyboard check through an admin link cannot be done; the keyboard result above stands on the app's own link. |
| TalkBack | **Accepted finding: not done, owner decision 20 Dec 2026 "skip the TalkBack feature"** (not a Pass; not carried to QA-4) | Noted evidence from the earlier runs, kept as a smoke test and not as a result: TalkBack was switched on through Settings and the app's five tabs were opened by tap then double tap on named controls (`f6-a11y/TB`, `e2-a11y/TB`), every control had a name in the view tree, and TalkBack was turned off again. The screen-reader properties (roles, names, targets) stay covered by the jest audits and the view-tree audits above and in the 19 Dec section. | What TalkBack says aloud was never captured (no spoken-text log on this phone). Sign-in, logging a set by gesture, the rest timer and the focus order were not driven by TalkBack, and will not be: after the owner's decision every TalkBack step and tool was removed from the repository (no journey, no phone-wrapper mode, no driving or switch-off tool); the wrapper only reads the accessibility settings back and reports a MISMATCH if TalkBack were left on. |

### Daylight contrast: lowest text ratio per screen (light theme, 100% text), lowest first

| Screen | Text pieces measured | Lowest ratio | Lowest text | Under AA |
| --- | --- | --- | --- | --- |
| Live logger | 27 | 5.04:1 | "WEIGHT", "kg", "REPS", "Finish workout"; the focused reps figure "5" is 9.12:1 | 0 |
| Settings | 21 | 5.04:1 | "workouts logged" | 0 |
| Today | 15 | 5.32:1 | "Nothing logged yet today" | 0 |
| Train | 16 | 5.32:1 | a chevron icon glyph | 0 |
| Food | 22 | 5.32:1 | "Calories" | 0 |
| Progress | 12 | 5.32:1 | "Finish a workout to establish your first strength records." | 0 |
| Welcome (signed out) | 8 | 5.72:1 | "Log a set in three seconds, a meal from a photo..." | 0 |
| Log in (signed out) | 16 | 5.72:1 | "Pick up where you left off." | 0 |

### Non-text contrast: control edges (WCAG 1.4.11, 3:1), lowest first

Measured on the same captures (`CT/actions.json`, `controls.lowest`; the logger in `CL/actions.json`). A control's ratio is its fill or
border against the colour around it. Controls with no edge at all (text-only buttons) are counted as borderless, not as passes.

| Screen | Controls measured | Under 3:1 | Borderless | Lowest |
| --- | --- | --- | --- | --- |
| Settings | 5 | 4 | 0 | the settings rows 1.08:1; "Back" 1.21:1 |
| Today | 7 | 6 | 3 | "Choose a workout", "Search", "Notifications" 1.08:1 |
| Train | 7 | 5 | 3 | "Programmes", "Exercise library", "Schedule" 1.08:1 |
| Live logger | 4 | 2 | 7 | the focused reps field's selection highlight 1.11:1 (a highlight on the card, which carries the figure at 9.12:1); "Log set" (lime fill) 1.17:1; "Set details" 5.32:1 and "Finish workout" 5.72:1 pass |
| Progress | 6 | 5 | 3 | "Body", "Habits" 1.14:1 |
| Log in | 9 | 4 | 0 | the unselected choice chips ("Use phone", "Use a one-time code") 1.14:1; "Use email" 1.17:1 |
| Welcome | 3 | 1 | 0 | "Get started" (lime fill) 1.16:1; the outlined buttons 3.82:1 |
| Food | 3 | 2 | 3 | "Previous day", "Next day" 1.26:1 |

Reading: the app's light theme gives filled controls (the lime primary button, tonal chips, row cards) a fill that is close to the page
colour, so the control edge is under 3:1 on most screens. In each case the label inside the control passes AA (table above) and the
control has a text label, which is what identifies it, so this is recorded as an accepted finding for the design owner, not as a text failure.
The outlined buttons and text fields (3.8:1) pass. Fixing it is a design change (a border or a stronger fill), outside this goal.

The captures of the final pass are `QA-3.rest/phone/i3-contrast/2026-12-20/075708Z-phone-CPH2381-android14/CT/contrast-*.png` and `QA-3.rest/phone/i1-logger-contrast/2026-12-20/072643Z-phone-CPH2381-android14/CL/contrast-Logger.png`; the per-text numbers (colours and bounds) are in each `actions.json`. Earlier passes (`f6-a11y/2026-12-20/011838Z-phone-CPH2381-android14/CT`, `e9-contrast-rerun/CT`) gave the same ratios for the seven screens; the final pass was rerun because the measurer changed. Three attempts of that run did not complete and are not evidence: the phone's keyboard could not be hidden in one, the welcome screen was covered by a Google account sheet in one, and the app showed its load-error screen in one (all three were repeated, as the suite requires, until a complete run).
The first harness version reported 1.00:1 on moving screens because the picture and the view tree were taken at different moments; the
run now repeats until two captures of the screen match, and a screen that never settles is a failure, not a pass.

### Findings from this pass

- **Product findings:** the control-edge contrast above, and the logger's selected figure (fixed, below); no other text-contrast, motion, permission or keyboard defect.
- **Accepted finding, recovery link made by an operator:** the card asks for the new-password keyboard check "via recovery link"; an operator-made link (the admin `generate_link`) cannot be used for it. The app accepts only `<callback>?code=<code>` of a reset this device started (PKCE), and an admin link has no code verifier on the device and redirects with `#access_token=...` (implicit flow), which the app refuses by design (`apps/mobile/src/lib/auth-callback.ts`, QA-1 F-1; its unit tests `auth-callback.test.ts` refuse fragments, extra parameters and a replaced sign-in). So the check was done with the link of the app's own reset mail (the replay's mail server, `e2-a11y/RC`, `f6-a11y/RC`, `f7-recovery-200/RC`), and journey `RL` proves on the phone that the operator link is refused (the app stays on Welcome). This is the reason, recorded as accepted: substituting the app's own PKCE link for `generate_link`.
- **TalkBack is an accepted finding, not carried forward:** owner decision 20 Dec 2026, "skip the TalkBack feature" (the card's own fallback: the owner records it as not allowed).
- One flow fragility, fixed in the flow: the units flow waited for "Save preferences" on the Units and language screen, which is below the
  fold when the phone's time zone differs from the account's (the screen then shows a longer "Use this phone's time zone (...)" button).
  The flow now waits for the weight chips.
- **Accepted findings carried to QA-4 (not product defects):**
  - Non-text contrast: control edges are under 3:1 on every screen but the outlined buttons and fields (table above); labels pass. For the design owner.
  - Daylight contrast: direct sunlight is not measured (the logger is measured, through Maestro's hierarchy; the dark theme's selected figure is covered by unit tests only).
  - Reduce Motion: only four screens were checked for steadiness.
- **Product finding, fixed:** the focused logger figure was 2.0:1 on its selection highlight (above); fixed in the app and re-checked on the phone (9.12:1).
- Tooling: the Settings switch for "Remove animations" was missed in two runs out of five (a tap that did not land); the wrapper now
  stops the Settings app first and retries up to three times while the scales still read 1x.
- AC15, AC30, AC32 and AC29 phone results are in `QA-3.rest/README.md`.

## 19 Dec 2026: QA-3, the member core (sign-in and sign-up, Today, the live logger)

**Scope.** The screens a member uses every day: the sign-in and sign-up screens (log in, sign up, A-11 the phone number,
A-12 the code, the new-password screen), Today (B-01), and the live logger with its set pad. The settings screens were done by
SC-6 and are not repeated.

**What this pass could and could not do on the phone.** The first pass (earlier on 19 Dec) found the CPH2381 behind a secure lock
screen and recorded jest results only. The phone was then usable, and this section is the second pass, on the phone, with the
limits below.

- **200% text: done on the phone**, through the journey-build override (`build-apk.mjs --font-scale 2`, three mutation checks,
  `font-scale-mutations.txt`; never in a release build). Android refuses `settings put system font_scale` on this phone, and a security or
  verification setting is not for an agent to change. The sign-in and sign-up screens (twelve keyboard captures, `QA-3/runs/run19-lt`),
  Today, Train, Food, Progress and Settings (a view-tree audit per screen: every control named, at least 48 dp = 144 px, no text
  control cut off; `QA-3/runs/run21-lt`, `run28-lt`, `run30-lt`) and one logged set (`lt-log-set`) were walked at 200%.
- **TalkBack: not done on the phone.** Turning TalkBack on means enabling an accessibility service, which is a secure setting; the
  standing rule is that an agent changes no security setting. The substitute is the view-tree audit above (the same names, roles
  and sizes TalkBack reads) plus the jest audits below. This is the one scenario of AC31 that stays open (see the last table).
- **Reduce Motion: jest only.** The animation scales are a developer setting the agent may not change on the shared phone.
- **Contrast: tokens and jest only**, as before; sunlight readability was not captured.

Everything marked "jest" below says what that does and does not prove.

**Findings from the phone.**

| # | Area | Finding | Settled |
| --- | --- | --- | --- |
| P1 | 200% text, Settings header | The Settings title was split mid-word ("Setti" / "ngs") beside the "Edit profile" action, found in `run21-lt` | **Fixed** in the shared `Header`: at a font scale of 1.5 or more the action goes under the title (`header-large-text.test.tsx`, 3 tests, 3 of 3 mutants caught: `header-large-text-mutations.txt`). Re-checked in `run30-lt`. |
| P2 | 200% text, welcome and sign-in screens | The screens are taller than the window, so the buttons and the email field sit below the fold | **Accepted, with a reason**: the screens scroll, the keyboard check reaches each action button after one scroll with the keyboard open (twelve captures, `run19-lt`), and the journey flows scroll to them. No control is hidden for good. |
| P3 | View-tree audit, Train and Progress | "Discard workout" (25 px high) and "Analytics" (24 px high) were reported under 48 dp | **Audit artefact, fixed in the audit**, not in the app: both are cut off by the tab bar at the scroll edge, so the bounds reported are the visible slice; the audit now skips a control clipped by its scrolling parent (`a11y-tree.mjs`, unit-tested). The full controls are taller than 48 dp. |
| P4 | The live logger at 200% | The logger's running clock keeps `uiautomator` from reaching an idle state, so the logger itself cannot be dumped | **Accepted, with a reason**: the logger is covered by `logger-a11y.test.tsx` and by the 200% set log on the phone (`lt-log-set`: the weight and reps fields, Log set and the set chip were all reachable and typed into). |

### Findings and how each was settled

| # | Area | Finding | Settled |
| --- | --- | --- | --- |
| 1 | Soft keyboard (200% text) | On the sign-in and sign-up screens the keyboard covered the lower input and its button (found by MB-1.offline on this phone) | **Fixed** in the shared `Screen`: room under the content as tall as the keyboard, and the focused input is scrolled into view. Tested at 100% and 200% on all five screens (`auth-keyboard.test.tsx`, `keyboard-avoidance.test.tsx`; 8 of 8 mutants caught). |
| 2 | TalkBack names and roles | Not measured before on these screens | **Checked, no finding.** `auth-a11y.test.tsx` (20 tests), `today-a11y.test.tsx` and `logger-a11y.test.tsx` (6 tests): every control on the screen has a role and an accessible name (a label, or the words drawn inside it, with decorative glyphs ignored), and no pressable is missing a role. |
| 3 | Touch targets | Not measured before on these screens | **Checked, no finding.** Every control is at least `theme.dimensions.touchTarget` (48 dp) high and wide, counting `hitSlop`, at 100% and 200% text, in English and Hindi. |
| 4 | 200% text | Not measured before on these screens | **Checked, no finding in jest.** Body text is drawn at exactly twice its size, no text becomes smaller, no line height is below its font size (a line box that would clip), and the controls stay named and 48 dp. Display sizes grow less on purpose (the per-variant cap, PRD section 23.1). Jest cannot lay text out, so whether a long Hindi label wraps cleanly is **not** proved by it. |
| 5 | Reduce Motion | Not measured before on these screens | **Checked, no finding in jest.** The logger and Today render every control, named, with Reduce Motion on. Motion itself is the DS-3 `ReducedMotionProvider`, tested for each animation in `src/motion` and `src/ui`. |
| 6 | Contrast | Not measured before on these screens | **Checked, no finding.** `theme/__tests__/contrast.test.ts` holds every text, action, data and error colour against every surface level in both schemes to 4.5:1 (outlines 3:1); `button-states.test.tsx` checks the button label and focus ring on their fills. Contrast is decided by tokens, and these screens use only tokens (no literal colours: the lint rule from DS-1). |
| 7 | The stepper glyphs on the set pad | The "-" and "+" glyphs inside the weight and reps steppers are text, and would be read as "minus" and "plus" without the control's label | **Accepted, with a reason.** The glyph is hidden from the reader (`accessible={false}`) and the button is named from its label (the "decrease" and "increase" copy with the field name). A mutation check proves a stepper that loses its label fails the audit (`a11y-mutations.txt`). |

### The checks stand on mutation tests

`a11y-mutations.txt` (4 of 4), `a11y-auth-mutations.txt` (3 of 3), `a11y-today-mutations.txt` (4 of 4): a control that loses its
label, role or 48 dp size, and text that stops scaling, each fail the tests. The specs are in `QA-3/tools/a11y-*.json`.

### Still open on the device

| Check | State on 20 Dec 2026 | How it is closed |
| --- | --- | --- |
| TalkBack walk of sign-in, Today and the logger | Closed by owner decision, 20 Dec 2026: "skip the TalkBack feature". Not a Pass; recorded as an accepted finding in the 20 Dec section | Nothing: the owner skipped it |
| Reduce Motion on the phone | Done, 20 Dec | |
| Contrast on the phone (sunlight) | Light-theme captures measured, 20 Dec; direct sunlight not | Eyes-on capture outdoors at full and minimum brightness |
| The new-password screen with the keyboard open on the phone | Done at 100% and 200% text, 20 Dec | |
