# Checkpoint — DS-1 · Colour tokens and theme

attempt 3 · branch `plan/ds-1-colour-tokens` · rebased onto main `28e4630` (3 Dec 2026, via `4280463`; the
old-to-new hash map is in the handoff). It contains the earlier attempt's checkpoint, `f545370` (formerly `77f565d`).

## Steps done

1. **Attempt 2.** All three boxes were met:
   - the palette, the contrast matrix and the wired guard;
   - the release cache fix, the app id and splash, and the tab colours;
   - Today in Dark and Light on a release build, beside Figma page 02.
2. **Attempt 3, verifier box 1.** The onboarding consent Switch's off track was in `outlineVariant`, at
   2.09:1 and 1.92:1 on surface.
   - Fixed in the UI, test first:
     - the off track is `outline` on Android and iOS (`ios_backgroundColor`);
     - the thumb is `onSurface` when off and `primary` when on;
     - the pairs are pinned in `contrast.test.ts`;
     - a guard keeps `outlineVariant` out of UI code.
   - Mutations S1 to S6 are recorded in the handoff.
3. **Attempt 3, G1 recount.** Unwiring the guard fails 17 of 114 colour-guard tests, re-run on the final
   suite.
4. **Rebase and gates.** Rebased onto main `4280463`, then onto `28e4630` (QA-9).
   - `pnpm exec prettier --write` was run on the 27 touched JavaScript and TypeScript files.
   - The wired colour guard is pinned in QA-9's reviewed ESLint config text.
   - `pnpm check`, including the coverage ratchet, and the native export are green on the final tree.
   - The handoff is updated.

## Next step

None for DS-1. It is ready for verification.

## Surprises

- On iOS the Switch's off track is painted from `ios_backgroundColor`; `trackColor.false` is only its
  border.
- In Light, a `primary` thumb is 1.50:1 on an `outline` track, and no role works as an on track beside it.
