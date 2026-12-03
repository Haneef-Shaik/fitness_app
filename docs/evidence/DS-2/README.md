# DS-2 · Type ramp and fonts — evidence

Sections 1–3 were written in attempt 1 (branch `codex/fitlog-ds2-type`, base `c8a5d57`, 27 Oct 2026)
and re-checked in attempt 2 (branch `plan/ds-2-type-ramp`, 2 Dec 2026): the tests they cite pass on
this branch. Environment: macOS worktree, Node 22, pnpm 10.27.0, `pnpm install --frozen-lockfile` (no
package or lockfile change), React Native 0.86.3, Expo 57. The device evidence for box 3 (Android
release build at 100% and 200%) is in [android-text-scaling.md](android-text-scaling.md); it changed
how text scales (§4).

## 1 · The ramp in the tokens (box 1)

Source: `apps/mobile/src/theme/tokens.ts` (`typeScale`, `fontFiles`, `fontScaling`,
`devanagariLineHeightRatio`), built by `apps/mobile/src/theme/typography.ts`. Pinned by
`src/theme/__tests__/typography.test.ts`. Sizes and line heights are dp; the 200% columns are what
`textStyleFor` renders: size and line height times the variant's cap
(`theme.maxFontSizeMultiplier[variant]`), applied by the theme (D6), not by native scaling.

| Variant | Latin size / line | Weight · family | Hindi line (Noto Sans Devanagari) | Cap | At 200%: size / line |
|---|---|---|---|---|---|
| displayLarge | 56 / 68 | 700 · Google Sans Flex Bold | 92 (Bold) | 1.58 | 88.5 / 107.4 |
| displayMedium | 44 / 52 | 700 · GSF Bold | 72 (Bold) | 1.74 | 76.6 / 90.5 |
| displaySmall | 36 / 44 | 700 · GSF Bold | 60 (Bold) | 1.84 | 66.2 / 81.0 |
| headlineLarge | 32 / 40 | 700 · GSF Bold | 52 (Bold) | 1.89 | 60.5 / 75.6 |
| headlineMedium | 28 / 36 | 700 · GSF Bold | 48 (Bold) | 1.95 | 54.6 / 70.2 |
| headlineSmall | 24 / 32 | 700 · GSF Bold | 40 (Bold) | 2 | 48 / 64 |
| titleLarge | 22 / 28 | 600 · GSF SemiBold | 36 (Bold) | 2 | 44 / 56 |
| titleMedium | 16 / 24 | 600 · GSF SemiBold | 28 (Bold) | 2 | 32 / 48 |
| titleSmall | 14 / 20 | 600 · GSF SemiBold | 24 (Bold) | 2 | 28 / 40 |
| bodyLarge | 16 / 24 (iOS 17 / 24) | 400 · GSF Regular | 28 (Regular) | 2 | 32 / 48 |
| bodyMedium | 14 / 20 | 400 · GSF Regular | 24 (Regular) | 2 | 28 / 40 |
| bodySmall | 12 / 16 | 400 · GSF Regular | 20 (Regular) | 2 | 24 / 32 |
| labelLarge / …Emphasized | 14 / 20 | 600 / 700 · GSF | 24 (Bold) | 2 | 28 / 40 |
| labelMedium / …Emphasized | 12 / 16 | 600 / 700 · GSF | 20 (Bold) | 2 | 24 / 32 |
| labelSmall / …Emphasized | 11 / 16 | 600 / 700 · GSF | 20 (Bold) | 2 | 22 / 32 |
| numberHero | 112 / 120 | 700 · Roboto Condensed Bold | figures stay Latin | 1 | 112 / 120 |
| numberXL | 72 / 80 | 700 · RC Bold | — | 1.37 | 98.6 / 109.6 |
| numberLarge | 48 / 52 | 700 · RC Bold | — | 1.68 | 80.6 / 87.4 |
| numberMedium | 32 / 36 | 700 · RC Bold | — | 1.89 | 60.5 / 68.0 |
| numberSmall | 22 / 28 | 700 · RC Bold | — | 2 | 44 / 56 |
| numberXS | 16 / 20 | 700 · RC Bold | — | 2 | 32 / 40 |

The seven original variant names are aliases and render as before (`display`→displayMedium,
`headline`→headlineLarge, `title`→titleLarge, `body`→bodyLarge, `label`→labelLarge,
`caption`→bodySmall, `number`→numberLarge). The only visible change is `display`'s line height,
48 → 52, because 44/48 is below the 1.15 ratio Google Sans Flex descenders need (§2).

Decisions taken here, not read from Figma (the Figma connector was not available in this session):
docs/22 §4 fixes the sizes only. Line heights follow M3 on a 4 dp grid, except Display Large (68
instead of 64, measured below). Weights reuse the existing tokens (display/headline 700, title/label
600, body 400) because the bundled files are 400/600/700 only. Figma line-height parity is unverified.

## 2 · Measurements from the bundled font files

Method: the sfnt tables of each `.ttf` the app bundles are read directly: `head`, `hhea`, `OS/2`,
`cmap` (formats 4 and 12), `loca` and `glyf`. The same parser runs in the tests
(`src/theme/__tests__/font-file.ts`). Sample text per role is in `font-files.test.ts` (`SAMPLES`).
To re-print the metric columns: `node docs/evidence/DS-2/probes/font-facts.mjs "$PWD/apps/mobile"`.

| File | unitsPerEm | Ascent / descent used (em) | USE_TYPO_METRICS | usWeightClass | Sample glyph top / bottom (em) |
|---|---|---|---|---|---|
| GoogleSansFlex_400Regular | 2000 | 0.966 / 0.286 | yes (typo = hhea) | 400 | 0.801 / −0.232 (English) |
| GoogleSansFlex_600SemiBold | 2000 | 0.966 / 0.286 | yes | 600 | measured in test |
| GoogleSansFlex_700Bold | 2000 | 0.966 / 0.286 | yes | 700 | 0.810 / −0.234 (English) |
| RobotoCondensed_700Bold | 2048 | 0.928 / 0.244 (hhea) | no | 700 | 0.721 / −0.179 (figures) |
| NotoSansDevanagari_400Regular | 1000 | 0.896 / 0.408 | yes | 400 | 0.896 / −0.274 (Hindi) |
| NotoSansDevanagari_700Bold | 1000 | 0.896 / 0.408 | yes | 700 | 0.896 / −0.279 (Hindi) |

What the tests derive from these numbers:

- **Weights are real.** Each file's `usWeightClass` equals its token weight, so no weight is
  synthesised from a lighter file.
- **Correction (attempt 3).** Attempt 2 said here that naming the file's weight in `fontWeight`
  meant Android never substitutes bold. That was wrong on the device: expo-font registers each face
  in Android's NORMAL typeface slot only, and React Native maps `fontWeight` 700 and above to the
  BOLD slot, so every weight-700 style fell back to a system face (Roboto Bold for words and
  figures; the system Devanagari face for Hindi). Since attempt 3 the family alone names the weight
  on Android and the web (no `fontWeight`; `typography.test.ts › never pairs a weight-named family
  with a fontWeight on android`), and iOS keeps the matching weight. The device check is
  `probes/font-identity.py` (`android-text-scaling.md`).
- **React Native's Android line box.** `CustomLineHeightSpan` (RN 0.86) splits
  `lineHeight − (ascent + descent)` in half above and below, so a short line box trims both ends.
  For every Latin, figure and Hindi style, the box keeps the sample's tallest and deepest glyphs inside it.
- **This caught Display Large.** At 56/64, English descenders overflowed the trimmed box by about
  0.14 dp (RED run recorded in the handoff), so it is now 56/68. The words floor is 1.15.
- **Hindi.** Every Hindi line box is at least Noto Sans Devanagari's ascent + descent (1.304 em). The
  1.6 ratio leaves at least 0.16 em of half-leading at each end (headlineLarge 52/32 is the tightest)
  for matras and below-base marks.
- **Limits.** Glyph bounds are measured per code point, **unshaped**. Conjuncts and stacked marks that
  Devanagari shaping substitutes can reach the font's bounding box (Noto: +1.347 / −0.547 em), which
  is beyond these bounds. Only device captures prove shaped Hindi.

## 3 · What the app actually bundles (box 2)

`pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android` lists exactly
these font assets (re-run on `98e17df`, after the main merge: same 7):

```
@expo-google-fonts/google-sans-flex/400Regular/GoogleSansFlex_400Regular.ttf (132KB)
@expo-google-fonts/google-sans-flex/600SemiBold/GoogleSansFlex_600SemiBold.ttf (133KB)
@expo-google-fonts/google-sans-flex/700Bold/GoogleSansFlex_700Bold.ttf (133KB)
@expo-google-fonts/material-symbols/400Regular/MaterialSymbols_400Regular.ttf (971KB)
@expo-google-fonts/noto-sans-devanagari/400Regular/NotoSansDevanagari_400Regular.ttf (221KB)
@expo-google-fonts/noto-sans-devanagari/700Bold/NotoSansDevanagari_700Bold.ttf (222KB)
@expo-google-fonts/roboto-condensed/700Bold/RobotoCondensed_700Bold.ttf (146KB)
```

**Release APK (attempt 2).** The APK's 7 `.ttf` resources (obfuscated names under `res/`) were
hashed with `unzip -p … | shasum -a 256` and matched against `node_modules/@expo-google-fonts`: they
are exactly the 7 files above, from the 4 registered packages, and nothing else. Checked on the
`ef6347c` and `98e17df` APKs, and on the attempt 3 APK of `f1d7357` (SHA-256 `1bf45fbe…c01d85`):
7 of 7 hashes match, none extra. Bundled is not the same as drawn: attempt 2's bold styles fell back to
system faces on the device (§2, correction); `android-text-scaling.md` checks the drawn faces.

Material Symbols was not in the earlier inventory. `expo-router`'s Android native-tabs icon converter
imports `expo-symbols`, which bundles it. Its Apache-2.0 licence is now in the repo, and it is in the
registry as a transitive dependency.

| Font | Licence | Notice in repo (`apps/mobile/`) | Registry (`src/theme/font-licences.ts`) |
|---|---|---|---|
| Google Sans Flex 0.4.6 | OFL-1.1 | `assets/licenses/google-sans-flex-OFL.txt` | direct · copyright: none in shipped notice |
| Roboto Condensed 0.4.2 | OFL-1.1 | `assets/licenses/roboto-condensed-OFL.txt` | direct · Copyright 2011 The Roboto Project Authors |
| Noto Sans Devanagari 0.4.1 | OFL-1.1 | `assets/licenses/noto-sans-devanagari-OFL.txt` | direct · Copyright 2022 The Noto Project Authors |
| Material Symbols 0.4.50 | Apache-2.0 | `assets/licenses/material-symbols-Apache-2.0.txt` (new) | transitive (expo-symbols) |

Each notice is byte-identical to the `LICENSE_FONT` its package ships. This was checked with
`git diff --no-index` and is enforced by `font-licences.test.ts`. The Google Sans Flex notice has no
copyright line because the licence the package ships has none. Whether upstream (google/fonts)
carries one could not be checked from a primary web source in this session (no web tool). It is
left for DEC-16.

## 4 · Text scaling: measured on Android 14, and the fix

`maxFontSizeMultiplier` is 2 up to 24 dp and tapers linearly to 1 at 100 dp, so hero figures stay on
screen. Attempt 1 flagged a risk it could not settle without a device: React Native 0.86 converts
`fontSize` and `lineHeight` separately through `PixelUtil.toPixelFromSP`
(`TypedValue.applyDimension(COMPLEX_UNIT_SP, …)`), and on Android 14+ that conversion is non-linear.

**Measured (attempt 2, API 34 emulator, release build).** At `font_scale 2.0`, a one-line 11/16
specimen label with a cap of 1 measured 28.2 dp tall (16 dp at 1.0), and titleLarge English descenders
and Hindi matras met the edges of their tinted line boxes. So on the new architecture
(`TextAttributeProps.lineHeight`):

- the line height goes through Android's non-linear converter (16 sp → 28 dp at 2.0, not 32);
- it ignores `maxFontSizeMultiplier` (the label's cap of 1 did not hold its line height);
- the font size is converted on its own curve, so line boxes shrink relative to the text as it grows.

Details, captures and numbers: [android-text-scaling.md](android-text-scaling.md).

**Fix (decision D6).** `textStyleFor(theme, variant, script, fontScale, cap?)` scales size and line
height by one factor, `min(fontScale, cap)`. `ThemeProvider` reads the system `fontScale` once
(`useWindowDimensions`), and `AppText` and `Field` render that style with `allowFontScaling={false}`.
This is not an opt-out of text scaling: the system size is applied by the theme, linearly, on both
platforms, so the ratios the font-file tests prove at 1× hold at every scale. Tests:
`text-style.test.ts`, `app-text.test.tsx`, `field-type.test.tsx`, and the existing
`typography.test.ts` ordering and ratio checks (whose linear model is now what Android renders).
Raw `Text` outside `AppText` still scales natively (see the handoff's "Found for other goals").
