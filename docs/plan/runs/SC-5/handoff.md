# SC-5 Auth and onboarding: handoff (attempt 1, with an Attempt 2 section at the end)

Branch `plan/sc-5-auth-onboarding`, lane S3 Design. Main (cd9546e) is merged in; main had not moved at the end of the run. I did not change the goal status and wrote nothing to the acceptance ledger.

## Build under test

- Release APK built from `033765b7ec7e101db049534ea0b303ba9a499653` with `docs/evidence/SC-5/tools/build-apk.sh`: 52,508,025 bytes, SHA-256 `0f6c2e46b1fbda1b1b56ba29f9e2b67dbda5aa652201e53dd839548b780f0920`.
- Every commit after `033765b` changes docs, evidence, or two test mocks only (`git diff --stat 033765b HEAD -- apps/mobile/src ':!*__tests__*'` is empty), so the APK matches the shipped product code at HEAD.
- Emulator `emulator-5556` (Android 14, AVD fitlog-ms2, 100% text), local Supabase replay `fitlog_sc5_replay` (ports 569xx), Mailpit as the mail catcher, and a local fake OIDC issuer for Google and Apple. I left `emulator-5556` running.

## Done when

1. Met. Email sign-up, verify, log in, reset (J1, J2), Google and Apple sign-up and sign-in (the provider journeys) run on the release APK against local auth: `docs/evidence/SC-5/journeys-run.txt`, 57 PASS and 0 FAIL, driven by `tools/journeys.sh` and `tools/drive.mjs`. Provider journeys use the local fake issuer only, no real Google or Apple credential. The native Google and Apple SDK sign-in sources are not built (they need owner credentials); only the GoTrue provider path is proved.
2. Met. Resume after a kill: before activation (same step, draft name and date of birth restored), after activation (units, experience, schedule, goal, body), at A-08. The Apple account resumes at units after a kill. An under-18 date of birth is refused with a plain message and nothing is stored (PRD 5.2; the server also refuses with 22023). Journeys plus Jest (`onboarding-gate`, `eligibility-screen`).
3. Met. `TARGET_ESTIMATES_ENABLED` (`EXPO_PUBLIC_TARGET_ESTIMATES === '1'`) is off by default. Jest `targets-flow.test.ts` and `first-run-offers.test.tsx` prove no estimate card or control with the flag off and that manual targets always save. On the device A-08 showed no estimate controls and the DB row was `manual` (2400/150/250/70). Mutation guard `flag-default-on.txt` shows the test fails if the default flips on.
4. **NOT met: waiting for the owner's decision.** `docs/evidence/SC-5/sheets/` has 23 sheets (22 plus the flag-on A-08); Dark build beside the Dark Figma frame is done and every sheet was opened in attempt 2. The Light half is not: the Figma file has no Light frame of any A-xx screen, and rendering one needs an edit to the owner's file (see Attempt 2). The build differs from Figma far more than "spacing, some chrome" (attempt 1 understated it); the full screen-by-screen list is in `docs/evidence/SC-5/README.md`.

## Acceptance evidence

- Journeys: `docs/evidence/SC-5/journeys-run.txt`, 57 PASS, 0 FAIL, on the APK above.
- AC16 and DEC-14 evidence lives here and in the journeys and Jest suites only. Neither is last-proved by SC-5, so no ledger write.
- Sheets: attempt 1 opened 12 of 22. In attempt 2 I opened all 22 plus the flag-on A-08 sheet, and wrote what differs on each into `docs/evidence/SC-5/README.md`.
- Backend suites on my own replay (25+ migrations, including the G16 ones): `verify-identity` 37 checks, `verify-onboarding` 29 checks, `verify-auth-email` 10 checks, all passed. I did not run the MB-1 provider suite or `replay-project.mjs verify`, because no backend code changed.

## Gates

- `pnpm check` exit 0 at the commit before this handoff: coverage ratchet, Prettier, typecheck, lint with zero warnings, 91 Jest suites and 2036 tests passed, domain exact coverage lines 97.76%, branches 91.13%, functions 95.21%, plan build check. An earlier run failed two i18n suites (7 tests) because their `expo-router` mocks lacked `useRootNavigationState`; I added it to both mocks and kept every assertion.
- Native export (`expo export` for Android) exited 0 and produced one Hermes bundle. Only test files changed after it.
- `node --test scripts/backend/*.test.mjs` for my scripts: 11 tests pass.

## Inherited and used

MB-1 identity layer (`resumeStep`, `complete_onboarding_v1`, `save_setup_step_v1`, `account_status_v1`, `notice_versions`, `consent_events`, `nutrition_targets`, the server age check), the G16 auth-email setup, the DS design system and `i18n` `t`/`tf`, the existing replay tooling and the `localDatabase` binding.

## Mutation checks

`docs/evidence/SC-5/mutations/guards.md`: 37 guards in two batches, with `mutate.py` that applies each break and shows the named test failing. One mutation survived at first (a test that did not pin the behaviour); I tightened the test and the guard now fails. One mutation was invalid (unbalanced JSX) and I redid it by hand; it fails 2 tests. Two weak assertions I wrote (`|| true`, a trivial mint test) were removed or replaced.

## Review findings left open

Sonnet `code-reviewer`, `security-reviewer` (with the QA-2 text first) and `tdd-guide` ran on `git diff main...HEAD` once. All critical and high findings are fixed (offline admission only on a network failure and from a device admission, admission taken back on any non-home answer, unreadable draft no longer blocks, stale notice versions reload, fixed load-error copy, recovery exit, narrower fake-URL allowlist, device-only keychain, target ids regenerated on edit). I did not re-run the reviewers on the last docs and mock commits. Left open:

- `SettingsScreen` sign-out should call `signOutAndForget` (SC-6 / S8 file).
- Legacy `public.complete_onboarding` is still executable by `authenticated` and skips the strict notice check (request to the MB-1 identity owner).
- The gate shows the generic "unavailable" copy for `verify_email` and has no resend there.
- `EligibilityScreen` and `TargetReview` exceed the 50-line function guideline.
- `FirstRunOffers` blocks on an async device read at start.
- A kill during the password-recovery screen loses the recovery flag; the member signs in normally next time.
- No bundle-grep check proves that a normal build excludes `fake-credentials`; the guard is a literal-folded env check plus tests.
- `replay-auth.mjs`, `fake-oidc-mint.mjs` and the journey scripts are local tools, not CI.

## Left undone

- A-09 starter programmes: there is no clone-programme RPC. A-09 offers Build my own plan and Later only. Needs a backend request (below).
- Native Google and Apple SDK sign-in sources, which need owner credentials.
- Light Figma partners for the A-xx screens: none exist in the file and none can be made read-only (see Attempt 2).
- The Figma deviations listed screen by screen in `docs/evidence/SC-5/README.md`.
- Accessibility at larger text sizes and iOS were not run (emulator at 100% text, Android only).

## Found for other goals

- Starter-plan cloning RPC for A-09 (backend / programmes lane).
- Revoke or make strict `public.complete_onboarding` (MB-1 identity owner).
- `SettingsScreen` sign-out through `signOutAndForget` (SC-6 / S8).

## Requests for other lanes' files

- `apps/mobile/src/data/MemberProvider.tsx` (I touched it, outside my lane): the catch now sets the fixed `loadFailed` copy instead of the raw error. Please confirm with the data lane.
- Minimal wiring in shared app shell files: the onboarding gate, the recovery screen and the first-run offers. I deleted the old `AuthScreen.tsx` and `OnboardingScreen.tsx`, which the new screens replace.
- I did not touch `supabase/` or `packages/domain/contracts/`.

## Hindi

All new Hindi strings in `apps/mobile/src/lib/i18n/auth-copy.ts` are unreviewed (OW-13). The journeys ran in English only.

## Decisions forced

- A-14 under-18 refusal follows PRD 5.2 over the Figma frame.
- A-08 shows manual entry only while the DEC-14 flag is off.
- Offline cold start is admitted only after a network failure with a device admission (marker or cached profile).
- The release APK for evidence carries a cleartext patch and a baked local backend URL, and the fake-credentials module is allowed only for `10.0.2.2`, `127.0.0.1` and `localhost`.

## Traps hit

- The A-10 accessibility label showed an unfilled `{name}` template; it now uses `tf`.
- "Build my own plan" used the wrong route and the push was lost at mount. It now goes to `/programme/new` after the root navigator has a key plus a 400 ms settle.
- A message promised a Security screen that does not exist; reworded.
- zsh does not word-split a string variable (`D="node ..."`); I used a function.
- A Jest `AsyncStorage` mock is needed for `session-actions` tests; a `jest.mock` factory cannot use an uninitialised variable.
- Another lane's i18n tests mock `expo-router` and broke when the first-run offers read the navigation state.
- The `rtk` hook and the worktree refuse some compound Bash commands; I split them.
- The driver typed a value into the wrong field until I added a 2 s wait before the dump.

## Teardown

`replay-auth.mjs stop` removed my `sc5` containers and volumes (0 containers and 0 volumes remain). The test accounts were synthetic `@example.invalid` accounts that went with the volumes; I did not delete and read them back one by one. The shared 55321 stack and the MB-1 replay were not touched. The fake issuer and my journey runs were stopped by pid.

## Attempt 2

Verifier findings addressed, in the coordinator's order. Box 4 stays open; boxes 1 to 3 are unchanged.

**Box 4, Light partners (finding 1).** I probed the Figma file read-only through a sonnet sub-agent: `get_metadata` on every page, `get_variable_defs` on the Dark and Light swatch frames, the `get_screenshot` schema and `get_design_context` on A-02. Result: the file has a Light variable mode, and Light copies of other screens (page 02 B-01, H-01, I-01, N-01; and H-08a, K-07c, O-08a), but no Light frame of any A-xx screen anywhere. `get_screenshot` takes no mode or theme parameter (nodeId, fileKey, sessionId, maxDimension, contentsOnly, enableBase64Response). A Light render would need a variable mode applied to a frame or a copy, which is an edit to the owner's file, so I did not do it. One Figma call hit the Starter-plan MCP rate limit ("You've reached the Figma MCP tool call limit on the Starter plan"); retries worked. The Light token values are saved in `docs/evidence/SC-5/figma/light-tokens.md`. Attempt 1's statement "Light frames do not exist" was wrong as written (the Light mode exists, the A-xx Light frames do not) and `figma/INDEX.md` ("not checked") is corrected.

**Decision for the owner (box 4).** Options: (1) accept Dark-only Figma partners (the Light build panels stay beside a Dark frame, labelled so); (2) export Light frames of the A-xx screens yourself into `docs/evidence/SC-5/figma/<code>-light.png` (`tools/sheet.py` then adds a Figma Light panel); (3) approve a scratch copy in your Figma file for me to apply the Light mode to and screenshot. I did not claim box 4 met.

**Disclosure (finding 2).** New `docs/evidence/SC-5/README.md`: build commit and APK sha256, run records, which screens have no Figma frame (A-07c, declined notices, the error and state screens, the plan builder), which Figma frames were not built (A-01, A-11 to A-13b), and the screen-by-screen difference list. The A-02 differences the verifier listed hold (no phone button, a much smaller hero, the language chip under the subtitle, "I already have an account" an outlined button), and there are more: A-03 has no Name field or terms checkbox; A-04 and A-05a lack the phone option and field icons; A-05b has no close X or strength sentence; A-06 has no envelope badge or "Open email app"; A-07b has no back, Skip, Week starts on or Language rows; A-07d has five stacked goals and no Pace; A-07e has height plus three activity cards; A-07f asks a day count, not weekdays, with no time-of-day or reminder rows and ends at step 4 of 6; A-08 has four empty fields; A-09 has no starters; A-10 has one button and no plan summary; A-14 asks one switch for both documents and shows the label "development-2026-10-17". Defects I saw and did not fix: "Show password" touches its field with no gap; the Dark under-18 refusal screen has an unreadable status bar; the Dark A-10 badge is low contrast; the A-08 flag-on note reads "add: the constant, weight." All are listed in the README.

**Review of sheets (finding 3).** All 22 sheets opened and described, including the 10 attempt 1 did not open. Sheets now read Figma Dark, Build Dark, Build Light, and the Light panel is captioned "no Figma Light frame exists". `tools/sheet.py` adds a Figma Light panel if `figma/<code>-light.png` ever exists.

**Box 1 gap and extras (finding 4).**

- Returning Apple sign-in: `journeys.sh` has a new J5. Run alone on the same APK (`J4J5`): 16 PASS and 0 FAIL, `docs/evidence/SC-5/journeys-apple-run.txt`, with a run record (date, commit, APK, device). The returning identity signs in straight to Today and no second account is created.
- `journeys-run.txt` now has a run record at its top (APK sha256, build commit, time window from the two commits around it).
- Flag-on A-08 capture, labelled "flag on, not shipped": `sheets/A-08-targets-estimates-flag-on-not-shipped.png`, from an `estimates` APK variant (sha256 `474bd8e981d787faf54bfc62bd14038556cde1ba999c9bf771285c16a7333f83`, built from `c7b4e23`), `tools/estimates-capture.sh`, 6 PASS. It shows the constant chooser and weight field but no estimate card, because no inputs were entered.

**What went wrong, so you can weigh the evidence.** I could not get a clean full re-run of J1 to J5 in attempt 2. The emulator's System UI repeatedly raised an "isn't responding" dialog over the app, and two of my re-runs overlapped on the one emulator (my mistake: I started a run before the previous one had exited). I stopped them, kept none of their output, and restored the committed attempt-1 captures (the failed runs had overwritten them in the working tree; a backup of the overwritten files is in my scratchpad only) before regenerating the sheets. `tools/journeys.sh` now hides emulator error dialogs for the run (and I set the setting back to 0 afterwards), waits for each onboarding step, guards against that dialog, and can run one section alone. J1 to J3 have therefore not been re-run with the current script; their evidence is the attempt-1 run, 57 PASS, on the same APK. If you want J1 to J5 in one clean run, restart the emulator first (I may not: `adb emu kill` is off limits) and run `zsh docs/evidence/SC-5/tools/journeys.sh fitlog_sc5_replay <apk>`.

**Main moved and was merged (never rebased).** Main went from cd9546e to 3731d2f during attempt 2. `git merge main` conflicted in `apps/mobile/src/data/MemberProvider.tsx` (the cross-lane file I touched) and in `apps/mobile/src/lib/i18n/en.ts` and `hi.ts`. Resolution: SC-5's gate, recovery and first-run wiring kept; main's `emptyMemberData()` kept (main added `recipes` and `favourites` to `MemberData`); both i18n spreads kept (`authEn` and `foodEn`, `authHi` and `foodHi`). The merge commit is `89dd65d`. My `member-provider-wiring.test.tsx` built a literal cache with the old fields and no longer type-checked; it now uses `emptyMemberData()` with every assertion unchanged. Because of the merge, HEAD contains main's app changes that are not in the evidence APK (033765b); the journeys were not re-run on a build of the merged HEAD. Request for the data lane and the integrator: nothing further, but note the merged `MemberProvider.tsx` differs from the file the APK was built from.

**Gates (attempt 2, at the merged HEAD, after the test fix).**

| Gate           | Command                                                                                                            | Result                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Quality gates  | `pnpm check`                                                                                                       | exit 0: 109 Jest suites, 2189 tests passed; coverage ratchet, Prettier, typecheck, lint with zero warnings, plan build check |
| Native export  | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0                                                                                                                       |
| Backend suites | not re-run                                                                                                         | no backend code in my diff; attempt 1's results stand                                                                        |

An earlier attempt-2 `pnpm check` failed typecheck on that test (`TS2322`, the wider `MemberData`); fixed as above, not by loosening a type. I did not re-run the three review sub-agents in attempt 2: the attempt-2 diff is evidence, scripts, docs, the merge resolution and one test type fix.
