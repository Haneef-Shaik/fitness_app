# SC-5 checkpoint (attempt 1)

Branch `plan/sc-5-auth-onboarding`, main merged at baba723. Emulator: `emulator-5556` (AVD fitlog-ms2) only.

## Done
- Orientation (card, PRD 5, MB-1 handoff, MS-2 README).
- Figma frames read by sub-agent: `docs/evidence/SC-5/figma/` (17 PNGs, Dark only, A-xx frames of page 06; index + notes). Light variants do not exist as frames.
- Pure logic + tests: `features/auth/auth-rules.ts`, `targets-flow.ts` (DEC-14 flag `EXPO_PUBLIC_TARGET_ESTIMATES`, default off). Mutation check 1 saved in `docs/evidence/SC-5/mutations/`.
- Screens: AuthFlow (A-02/03/04/05a/06), NewPasswordScreen (A-05b), EligibilityScreen (A-14/A-07a), SetupStepScreen (A-07b-f), OnboardingGate, FirstRunOffers (A-08/09/10), auth-copy.ts (en/hi, Hindi unreviewed), MemberProvider wiring (minimal), provider-sign-in + fake-credentials (gated by EXPO_PUBLIC_AUTH_FAKE_OIDC_URL).
- Tests: 11 auth suites + updated root-language, profile-language, contrast scan, consent switch tests. All mobile jest green at last full run.

## Next
1. Full `pnpm check`; fix formatting/lint/coverage ratchet.
2. More mutation checks (each guard), record outputs in `docs/evidence/SC-5/mutations/`.
3. Replay: generalise `scripts/backend/replay-project.mjs` (project `fitlog_sc5_replay`, ports 569xx, fake issuer port, own refusal of 564xx/553xx), fake provider mint endpoint (sibling script), tests.
4. Build Android release APK against replay (copy MS-2 build-apks.sh into docs/evidence/SC-5/), journeys on emulator-5556: email sign-up/verify (Mailpit), sign-in, reset, Google, Apple, resume after kill (before and after activation), under-18.
5. Captures both themes beside Figma frames in docs/evidence/SC-5/.
6. Reviews (sonnet sub-agents), gates, handoff.

## Known gaps to state in handoff
- A-09 starter programmes: no clone RPC / CT-1 catalogue not wired; screen offers Build my own + Later only.
- A-07 vs server contract: setup steps are units/experience/schedule/goal/body (no sex/weight/targets mode/reminders/pace); activity is 3 levels vs formula's 5; weight only asked on A-08 with flag on.
- A-14 in Figma says under-18 keep the app; PRD 5.2 + card say refused. Built per PRD.
- Native Google/Apple SDK sources not built (owner credentials).
- MS-2 seed-users activate with the legacy RPC so they land in setup now (setup_step default 'units').
