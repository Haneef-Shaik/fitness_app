# DS-4 checkpoint (attempt 1, branch plan/ds-4-component-kit)

## Done
1. Imported the paused WIP (worktree agent-a7b052bd58a5ddb3a) read-only, by file copy. The harness refused
   `git -C <other worktree>`, so the files were compared with plain `diff -r`. Main moved from aba9608 only in
   `apps/mobile/src/data/**` and the root `package.json`, none of which the WIP touches, so a straight copy of
   the WIP's files equals applying its diff. Committed as `wip(DS-4): import paused component-kit work`.
   No secrets or media in it. The one added dependency is `@expo-google-fonts/material-symbols-rounded`
   (Apache-2.0, notice ships in `assets/licenses/`).
2. Verified the import: `pnpm install --frozen-lockfile` is clean; the existing ui, theme and motion suites pass.
   The imported `kit-contract.test.tsx` did NOT run as imported: the AsyncStorage mock was missing, and `Icon`,
   `ShapeBadge` and `ProgressRing` were not exported from `src/ui/index.ts`.

3. Components built test-first, all in `apps/mobile/src/ui/` with tests in `src/ui/__tests__/`: WavyProgress (+ wave-path),
   AiProposalCard, ButtonGroup, Chip, Banner, ListRow, Sheet, Dialog (+ Scrim), StatePanel; state tests for AppButton (96/56
   exact) and Card/Choice/Header/Icon/ShapeBadge/ProgressRing/Field/Screen; `kit-contract.test.tsx` covers all 20 exports.
   Mutation checks run (see handoff). `pnpm exec jest src/ui` 638 pass, tsc clean.

## Next (updated)
- Gallery (`EXPO_PUBLIC_KIT_GALLERY=1` flag in root layout + metro cacheVersion + root-layout-gate tests), i18n keys en+hi,
  `pnpm check`, native export + `.hbc` grep, reviews, Android release build + capture (emulator `fitlog-test` is booted; serial
  emulator-5554), handoff.

## Next (original, superseded)
- Fix the kit contract (AsyncStorage mock, index exports), then test-first the missing components: WavyProgress,
  ButtonGroup, AiProposalCard, Chip, ListRow, Sheet, Dialog, Banner and the 19.3 state blocks. Add explicit
  logger size tests (96 / 56), the gallery (flag `EXPO_PUBLIC_KIT_GALLERY=1` in the root layout, like DS-2's
  specimen), i18n en+hi, gates, reviews and the Android capture.

## Notes
- Emulator: AVD `fitlog-test` (API 34 arm64) exists. DS-2's procedure (prebuild, `assembleRelease`, JDK 17 at
  /opt/homebrew/opt/openjdk@17) is in docs/plan/runs/DS-2/handoff.md and
  docs/evidence/DS-2/probes/capture-specimen.sh.

## Final (attempt 1)
4. Gallery, i18n, reviews and fixes done (`fdf90c7`, `fd94ad0`, `fe505be`). Release APK built from `fe505be`, captured on
   emulator `fitlog-test`, both themes, 11 pages each (`c79e07c`). `pnpm check` exit 0 (55 suites, 1465 tests) and native
   export exit 0 on that code. Handoff written: `docs/plan/runs/DS-4/handoff.md`. Nothing left to resume; next is the verifier.
