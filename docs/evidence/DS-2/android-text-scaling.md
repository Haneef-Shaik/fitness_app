# DS-2 box 3 · English and Devanagari at 100% and 200% on an Android release build

**Result: pass.** On a release build, every ramp step renders its English and Hindi sample (and the
figure steps their figures) with no glyph reaching the edge of its line box, at 100% and 200% system
text, in dark and light: 42 samples × 2 edges × 4 runs, 336 of 336 edges clean, on two builds: the
final app code `ef6347c`, and again on `98e17df` after main (`b22b61a`) was merged in. The first release
build (before the fix below) failed the same check at 200% on 8 of 84 edges.

## Build and device

| Item | Value |
|---|---|
| App code | branch `plan/ds-2-type-ramp`: commit `ef6347c`, then **`98e17df`** (main `b22b61a` merged in: CT-1, G14.app, QA-2, PL-1, Expo 57.0.34; regenerated with `prebuild --clean`). The first build ("before") was commit `9d08c57`; an intermediate build of `44e4a3d` gave the same clean result |
| Native project | `pnpm --filter @fitlog/mobile exec expo prebuild --platform android --no-install` (CI=1), not committed (`apps/mobile/android/` is git-ignored) |
| Build | `EXPO_PUBLIC_TYPE_SPECIMEN=1 NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` with JDK 17. **Release variant, Hermes, minified JS, signed with the debug keystore** that prebuild configures for `release` (local evidence only, not a store build) |
| Local-only build workarounds (not committed) | `app.config.ts` has no `android.package`, so prebuild ran with a temporary `android: { package: 'dev.fitlog.local' }` (reverted after prebuild); `app.config.ts` sets no splash image, so a 1 dp transparent `res/drawable/splashscreen_logo.xml` was added to the generated project to pass `processReleaseResources` |
| APK | `ef6347c`: 50,983,938 bytes, SHA-256 `5be158fd…41cd90`. `98e17df`: 51,007,578 bytes, SHA-256 `a74b188f67a77db2d5425e0f0c07c681149540f9bd7b007cbc7f86d224860938`, reinstalled over the app DS-1 had put on the shared emulator (`lastUpdateTime` 2026-12-03 08:06:07) |
| Device | Android Emulator AVD `fitlog-test`: Android 14 (API 34), arm64-v8a, 1080 × 2400 px, 420 dpi (2.625 px/dp, 411 × 914 dp) |
| Text size | `adb shell settings put system font_scale 1.0` and `2.0` (restored to 1.0 afterwards); app force-stopped and relaunched after each change |
| Theme | `adb shell cmd uimode night yes` / `no` (restored afterwards) |
| Date | 2–3 Dec 2026 (`ef6347c` runs 3 Dec 00:28–00:38 IST; `98e17df` runs 3 Dec 08:06–08:15 IST, shared lock held throughout) |

## What is on screen

The build flag makes the root layout render `TypeSpecimen` (`apps/mobile/src/ui/TypeSpecimen.tsx`)
instead of the app; a normal build never shows it (`root-layout-gate.test.tsx`, and the flag is
inlined: the default `expo export` bundle does not contain the name `EXPO_PUBLIC_TYPE_SPECIMEN`). The
specimen renders every one of the 24 ramp steps through `AppText`, the production text component:

- each word step twice: English (`welcome` / `welcomeBody`, Latin capitals and g j p y descenders) and
  Hindi (`welcomeBody`, `freezeRejected` अस्वीकृत, `cancel` रद्द करें, `thigh` जाँघ: reph, ृ below
  the base, the stacked conjunct द्द, chandrabindu, ि ी े ै ों matras);
- each figure step with `1,00,000 · 142.5 · 12:45`;
- each sample on a tinted box, which is its line box;
- a label above each step with the rendered size/line height for both scripts, and a header with the
  system `fontScale`, so each capture states its own scale.

## Method

`docs/evidence/DS-2/probes/capture-specimen.sh` takes the shared emulator lock, then for each theme
and scale relaunches the app and pages through the specimen (`input swipe` 900 px per page) until the
screen stops changing. Each page has a `screencap` PNG and a `uiautomator dump` XML. The XML gives the
pixel bounds of every sample by its testID (`specimen-<en|hi|figures>-<variant>`).

`docs/evidence/DS-2/probes/edge-ink.py` then checks every sample's top two and bottom two pixel rows,
on any page where that edge is on screen, for text pixels (luminance more than 60 from the box tint).
Ink in an edge row means a glyph reaches the line box edge, where it can be cut or touch the next
line. The check is a positive control too: it finds the clipping in the first build.

| Run | Samples | Edges checked | Edges with ink |
|---|---|---|---|
| First build, dark, 100% | 42 | 84 | 0 |
| **First build, dark, 200%** | 42 | 84 | **8**: titleLarge en bottom (26 px), titleLarge hi top (277), headlineSmall en bottom (28), headlineSmall hi top (87), bodyLarge hi top (113), bodySmall en bottom (6), labelMedium en bottom (9), numberSmall figures bottom (6) |
| Fixed build, dark, 100% | 42 | 84 | 0 |
| Fixed build, dark, 200% | 42 | 84 | 0 |
| Fixed build, light, 100% | 42 | 84 | 0 |
| Fixed build, light, 200% | 42 | 84 | 0 |
| Merged build `98e17df`, dark, 100% / 200% | 42 / 42 | 84 / 84 | 0 / 0 |
| Merged build `98e17df`, light, 100% / 200% | 42 / 42 | 84 / 84 | 0 / 0 |

Visual check of the same pages: no wrapped Hindi lines overlap, matras and below-base marks sit
inside their boxes, small text visibly doubles at 200% (bodyLarge 16 → 32 dp) and `numberHero` stays
at 112/120 dp, so the figures fit the 411 dp screen.

## What the first build showed, and the fix

At `font_scale 2.0` the first build's specimen labels (11/16, `maxFontSizeMultiplier` 1, one line)
measured 28.2 dp tall, against 16 dp at 1.0 (uiautomator bounds ÷ 2.625). React Native 0.86 on the new
architecture converts `lineHeight` with `PixelUtil.toPixelFromSP` and no cap
(`TextAttributeProps.lineHeight`), and Android 14 converts sp non-linearly (16 sp → 28 dp at 2.0).
Font size takes its own path through the same curve, capped. Line boxes therefore shrank relative to
their text: the 8 edges above.

Decision D6: the theme applies the system text size itself. `textStyleFor` scales size and line
height by one factor, `min(fontScale, cap)` per variant, from the `fontScale` that `ThemeProvider`
reads once; `AppText` and `Field` render with `allowFontScaling={false}`. Text still follows the
user's setting (small text doubles), and the line-box ratios that `font-files.test.ts` proves at 1×
now hold at every scale.

## Captures in this folder

`captures/` keeps a subset of the pages (the full runs stayed in the session scratchpad): PNG and
uiautomator XML for each.

| File | Shows |
|---|---|
| `compare-titleLarge-200pct-before-after.png` | titleLarge, 200%, first build (left: descenders and matras on the box edges) and fixed build (right) |
| `before-scale2.0-p03/p04` | first build, dark, 200%: headlineSmall and titleLarge |
| `dark-scale1.0-p01/p05/p08/p10` | fixed, dark, 100%: display, title, label and figure steps |
| `dark-scale2.0-p01/p03/p13/p18/p22/p24` | fixed, dark, 200%: displayLarge, display/headline, titleLarge, body, labels, numberHero |
| `light-scale1.0-p01/p05`, `light-scale2.0-p13/p24` | fixed, light, 100% and 200% |
| `final-dark-scale2.0-p13/p24`, `final-light-scale2.0-p13/p24` | merged build `98e17df`, 200%: titleLarge/headlineSmall and labels/figures (header on p01 of each run reads `fontScale 2`) |

Re-run the check on them: `python3 -I docs/evidence/DS-2/probes/edge-ink.py docs/evidence/DS-2/captures dark-scale2.0`
(the subset covers fewer samples than the full runs above; all its edges are clean, and the two
`before-` pages show 4 inked edges).

## Not covered

- One device class: an API 34 emulator. A low-end physical Android (PRD §23.1, QA-11's reference
  models) was not available.
- Raw React Native `Text` outside `AppText` (tab labels in the two tab layouts, `ReceiptScreen`) still
  scales natively; see the handoff.
- One ANR (input dispatch timed out, 5.5 s) occurred once while paging the 100% specimen on the
  intermediate `44e4a3d` build, with the host under load (load average about 8). It did not recur in any later run (the
  rest of that session at 200%, a 100% rerun, and two full sets of four runs, the last on the final
  build, and the four `98e17df` runs): the emulator's `am_anr` count for the app stayed at 1 (the
  entry is the 00:00 IST one).
