# Accessibility audit

One dated section per pass (docs/23-MASTER-PLAN.md section 6). Earlier notes for one area live next to their goal, for
example [SC-6](SC-6/a11y-audit.md) (settings paths, 12 Dec 2026, on an emulator).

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

| Check | Why open | How it is closed |
| --- | --- | --- |
| TalkBack walk of sign-in, Today and the logger | TalkBack is an accessibility service, a secure setting that an agent may not turn on. | The owner (or a session cleared to change that setting) runs TalkBack on the CPH2381 with a node dump per screen as SC-6 did (`SC-6/talkback/*.jsonl`), plus a gesture-driven pass of Log set. Until then the view-tree audit and the jest audits stand in. |
| Reduce Motion on the phone | The animation scales are a developer setting. | The three animation scales set to 0 during one journey, then restored. |
| Contrast on the phone (sunlight) | Not measurable by jest or by the view tree. | Eyes-on capture in daylight at full and minimum brightness. |
| The new-password screen with the keyboard open on the phone | It needs a password-recovery link, which the replay cannot send. | Jest only (`auth-keyboard.test.tsx`). |
