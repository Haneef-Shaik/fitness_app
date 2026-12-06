# SC-5 evidence: Auth and onboarding

Read this first. It says what the evidence is, what it is not, and every place where the build differs from Figma.

## Status of Done-when box 4

**Box 4 is NOT claimed met.** The box asks for the screens in both themes beside their Figma frames. The Dark half is done. The Light half cannot be done read-only: the owner's Figma file has no Light frame of any A-xx screen, and a Light render needs an edit to that file. Decision for the owner is at the end of this file.

## What was built and run

- Build commit: `93d437cebaf2ce05fa25b7c7e1552b82e6a8f5db` on `plan/sc-5-auth-onboarding`, the merge of `main` at `a8e4ff3` (G16.app) into SC-5. Every commit after it changes docs and evidence only; the app code is the code in the APK. Main was merged twice during attempt 2 (`89dd65d`, then `93d437c`); the conflicts were in `MemberProvider.tsx` and the two i18n index files, resolved by keeping SC-5's wiring and both sides' copy spreads and `emptyMemberData()`.
- APK: Android release build from that commit (`tools/build-apk.sh`, the SC-5 adaptation of `docs/evidence/MS-2/build-apks.sh` that bakes the replay API URL and the fake-issuer URL), 52,627,677 bytes, SHA-256 `e46f42c4d1834568a1ae698a1c7cdd55684addc7d792d4bee39d24388062394b`. The build script restores `apps/mobile/package.json` itself; `git diff main...HEAD -- apps/mobile/package.json` is empty.
- Device: Android emulator `emulator-5556` (AVD fitlog-ms2, Android 14), rebooted before the run, 100% text size, English. No physical phone, no iOS.
- Backend: a disposable local Supabase replay (`scripts/backend/replay-auth.mjs`, project `fitlog_sc5_replay`, ports 569xx, created from this HEAD's `supabase/`, 33 migrations), local Mailpit for mail, a local fake OIDC issuer for Google and Apple. No real Google, Apple, email or cloud service was used. The APK has a cleartext patch and a baked local backend URL, so it is for the emulator only. The stack was torn down afterwards (0 containers, 0 volumes).
- Journey run (`journeys-run.txt`): ONE clean full run, J1 to J5 in order, one script at a time, on the APK above, 74 PASS and 0 FAIL. The script prints the run record (date, commit, APK sha256, device) at the top. Per journey: J1 email sign-up, verify, onboarding and resume 25 PASS; J2 sign in, wrong password and reset 13 PASS; J3 Google 20 PASS; J4 Apple new account 4 PASS; J5 Apple returning sign-in 12 PASS. Re-run with `zsh tools/journeys.sh fitlog_sc5_replay <apk path>`.
- Earlier runs, kept for history in `earlier-runs/` and superseded by the run above: `journeys-run-attempt1-033765b.txt` (attempt 1, 57 PASS, J1 to J4, APK built from `033765b`) and `journeys-apple-only-c7b4e23.txt` (J4 and J5 only, 16 PASS). Several other attempt-2 runs failed because the emulator's System UI raised "isn't responding" dialogs and two of my runs overlapped; they were stopped, their output was not kept, and nothing from them is used.
- Captures: `captures/dark` and `captures/light`, 1080 x 2400, taken by `tools/cap.sh` during the clean run, on the same screen by flipping the system theme. Sheets were regenerated from them. After regenerating I opened A-10, A-09 build-own-plan and A-14 under-18; they match what I recorded from the earlier capture set, with one correction (below). I did not re-open the other 19 sheets after this regeneration; they were opened in full in attempt 2 on the attempt-1 captures of the same screens.
- Sheets: `sheets/<capture>.png`, made by `tools/sheet.py`. Layout: Figma Dark, Build Dark, Build Light (the same three-up form as SC-4 used where Figma has no Light frame). There is no Figma Light panel because there is no Figma Light frame; each sheet carries a caption saying so. If an owner-approved Light frame is later saved as `figma/<code>-light.png`, `sheet.py` adds it as a panel without a change.
- Mutation checks: `mutations/guards.md` (37 guards).
- Flag-on capture: `captures/*/A-08-targets-estimates-flag-on-not-shipped.png`, from a separate APK variant built with `EXPO_PUBLIC_TARGET_ESTIMATES=1` from the earlier commit `c7b4e23` (before the later merges of main; the auth screens are unchanged by them). It shows what A-08 looks like once DEC-14 is reviewed and the flag is on. It is not the shipped default and not the APK the journeys ran on.

## Figma, read-only

The Figma file (wukPwvkAsdpqByti0HNdDs, page 06) is the owner's. Nothing in it was changed, copied or branched by this goal.

Light attempt (6 Dec 2026), reads only, `figma/INDEX.md` has the detail:

1. `get_metadata` on every page of the file: no frame named Light and no A-xx frame in Light anywhere. Light copies exist for other screens only (page 02: B-01, H-01, I-01, N-01; and H-08a, K-07c, O-08a).
2. `get_variable_defs` on the "Colour · Dark (default)" and "Colour · Light" swatch frames: the file does have a Light variable mode. The Light values are saved in `figma/light-tokens.md`.
3. `get_screenshot` has no mode or theme parameter (parameters: nodeId, fileKey, sessionId, maxDimension, contentsOnly, enableBase64Response). `get_design_context` on A-02 returns Dark values and no explicit mode.
4. Limit hit on the way: the Figma MCP Starter-plan call limit answered some reads with "You've reached the Figma MCP tool call limit on the Starter plan"; the calls that failed were retried and succeeded or were not needed.
5. Forcing Light would mean applying a variable mode to a frame or to a copy of it. Both are edits to the owner's file, so I did not do it.

So the Light panels in the sheets are the build in Light with no Figma partner. The Light values the build uses (page `#fefcf4`, text `#383833`, tonal buttons `#dce8b4`, lime fill `#cafd00`) agree with `figma/light-tokens.md` by eye; I did not measure pixels.

## Frames with no build, and screens with no frame

- Figma frames not built in SC-5: A-01 Splash (the app starts on the system launch screen, then routes), A-11 Phone sign-in, A-12 OTP verify, A-13a and A-13b Join a gym (out of scope; phone and gym are other goals). The Figma phone entry points ("Continue with phone", "Use phone number instead") are therefore absent from A-02, A-03 and A-04.
- Build screens with no Figma frame of their own: A-07c experience (the server contract has an experience step the design does not), the declined-notices "Sign-up ended" screen, the under-18 refusal screen, the A-04 wrong-password error, the provider-account-exists error on A-02, the A-05a sent state, the A-05b filled state, and the plan builder that "Build my own plan" opens (`/programme/new`, another lane's screen).
- Retired Figma frames (A-13b and A-09 v2.0) were not used.

## Every difference between the build and Figma (Dark), screen by screen

All 22 sheets were opened and looked at in attempt 2. What I saw:

**A-02 Welcome.** Figma: language chip top right; a large hero of three shaped badges (dumbbell, fork and knife, trophy) filling the top half; headline and subtitle below; buttons Get started (lime), Continue with phone (outlined), Continue with Google and Continue with Apple (dark tonal), and "I already have an account" as a lime text link. Build: headline first, language chip right-aligned under the subtitle, the three badges shrunk to a small row (far smaller than the Figma hero, which fills the top half), Get started, then Continue with Google and Continue with Apple as tonal olive buttons, then "I already have an account" as an outlined button; no phone button. In Light the tonal buttons are pale green.

**A-02 provider-account-exists (error state, no frame).** The red line "That email already has a FitLog account. Log in with your email and password instead." sits between the badges and the buttons in both themes. Readable in both. Same layout differences as A-02.

**A-03 Sign up.** Figma: back arrow only; fields Name, Email and Password, each with a leading icon, the password with an eye toggle and a hint; a checked "I agree to the Terms and the Privacy Policy" box; Create account pinned to the bottom with "Use phone number instead". Build: a text "Back" with arrow; only Email and Password (no Name field; the name is asked on the next screen); no field icons; "Show password" as a separate outlined button that touches the bottom of the field with no gap; hint reads "at least 12 characters" (Figma 8); a note that the Terms are read on the next screen instead of a checkbox; Create account and an outlined "I already have an account" follow the form instead of being pinned; fields are empty in the capture where Figma shows sample values.

**A-04 Log in.** Figma: back arrow, filled Email and Password (icons, eye toggle), "Forgot password?" as a lime link right-aligned, Log in pinned to the bottom, "Use phone number instead". Build: text Back; empty fields without icons; "Show password" outlined button touching the field; Log in, then "Forgot password?" and "New here? Create an account" as outlined buttons; no phone option; Log in not pinned.

**A-04 wrong password (error state, no frame).** The line "That email and password do not match. Check them and try again." appears in red under the Show password button, in both themes, readable. Otherwise as A-04.

**A-05a Forgot password, request.** Figma: back arrow, title, "We will email a link that works for 30 minutes.", a focused Email field (lime border, icon), an info card "No email arrived? Check spam, or sign in with your phone number instead.", Send reset link with a send icon pinned at the bottom. Build: text Back; title wraps to two lines; empty field with no focus ring; no info card in the request state; Send reset link without an icon, not pinned.

**A-05a sent (state, no frame).** Build only: title becomes "Check your inbox", a note that the link works once for 30 minutes, a card "No email arrived? Check your spam folder, or send the link again.", a tonal "Resend email" button, "Back to log in". Figma's sent state is not drawn.

**A-05b New password.** Figma: close (X) instead of back, title on one line, a focused New password field with eye toggle, a four-step strength meter (3 of 4 lit) with "Strong. Add a number or a symbol to make it great.", a Confirm password field with a tick, Save and log in pinned at the bottom. Build: no X (there is no close; an outlined "Back to log in" at the bottom instead), title on two lines with an instruction paragraph, two fields with separate "Show password" buttons touching them, a strength meter that is empty (all four grey) when nothing is typed, no strength sentence, Save and log in not pinned.

**A-05b filled (state).** Build only: both fields filled, all four meter segments lit (lime in Dark, dark olive in Light), and the line "The passwords match." in accent colour. Figma lights 3 of 4 with a sentence and a tick in the confirm field; the build has a line of text instead of a tick.

**A-06 Verify email.** Figma: a centred envelope badge, centred title and body, "Change email" as a small pill, "Open email app" pinned at the bottom with a lime "Resend in 0:42" text. Build: no badge, left-aligned title and text, a clock line "Waiting for you to open the link.", a disabled-looking "Resend in 56 s" button, an outlined full-width "Change email"; there is no "Open email app" button.

**A-07a / A-14 (one screen in the build).** Figma has two frames: A-14 "A couple of things first" (date picker 12 Aug 2001, an info card about 18+, three separate consent checkboxes: store workouts and food (required), WhatsApp receipts from the gym, anonymous usage data; Agree and continue) and A-07a "about you". Build: one screen, "A couple of things first", with a "Step 1 of 6" meter, Your name and Date of birth as text fields (the date is typed as 1990-05-01, not picked), a plain note "FitLog is for people 18 or over", a single switch "I accept the Terms (development-2026-10-17) and the Privacy Policy (development-2026-10-17)", Continue, and "I do not accept". The WhatsApp and analytics consents are not asked at all. The notice version label "development-2026-10-17" is shown to the member, which reads as a development placeholder.

**A-14 under-18 refused (state).** Figma: the same A-14 screen with the 2001 date and "Agree and continue" (under-18 may continue). Build: the screen is replaced by "FitLog is for people 18 and over. We cannot create your account yet, and nothing you entered was saved. You are welcome to come back on your 18th birthday." and a Sign out button (PRD 5.2). The attempt-1 Dark capture showed the status bar clock and icons nearly invisible; the clean-run capture shows them normally, so that was a capture artefact, not an app defect.

**A-14 declined notices (no frame).** Build only: "Sign-up ended. FitLog needs the Terms and the Privacy Policy to be accepted. Nothing was saved. You can start again any time." and Start over. Plain and readable in both themes.

**A-07b Units and time.** Figma: back arrow, a six-segment progress bar and Skip on top; "Step 2 of 6" above the title; Metric and Imperial as a two-part segmented control; a settings card listing Time zone (Asia/Kolkata), Week starts on (Monday) and Language (English) each with an icon and a chevron; Next pinned at the bottom. Build: no back and no Skip; the title first, then the progress bar and "Step 2 of 6"; Metric and Imperial as two stacked rows; a single Time zone text field with the hint "For example Asia/Kolkata"; no Week starts on and no Language rows; Next below the form.

**A-07c Experience (no frame).** Build only: "How much have you trained?" with three cards (New to training, Some experience selected, Experienced) and Next. Readable in both themes.

**A-07d Goal.** Figma: a two-by-two grid of goal tiles with icons and one-line subtitles (Build muscle, Lose fat, Get stronger, Stay healthy), a Pace chip pair (Steady, Faster), Skip, Next pinned. Build: five stacked rows, one more than Figma (Be consistent), no icons, no subtitles, no Pace chooser, no Skip or back; it is step 5 of 6 in the build and step 4 in Figma because the build adds the experience step.

**A-07e Body (Figma A-07c).** Figma A-07c asks only "Outside the gym, how active are you?" with four radio rows (Mostly sitting, On my feet, Physical work, Very active), Skip, Next. Build: "About your body" asks Height (cm) first, then the same question with three cards (no "Physical work"; the Very active text reads "Physical work or sport every day"), then Finish and an outlined Skip; no back; step 6 of 6.

**A-07f Schedule.** Figma: seven weekday circles (M T W T F S S) with the chosen days lit, a "4 days a week, your weekly goal" pill, "Usually train in the" Morning / Evening / It varies chips, a "Remind me on training days 6:30 pm" switch, Finish; it is step 6 of 6. Build: "Which days do you train?" asks a count of days (1 to 7 circles) rather than which weekdays, then "What can you train with?" (Bodyweight, Dumbbells, Barbell, Machines, Full gym), no time-of-day chips, no reminder switch; it is step 4 of 6; Next sits at the bottom edge and is partly cut off in the capture (the screen scrolls).

**A-08 Target review (flag off).** Figma: an estimate card "Daily calories 2,300 kcal" with an Estimate chip and "Maintenance ~2,050 + 250 for muscle gain", Protein, Carbs and Fat rows with minus and plus steppers (140, 260, 70 g) and reasons, a "How we worked this out" link, Looks good pinned. Build (DEC-14 flag off, as shipped): "Your starting targets. Type your own calories and macros. You can change them any time." with four empty number fields (Calories, Protein, Carbs, Fat), Save targets and an outlined "No food targets for now"; no estimate card, no steppers, no explainer link, no back. This is by design while the DEC-14 review is open. The flag-on capture is listed below.

**A-09 Starter programme.** Figma: "Pick a starting plan" with three starter cards (Push / Pull / Legs selected, Upper / Lower, Full body), Use selected starter, "Build my own / skip". Build: "Start with a plan" with a card "Ready-made starter programmes are not available in this version yet.", Build my own plan and "I will choose later". No starters (no clone-programme RPC exists; request in the handoff).

**A-09 Build my own plan lands.** Build only: "Build your programme" (programme name, description, day name, notes, repeat-on weekdays, Move up, Move down, Duplicate, Remove). It is the programme builder of another lane. Readable in both themes.

**A-10 Done.** Figma: a large centred lime check badge, "You're set, Arjun", "Push · Pull · Legs, 4 days a week" and "2,300 kcal · 140 g protein", a "Week 1 starts today" pill, Start push day, Log today's weight, "Look around first". Build: a small dim badge (in Dark it is dark olive on black, low contrast), "You are set, Arjun", "Your account is ready. Log your first workout whenever you are.", and one button, Open Today; left-aligned, not centred. No plan or target summary, because the member chose no plan and no targets in that run.

**All screens.** The build uses a text "Back" with an arrow where Figma has an arrow alone; titles are larger and bolder; the status bar is the emulator's (2:xx, wifi) where Figma draws 9:41. Buttons that Figma pins to the bottom flow under the form in the build. Field labels are bold white above the field in the build and small grey in Figma. The build has no leading field icons. Outlined full-width buttons replace Figma's text links.

## Open defects seen while looking (not fixed in attempt 2)

- "Show password" touches the field above it with no gap (A-03, A-04, A-05b).
- A-10 badge is low contrast in Dark.
- A-14 shows the notice version label "development-2026-10-17".
- A-14 asks one switch for both documents and does not ask the optional WhatsApp and analytics consents that Figma draws.
- A-07f asks a day count, not weekdays, and drops the time-of-day and reminder rows.

These are design gaps or defects for a follow-up goal; none is a failure of boxes 1 to 3.

## Flag-on capture (DEC-14), not shipped

Sheet: `sheets/A-08-targets-estimates-flag-on-not-shipped.png`. It comes from a separate APK variant built with `EXPO_PUBLIC_TARGET_ESTIMATES=1` (`tools/build-apk.sh <out> <replay dir> estimates`, 52,508,025 bytes, sha256 `474bd8e981d787faf54bfc62bd14038556cde1ba999c9bf771285c16a7333f83`, built from `c7b4e23` (app code identical to 033765b; only test files differ), flag the only difference), run by `tools/estimates-capture.sh` (6 PASS, 0 FAIL, on emulator-5556). It is NOT the shipped build and NOT the APK the journeys ran on.

What the capture shows: with the flag on, A-08 adds a "Which constant fits you?" chooser (two chips, +5 and -161), the line "This only sets the formula. FitLog does not guess it from your profile.", a Weight (kg) field, and the note "To see an estimate, add: the constant, weight. Or type your own targets below.", then the same four manual fields (Calories, Protein, Carbs, and Fat below the fold). No estimate card is drawn in this capture because no constant or weight was entered, so it is still far from Figma's finished estimate card (2,300 kcal with steppers and "How we worked this out"). The note's wording ("add: the constant, weight.") reads as a raw list and is a copy defect.

With the flag off (the shipped default) A-08 shows only the four manual fields. Manual entry works in both builds. The Jest tests (`apps/mobile/src/features/auth/__tests__/targets-flow.test.ts`, `first-run-offers.test.tsx`) and the mutation guard `mutations/flag-default-on.txt` prove the default is off.

## Decision for the owner (box 4)

Box 4 stays open until you choose one:

1. Accept Dark-only Figma partners. The Light build panels would stay beside a Dark frame, and this README and the sheet captions would be the record. Cheapest.
2. Export Light frames of the A-xx screens yourself (apply the Light mode to a copy in your own file and save the PNGs as `docs/evidence/SC-5/figma/<code>-light.png`). `tools/sheet.py` then draws them as an extra panel.
3. Approve a scratch copy in your Figma file for me to apply the Light mode to and screenshot, then delete.

I changed nothing in Figma.
