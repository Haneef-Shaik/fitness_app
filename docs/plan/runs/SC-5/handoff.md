# SC-5 Auth and onboarding: handoff (attempt 1, with Attempt 2 and Attempt 3 sections at the end)

Branch `plan/sc-5-auth-onboarding`, lane S3 Design. Main was merged in at `a8e4ff3` (merge commit `93d437c`), then fast-forwarded to `02c94c8` in attempt 3 (docs-only changes to the plan files; no app code). I did not change the goal status and wrote nothing to the acceptance ledger.

## Build under test

- Final evidence APK: built from `93d437cebaf2ce05fa25b7c7e1552b82e6a8f5db` (the merge of main `a8e4ff3` into SC-5) with `docs/evidence/SC-5/tools/build-apk.sh`, which is the SC-5 adaptation of `docs/evidence/MS-2/build-apks.sh` that bakes the replay API URL and the fake-issuer URL: 52,627,677 bytes, SHA-256 `e46f42c4d1834568a1ae698a1c7cdd55684addc7d792d4bee39d24388062394b`. Every commit after `93d437c` changes docs and evidence only (the `02c94c8` merge brought plan docs, nothing under `apps/` or `packages/`), so this APK matches the app code at the final HEAD.
- `apps/mobile/package.json`: the build script restores it; `git diff main...HEAD -- apps/mobile/package.json` is empty.
- Attempt 1's APK (built from `033765b`, sha256 `0f6c2e46b1fbda1b1b56ba29f9e2b67dbda5aa652201e53dd839548b780f0920`) is superseded; its run output is kept in `docs/evidence/SC-5/earlier-runs/`.
- Emulator `emulator-5556` (Android 14, AVD fitlog-ms2, rebooted before the final run, 100% text), local Supabase replay `fitlog_sc5_replay` (ports 569xx, built from commit `93d437c`'s `supabase/`, 33 migrations; HEAD now has 34, and the later G17.api-fix1 migration `20261212090600_g17_derived_uuid.sql` arrived from main by the merge and is not in the replay; it adds one private UUID helper and redefines the gym import, finance, lifecycle and command functions, and touches nothing in auth or onboarding), Mailpit as the mail catcher, and a local fake OIDC issuer for Google and Apple. I left `emulator-5556` running.

## Done when

1. Met. Email sign-up, verify, log in, reset (J1, J2), Google and Apple sign-up and sign-in (the provider journeys) run on the release APK against local auth: `docs/evidence/SC-5/journeys-run.txt`, ONE clean full run J1 to J5 on the final APK, 74 PASS and 0 FAIL (J1 25, J2 13, J3 20, J4 4, J5 12), driven by `tools/journeys.sh` and `tools/drive.mjs`. J5 is the returning Apple sign-in. Provider journeys use the local fake issuer only, no real Google or Apple credential. The native Google and Apple SDK sign-in sources are not built (they need owner credentials); only the GoTrue provider path is proved.
2. Met. Resume after a kill: before activation (same step, draft name and date of birth restored), after activation (units, experience, schedule, goal, body), at A-08. The Apple account resumes at units after a kill. An under-18 date of birth is refused with a plain message and nothing is stored (PRD 5.2; the server also refuses with 22023). Journeys plus Jest (`onboarding-gate`, `eligibility-screen`).
3. Met. `TARGET_ESTIMATES_ENABLED` (`EXPO_PUBLIC_TARGET_ESTIMATES === '1'`) is off by default. Jest `targets-flow.test.ts` and `first-run-offers.test.tsx` prove no estimate card or control with the flag off and that manual targets always save. On the device A-08 showed no estimate controls and the DB row was `manual` (2400/150/250/70). Mutation guard `flag-default-on.txt` shows the test fails if the default flips on.
4. Met, under the box's wording of 6 Dec 2026 ("Each screen is captured in both themes in docs/evidence/SC-5/: the Dark build beside its Dark Figma frame, and the Light build on the same sheet checked against the same tokens (the Figma file has no Light frames for the A-xx screens; the owner accepted this on 6 Dec 2026)"). `docs/evidence/SC-5/sheets/` has 23 sheets (22 plus the flag-on A-08). Each shows Figma Dark, Build Dark and Build Light; there is no Figma Light panel because the Figma file has no Light frame of any A-xx screen. The Light build is checked against the Momentum Light tokens by `docs/evidence/SC-5/tools/light-token-check.py`, output `docs/evidence/SC-5/light-token-check.txt`: token chain 30 roles compared, 0 differ (4 Figma-only variables listed, not counted); pixels 141 rows, 141 PASS, 0 FAIL at a tolerance of 2 of 255 per channel, at least 300 pixels per surface. Negative control (Dark captures against the Light tokens): 119 failures, `light-token-check-negative-control.txt`. Limit: this proves each listed role colour is rendered on each Light screen, not that a given widget uses a given role; translucent tints and system bars are not checked. The build differs from Figma far more than "spacing, some chrome" (attempt 1 understated it); the full screen-by-screen list is in `docs/evidence/SC-5/README.md`.

## Acceptance evidence

- Journeys: `docs/evidence/SC-5/journeys-run.txt`, 74 PASS, 0 FAIL, one clean run on the final APK above (run record at its top: date, commit `93d437c`, APK sha256, device).
- AC16 and DEC-14 evidence lives here and in the journeys and Jest suites only. Neither is last-proved by SC-5, so no ledger write.
- Sheets: attempt 1 opened 12 of 22. In attempt 2 I opened all 22 plus the flag-on A-08 sheet, and wrote what differs on each into `docs/evidence/SC-5/README.md`.
- Backend suites on my own replay (25+ migrations, including the G16 ones): `verify-identity` 37 checks, `verify-onboarding` 29 checks, `verify-auth-email` 10 checks, all passed. I did not run the MB-1 provider suite or `replay-project.mjs verify`, because no backend code changed.

## Gates

- Attempt 1's gates are superseded by the Attempt 2 table at the end (`pnpm check` exit 0, 119 suites, 2384 tests, and the native export exit 0 at the final merged HEAD).
- `node --test scripts/backend/*.test.mjs` for my scripts: 11 tests pass (attempt 1).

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
- Light Figma frames for the A-xx screens do not exist in the file; the owner accepted checking the Light build against the Light tokens instead (see Attempt 3).
- The Figma deviations listed screen by screen in `docs/evidence/SC-5/README.md`.
- Not proven: no physical phone was used (`emulator-5556` only), iOS was not run, and only 100% text size was tested (Android emulator), so accessibility at larger text sizes is unchecked.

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

Verifier findings addressed, in the coordinator's order. Box 4 was left open at the end of attempt 2 and closed by the owner's decision in attempt 3 (below); boxes 1 to 3 are unchanged.

**Box 4, Light partners (finding 1).** I probed the Figma file read-only through a sonnet sub-agent: `get_metadata` on every page, `get_variable_defs` on the Dark and Light swatch frames, the `get_screenshot` schema and `get_design_context` on A-02. Result: the file has a Light variable mode, and Light copies of other screens (page 02 B-01, H-01, I-01, N-01; and H-08a, K-07c, O-08a), but no Light frame of any A-xx screen anywhere. `get_screenshot` takes no mode or theme parameter (nodeId, fileKey, sessionId, maxDimension, contentsOnly, enableBase64Response). A Light render would need a variable mode applied to a frame or a copy, which is an edit to the owner's file, so I did not do it. One Figma call hit the Starter-plan MCP rate limit ("You've reached the Figma MCP tool call limit on the Starter plan"); retries worked. The Light token values are saved in `docs/evidence/SC-5/figma/light-tokens.md`. Attempt 1's statement "Light frames do not exist" was wrong as written (the Light mode exists, the A-xx Light frames do not) and `figma/INDEX.md` ("not checked") is corrected.

**Decision for the owner (box 4), as offered in attempt 2.** Options: (1) accept Dark-only Figma partners (the Light build panels stay beside a Dark frame, labelled so); (2) export Light frames of the A-xx screens yourself into `docs/evidence/SC-5/figma/<code>-light.png`; (3) approve a scratch copy in your Figma file for me to apply the Light mode to and screenshot. I did not claim box 4 met then. The owner took option 1 on 6 Dec 2026 (see Attempt 3).

**Disclosure (finding 2).** New `docs/evidence/SC-5/README.md`: build commit and APK sha256, run records, which screens have no Figma frame (A-07c, declined notices, the error and state screens, the plan builder), which Figma frames were not built (A-01, A-11 to A-13b), and the screen-by-screen difference list. The A-02 differences the verifier listed hold (no phone button, a much smaller hero, the language chip under the subtitle, "I already have an account" an outlined button), and there are more: A-03 has no Name field or terms checkbox; A-04 and A-05a lack the phone option and field icons; A-05b has no close X or strength sentence; A-06 has no envelope badge or "Open email app"; A-07b has no back, Skip, Week starts on or Language rows; A-07d has five stacked goals and no Pace; A-07e has height plus three activity cards; A-07f asks a day count, not weekdays, with no time-of-day or reminder rows and ends at step 4 of 6; A-08 has four empty fields; A-09 has no starters; A-10 has one button and no plan summary; A-14 asks one switch for both documents and shows the label "development-2026-10-17". Defects I saw and did not fix: "Show password" touches its field with no gap; the Dark A-10 badge is low contrast; the A-08 flag-on note reads "add: the constant, weight." All are listed in the README.

**Review of sheets (finding 3).** All 22 sheets opened and described, including the 10 attempt 1 did not open. Sheets read Figma Dark, Build Dark, Build Light. `tools/sheet.py` adds a Figma Light panel if `figma/<code>-light.png` ever exists.

**Box 1 gap and extras (finding 4).**

- Returning Apple sign-in: `journeys.sh` has a new J5 (new Apple account finished through onboarding, signed out, signed in again with the same identity: straight to Today, no second account). It passes in the clean full run (12 PASS).
- `journeys-run.txt` is now the clean full run and prints a run record at its top (date, commit, APK sha256, device).
- Flag-on A-08 capture, labelled "flag on, not shipped": `sheets/A-08-targets-estimates-flag-on-not-shipped.png`, from an `estimates` APK variant (sha256 `474bd8e981d787faf54bfc62bd14038556cde1ba999c9bf771285c16a7333f83`, built from `c7b4e23`), `tools/estimates-capture.sh`, 6 PASS. It shows the constant chooser and weight field but no estimate card, because no inputs were entered.

**The clean full run (coordinator's request).** Main moved twice during attempt 2 (to `3731d2f`, then to `a8e4ff3` with G16.app), so I merged main twice (`89dd65d`, then `93d437c`; never rebased) and built the APK from the final merged HEAD `93d437c`: 52,627,677 bytes, sha256 `e46f42c4d1834568a1ae698a1c7cdd55684addc7d792d4bee39d24388062394b`. I first built from the earlier merge and ran part of the journeys on it (34 PASS, 0 FAIL up to J2), then stopped that run when main moved again; nothing from it is kept. The final run was on a rebooted `emulator-5556` (`adb -s emulator-5556 reboot`, waited for `sys.boot_completed`), one script at a time with no overlap, against a fresh replay built from commit `93d437c`'s `supabase/` (33 migrations; the 34th, from main, is described in Build under test): **J1 to J5, 74 PASS, 0 FAIL** (J1 25, J2 13, J3 20, J4 4, J5 12). No System UI dialog interfered. No journey failed on the merged HEAD, so no regression fix was needed and no app code changed beyond the merge resolutions. The earlier attempt-2 runs that failed (emulator System UI "isn't responding" dialogs, and two of my runs overlapping on the one emulator, my mistake) are not used; the attempt-1 run and an Apple-only run are kept under `docs/evidence/SC-5/earlier-runs/` for history only. `tools/journeys.sh` now hides emulator error dialogs for the run (setting restored to 0 afterwards), waits for each onboarding step, guards against that dialog and can run one section alone. The package.json restore is done by `build-apk.sh`; `git diff main...HEAD -- apps/mobile/package.json` is empty.

**Captures and sheets.** The clean run retook every capture and I regenerated all sheets from them. I re-opened A-10, A-09 build-own-plan and A-14 under-18 after regenerating; they match what I recorded, with one correction: the Dark under-18 status bar that looked unreadable in attempt 1's capture is normal in the clean-run capture, so that was a capture artefact and the defect is withdrawn from the README. The other 19 sheets I did not re-open after this regeneration (I opened all 22 earlier in attempt 2 on attempt 1's captures of the same screens).

**Main merged (never rebased).** Conflicts: `apps/mobile/src/data/MemberProvider.tsx` (the cross-lane file I touched) and `en.ts`/`hi.ts` at the first merge; `en.ts`/`hi.ts` at the second (G16.app added `workspaceEn`/`workspaceHi`). Resolution: SC-5's gate, recovery and first-run wiring kept; main's `emptyMemberData()` kept (it gained `recipes` and `favourites`); the `authEn`, `workspaceEn` and `foodEn` spreads (and the Hindi ones) all kept. My `member-provider-wiring.test.tsx` now uses `emptyMemberData()` with every assertion unchanged. Request for the integrator: the merged `MemberProvider.tsx` differs from the file attempt 1's APK was built from; the final APK above was built from the merged file.

**Gates (attempt 2, at the final merged HEAD `93d437c`).**

| Gate           | Command                                                                                                            | Result                                                                                                                       |
| -------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Quality gates  | `pnpm check`                                                                                                       | exit 0: 119 Jest suites, 2384 tests passed; coverage ratchet, Prettier, typecheck, lint with zero warnings, plan build check |
| Native export  | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0                                                                                                                       |
| Journeys       | `zsh docs/evidence/SC-5/tools/journeys.sh fitlog_sc5_replay <apk>`                                                 | 74 PASS, 0 FAIL, J1 to J5, final APK, one clean run                                                                          |
| Backend suites | not re-run                                                                                                         | no backend code in my diff; attempt 1's results stand                                                                        |

I did not re-run the three review sub-agents in attempt 2: the attempt-2 diff is evidence, scripts, docs, merge resolutions and one test type fix (no app code beyond the merges). Teardown: `replay-auth.mjs stop` left 0 `sc5` containers and 0 volumes; the mint server was stopped; `emulator-5556` left running with the final APK.

## Attempt 3 (owner decision on box 4, 6 Dec 2026)

The owner approved box 4 option 1 and the box was reworded (quoted in Done when, row 4). This attempt is docs and evidence only.

- Merged `main` (now `02c94c8`) into the branch, no rebase. It was a fast-forward: the previous head `42bb0c685ba07877a86c0100fb31df2ebe53c139` is an ancestor, and `git diff --stat 42bb0c6..HEAD -- apps packages` is empty at the merge, so app code is unchanged and I did not rebuild the APK or re-run the journeys. The evidence APK and `journeys-run.txt` (74 PASS) from `93d437c` stand. `apps/mobile/package.json` is unchanged versus main.
- Rewrote `docs/evidence/SC-5/README.md` to the new wording: what each sheet shows (Figma Dark, Build Dark, Build Light), the owner's decision recorded in place of the three options, no sentence saying a Light Figma frame exists or is awaited. The Figma probe facts stay (they explain why there are no Light frames).
- Made "checked against the same tokens" true by measurement: `tools/light-token-check.py` samples the real pixel colours of each Light capture for background, surface, text, accent and error where the screen draws them, and compares them with the Momentum Light tokens from the repo token source (and the Figma Light variables saved in `figma/light-tokens.md`). Result: 0 token differences, 141 of 141 pixel rows PASS, tolerance 2 per channel, never loosened. An early version reported 6 false findings because it chose the most frequent colour near a token instead of the nearest; I fixed the picking, not the tolerance. Findings reported honestly: none from the final run; the informational list shows non-token colours (for example `#666562` in 22 captures) that look like border, icon and disabled-text tones, which the script does not claim to check. I did not read `docs/22` by script; I spot-read its Light values (surface, primary, primaryContainer, onPrimaryContainer) and they agree with the token source.
- `tools/sheet.py`: the Build Light panel label now reads "checked against Light tokens" instead of "no Figma Light frame exists"; all 23 sheets were regenerated from unchanged captures. I opened `A-04-login.png` afterwards; I did not re-open the other 22.
- Not done: no Figma edit, no variable mode applied, no Light Figma frame. No new review sub-agents were run: the diff since the last review is docs, a Python evidence script and regenerated sheets, with no product code.

Gates for attempt 3, run after the last content commit (`d8f6b90`; the only later commit is this gate record):

| Gate          | Command                                                                                                            | Result                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Quality gates | `pnpm check`                                                                                                       | exit 0: 119 Jest suites, 2384 tests passed; plan build check (116 goals) matches GOALS.md  |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0                                                                                     |
| Token check   | `python3 -I docs/evidence/SC-5/tools/light-token-check.py`                                                         | exit 0: 0 token differences, 141 of 141 pixel rows PASS (negative control on Dark: exit 1) |
| Journeys      | not re-run                                                                                                         | merge brought no app code; the 74 PASS run on the `93d437c` APK stands                     |
