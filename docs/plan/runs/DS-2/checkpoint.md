# Checkpoint — DS-2 · Type ramp and fonts

| Field | Value |
|---|---|
| Attempt | 2 (orchestrator), 2–3 Dec 2026 |
| Branch | `plan/ds-2-type-ramp`, from `main` `5255e35`, with attempt 1's checkpoint commit `03bbb4b` merged in (`cbee7d3`) |
| State | Implementation done; device captures in progress; handoff next |

## Steps done (attempt 2)

1. Merged attempt 1's work; all mobile gates green on the merge.
2. `textStyleFor` is the one variant-to-style path; `AppText` (new `lang` prop) and `Field` use the
   theme's Devanagari styles (attempt 1's request R1, this lane's file). Unused `hindiFonts` removed.
3. QA-only `TypeSpecimen` (`src/ui/`), shown by the root layout only in a bundle built with
   `EXPO_PUBLIC_TYPE_SPECIMEN=1`. `.gitignore` ignores `apps/mobile/android/` and `ios/`.
4. Typography lint guard hardened (attempt 1's R2, typography entry only), with six bypass fixtures.
5. Release build on the API 34 emulator ("before"): at `font_scale 2.0` line heights went through
   Android 14's non-linear converter, uncapped; 8 of 41 samples had ink on their line-box edges.
6. Fix (D6): the theme scales size and line height by one capped factor from the system `fontScale`
   (read once in `ThemeProvider`); `AppText` and `Field` set `allowFontScaling={false}`.
7. Mutation checks M9–M15 on this branch (see handoff).

## Next

- Finish the "after" captures (1.0 and 2.0), run `edgecheck.py`-style edge-ink check, write
  `docs/evidence/DS-2/android-text-scaling.md`, copy the chosen captures into `docs/evidence/DS-2/`.
- Root `pnpm check`, Expo export, reviewers' follow-ups, handoff.

## Surprises

- `expo prebuild` output fails `processReleaseResources`: `app.config.ts` sets no splash image, so
  `drawable/splashscreen_logo` is missing. Worked around in the ignored native project only.
- The "after" run at 1.0 hit an ANR during a swipe (input dispatch timed out); under investigation.
