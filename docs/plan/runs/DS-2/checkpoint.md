# Checkpoint — DS-2 · Type ramp and fonts

| Field | Value |
|---|---|
| Attempt | 3 (orchestrator), 2–3 Dec 2026 |
| Branch | `plan/ds-2-type-ramp`, from `main` `5255e35`, with attempt 1's checkpoint commit `03bbb4b` merged in (`cbee7d3`) |
| State | Done: implementation, device evidence and handoff; awaiting verification |

## Steps done (attempt 2)

1. Merged attempt 1's work; all mobile gates green on the merge.
2. `textStyleFor` is the one variant-to-style path; `AppText` (new `lang` prop) and `Field` use the
   theme's Devanagari styles (attempt 1's request R1, this lane's file). Unused `hindiFonts` removed (back
   in step 10, derived from `fontFiles`, for main's Hindi screen test).
3. QA-only `TypeSpecimen` (`src/ui/`), shown by the root layout only in a bundle built with
   `EXPO_PUBLIC_TYPE_SPECIMEN=1`. `.gitignore` ignores `apps/mobile/android/` and `ios/`.
4. Typography lint guard hardened (attempt 1's R2, typography entry only), with six bypass fixtures.
5. Release build on the API 34 emulator ("before"): at `font_scale 2.0` line heights went through
   Android 14's non-linear converter, uncapped; 8 of 41 samples had ink on their line-box edges.
6. Fix (D6): the theme scales size and line height by one capped factor from the system `fontScale`
   (read once in `ThemeProvider`); `AppText` and `Field` set `allowFontScaling={false}`.
7. Mutation checks M9–M15 on this branch (see handoff).

8. Review follow-ups: `useTextStyle` hook, Field honours caller scaling props, guard catches
   negative / `as` / `satisfies` / nested-conditional literals, gate waits for fonts (M16–M20).
9. Final release build of `ef6347c`, captured dark and light at 1.0 and 2.0: 336/336 line-box edges
   clean. Evidence note, captures and probes in `docs/evidence/DS-2/`. Handoff written.

10. Merged main (`b22b61a`, which includes `4280463`: CT-1, G14.app, QA-2, PL-1); conflicts in
    `_layout.tsx` (specimen gate + main's `LanguageProvider`) and `.gitignore`. Fitted main's new
    checks: `hindiFonts` re-derived from `fontFiles`; specimen capture labels built by functions.
    A `useLocale` subscription was tried and reverted (`98e17df`): it let the style lead the text.
11. Rebuilt the release APK on the merged HEAD, reinstalled it (DS-1 had replaced the app), and
    re-ran the four capture runs: 336/336 edges clean on `98e17df`. Final gates green.
12. Merged main `28e4630` (QA-9). Specimen labels baselined with approval; copy-literal scan follows
    same-file function calls (test-first, M23–M27); Prettier on touched files; reviewed ESLint config
    text updated in `lint-scope.mjs`. `pnpm check` exit 0 (493 tests, ratchet met); export OK.
    No rendered change, so no new APK.
13. Merged main `e25dbd0` (DS-1): ESLint config and QA-9 pin carry both guards; `pnpm check` exit 0
    (1075 mobile tests); export OK.
14. Attempt 3 (verifier failed box 3): bold by family only on Android/web (D9); specimen out of
    normal bundles (inline flag, require in branch, Metro cache keyed on the flag); identity samples
    and `font-identity.py`; rebuilt `f1d7357`, recaptured: 672/672 edges, 116/116 Latin+figure faces.

## Next

- Verification by the goal verifier (handoff `docs/plan/runs/DS-2/handoff.md`).

## Surprises

- `expo prebuild` output fails `processReleaseResources`: `app.config.ts` sets no splash image, so
  `drawable/splashscreen_logo` is missing. Worked around in the ignored native project only.
- One ANR on an intermediate build under host load; not reproduced in later runs.
- `src/app/(member)/_layout.tsx` is web only; native builds use `_layout.native.tsx`.
