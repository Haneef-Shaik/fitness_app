# Accessibility audit

One dated section per pass (docs/23-MASTER-PLAN.md section 6). Earlier notes for one area live next to their goal, for
example [SC-6](SC-6/a11y-audit.md) (settings paths, 12 Dec 2026, on an emulator).

## 19 Dec 2026: QA-3, the member core (sign-in and sign-up, Today, the live logger)

**Scope.** The screens a member uses every day: the sign-in and sign-up screens (log in, sign up, A-11 the phone number,
A-12 the code, the new-password screen), Today (B-01), and the live logger with its set pad. The settings screens were done by
SC-6 and are not repeated.

**What this pass could and could not do on the phone.** The reference phone, the OnePlus CPH2381, was asleep behind a secure
lock screen for the whole of this session (`isKeyguardShowing=true`), and an agent cannot and must not unlock it. So **no
on-device TalkBack, 200% text, Reduce Motion or contrast capture was taken in this pass.** Android also refuses
`settings put system font_scale` on this phone, so a device 200% check needs the journey-build override
(`build-apk.mjs --font-scale 2`, built and unit-tested in this goal, never present in a release build). Everything below is
therefore a jest render, and each row says what that does and does not prove. The on-device rows are open: see the last
table.

### Findings and how each was settled

| # | Area | Finding | Settled |
| --- | --- | --- | --- |
| 1 | Soft keyboard (200% text) | On the sign-in and sign-up screens the keyboard covered the lower input and its button (found by MB-1.offline on this phone) | **Fixed** in the shared `Screen`: room under the content as tall as the keyboard, and the focused input is scrolled into view. Tested at 100% and 200% on all five screens (`auth-keyboard.test.tsx`, `keyboard-avoidance.test.tsx`; 5 of 5 mutants caught). |
| 2 | TalkBack names and roles | Not measured before on these screens | **Checked, no finding.** `auth-a11y.test.tsx` (20 tests), `today-a11y.test.tsx` and `logger-a11y.test.tsx` (6 tests): every control on the screen has a role and an accessible name (a label, or the words drawn inside it, with decorative glyphs ignored), and no pressable is missing a role. |
| 3 | Touch targets | Not measured before on these screens | **Checked, no finding.** Every control is at least `theme.dimensions.touchTarget` (48 dp) high and wide, counting `hitSlop`, at 100% and 200% text, in English and Hindi. |
| 4 | 200% text | Not measured before on these screens | **Checked, no finding in jest.** Body text is drawn at exactly twice its size, no text becomes smaller, no line height is below its font size (a line box that would clip), and the controls stay named and 48 dp. Display sizes grow less on purpose (the per-variant cap, PRD section 23.1). Jest cannot lay text out, so whether a long Hindi label wraps cleanly is **not** proved by it. |
| 5 | Reduce Motion | Not measured before on these screens | **Checked, no finding in jest.** The logger and Today render every control, named, with Reduce Motion on. Motion itself is the DS-3 `ReducedMotionProvider`, tested for each animation in `src/motion` and `src/ui`. |
| 6 | Contrast | Not measured before on these screens | **Checked, no finding.** `theme/__tests__/contrast.test.ts` holds every text, action, data and error colour against every surface level in both schemes to 4.5:1 (outlines 3:1); `button-states.test.tsx` checks the button label and focus ring on their fills. Contrast is decided by tokens, and these screens use only tokens (no literal colours: the lint rule from DS-1). |
| 7 | The stepper glyphs on the set pad | The "-" and "+" glyphs inside the weight and reps steppers are text, and would be read as "minus" and "plus" without the control's label | **Accepted, with a reason.** The glyph is hidden from the reader (`accessible={false}`) and the button is named from its label (the "decrease" and "increase" copy with the field name). A mutation check proves a stepper that loses its label fails the audit (`a11y-mutations.txt`). |

### The checks stand on mutation tests

`a11y-mutations.txt` (4 of 4), `a11y-auth-mutations.txt` (3 of 3), `a11y-today-mutations.txt` (3 of 3): a control that loses its
label, role or 48 dp size, and text that stops scaling, each fail the tests. The specs are in `QA-3/tools/a11y-*.json`.

### Still open on the device (not done in this pass)

| Check | Why open | How it is closed |
| --- | --- | --- |
| TalkBack walk of sign-in, Today and the logger | The phone was locked. | Re-run on the CPH2381 with a TalkBack node dump per screen as SC-6 did (`SC-6/talkback/*.jsonl`), plus a gesture-driven pass of Log set. |
| 200% text on the phone | The phone was locked, and the system font scale cannot be set on it. | Build the journey APK with `--font-scale 2` and capture the five sign-in screens, Today and the logger with the keyboard open (the `keyboardCheck` step in the journey runner reads the geometry). |
| Reduce Motion on the phone | The phone was locked. | The three animation scales set to 0 during one journey, then restored. |
| Contrast on the phone (sunlight) | Not measurable by jest. | Eyes-on capture in daylight at full and minimum brightness. |
