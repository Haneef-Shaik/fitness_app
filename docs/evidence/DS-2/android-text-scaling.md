# DS-2 box 3 · English and Devanagari at 100% and 200% on an Android release build

**Result (attempt 3): pass, on the bundled faces.** On a release build of `f1d7357`, every ramp step
renders its English and Hindi samples (figure steps their figures), plus a one-word identity sample
per script, in the bundled faces and with no glyph reaching the edge of its line box, at 100% and
200% system text, in dark and light: 84 samples × 2 edges × 4 runs, **672 of 672 edges clean**, and
**202 of 202 one-line samples** (all 42 identity samples in every run) at the ink width the bundled
face gives their text: 116 of 116 Latin and figure samples, which a substituted face fails, and 86 of
86 Hindi samples, which are width-consistent only (see the limit under Method).

**Correction.** The attempt 2 builds (`ef6347c`, `98e17df`) passed the edge check (336/336) but drew
every weight-700 style in a system fallback face, not the bundled one (verifier finding; see "Bold
fell back to a system face" below). Their edge results are kept as history; they do not prove box 3
for the bundled bold faces. The first release build (before the text-scaling fix) failed the edge
check at 200% on 8 of 84 edges.

## Build and device

| Item | Value |
|---|---|
| App code | **attempt 3: `f1d7357`** (main `e25dbd0` merged; bold by family only; identity samples). History: `ef6347c`, then `98e17df` (main `b22b61a` merged in: CT-1, G14.app, QA-2, PL-1, Expo 57.0.34; regenerated with `prebuild --clean`). The first build ("before") was commit `9d08c57`; an intermediate build of `44e4a3d` gave the same clean result |
| Native project | `pnpm --filter @fitlog/mobile exec expo prebuild --platform android --no-install --clean` (CI=1), not committed (`apps/mobile/android/` is git-ignored). Attempt 3: `app.config.ts` now has `android.package` `com.fitlog.app` and a splash image (DS-1), so no workaround; one local edit, `extraPackagerArgs = ["--reset-cache"]` in `android/app/build.gradle`, because Metro's cache key does not include `EXPO_PUBLIC_` values (a flag=1 export without `--clear` reused the flag-less transform). The APK's bundle was checked to hold the specimen (`specimen-id-en-` found) |
| Build | `EXPO_PUBLIC_TYPE_SPECIMEN=1 NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` with JDK 17. **Release variant, Hermes, minified JS, signed with the debug keystore** that prebuild configures for `release` (local evidence only, not a store build) |
| Local-only build workarounds, attempt 2 only (not committed) | `app.config.ts` had no `android.package`, so prebuild ran with a temporary `android: { package: 'dev.fitlog.local' }` (reverted after prebuild); `app.config.ts` sets no splash image, so a 1 dp transparent `res/drawable/splashscreen_logo.xml` was added to the generated project to pass `processReleaseResources` |
| APK | **`f1d7357`: 51,023,637 bytes, SHA-256 `1bf45fbed64db4cbfc1ebdc9df3582859c7560e816f0f6637251cd6c58c01d85`**, installed over DS-1's app (`lastUpdateTime` 2026-12-03 08:47:07); its 7 `.ttf` hash-match the 4 registered packages. History: `ef6347c`: 50,983,938 bytes, SHA-256 `5be158fd…41cd90`. `98e17df`: 51,007,578 bytes, SHA-256 `a74b188f67a77db2d5425e0f0c07c681149540f9bd7b007cbc7f86d224860938`, reinstalled over the app DS-1 had put on the shared emulator (`lastUpdateTime` 2026-12-03 08:06:07) |
| Device | Android Emulator AVD `fitlog-test` (`emulator-5554`; the capture script refuses any other device): Android 14 (API 34), arm64-v8a, 1080 × 2400 px, 420 dpi (2.625 px/dp, 411 × 914 dp) |
| Text size | `adb shell settings put system font_scale 1.0` and `2.0` (restored to 1.0 afterwards); app force-stopped and relaunched after each change |
| Theme | `adb shell cmd uimode night yes` / `no` (restored afterwards) |
| Date | 2–3 Dec 2026 (attempt 3 runs 3 Dec 08:48–09:00 IST, shared lock held; `ef6347c` runs 3 Dec 00:28–00:38 IST; `98e17df` runs 3 Dec 08:06–08:15 IST, shared lock held throughout) |

## What is on screen

The build flag makes the root layout render `TypeSpecimen` (`apps/mobile/src/ui/TypeSpecimen.tsx`)
instead of the app; a normal build never shows it (`root-layout-gate.test.tsx`, and the flag is
inlined: the default `expo export` bundle does not contain the name `EXPO_PUBLIC_TYPE_SPECIMEN`). The
specimen renders every one of the 24 ramp steps through `AppText`, the production text component:

- each word step twice: English (`welcome` / `welcomeBody`, Latin capitals and g j p y descenders) and
  Hindi (`welcomeBody`, `freezeRejected` अस्वीकृत, `cancel` रद्द करें, `thigh` जाँघ: reph, ृ below
  the base, the stacked conjunct द्द, chandrabindu, ि ी े ै ों matras);
- each figure step with `1,00,000 · 142.5 · 12:45`;
- per step, a one-word identity sample in each script (`cancel`: Cancel, रद्द करें; figures `142.5`),
  which stays on one line at 200% (`specimen-id-<en|hi|figures>-<step>`);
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

`docs/evidence/DS-2/probes/font-identity.py` (attempt 3) checks the face. For every one-line sample
fully on screen it shapes the sample's text with HarfBuzz and the bundled `.ttf` the theme names for
that step and script, at the rendered size from the step's label, and compares the resulting ink
width with the measured one (columns with text pixels). Pass: within max(4 px, 2.5%). Largest
deviation in the attempt 3 runs: +2.3% (bodySmall identity, 98 px against 95.8). A substituted face
is several times further off: on the `98e17df` captures the bold Latin samples measure 7% narrower
(Roboto Bold) and the bold figures 11% wider than the bundled faces, and 6 samples fail at 100%.
Limit: for Hindi the system fallback face is also Noto Sans Devanagari, so widths match either way;
the Hindi bold fix rests on the theme test plus the same mechanism as the Latin faces.

| Run (`f1d7357`) | Edge check: samples / edges / inked | Font identity: Latin + figures (identity-proven) | Hindi (width-consistent) |
|---|---|---|---|
| dark, 100% | 84 / 168 / 0 | 33 / 33 | 25 / 25 |
| dark, 200% | 84 / 168 / 0 | 25 / 25 | 18 / 18 |
| light, 100% | 84 / 168 / 0 | 33 / 33 | 25 / 25 |
| light, 200% | 84 / 168 / 0 | 25 / 25 | 18 / 18 |

Each run also passes the probe's coverage rule: every identity sample was checked on one line,
fully on screen (exit 0). The probe exits 1 when nothing is checked (a wrong prefix) and on the
`98e17df` captures (6 Latin and figure samples off).

Earlier builds (edge check only; the main samples, not the identity rows):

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

## Bold fell back to a system face (attempt 2 builds), and the fix

The theme paired each weight-named family (`GoogleSansFlex_700Bold`) with `fontWeight: '700'`.
expo-font registers each face in Android's NORMAL typeface slot only, and React Native's
`ReactFontManager` maps a weight of 700 or more to the BOLD slot; the lookup misses and Android
creates a system typeface instead. Since attempt 3 the family alone names the weight on Android and
the web (`typography.ts` `styleFor`; `typography.test.ts › never pairs a weight-named family with a
fontWeight on android`), and iOS keeps the matching weight. The identity check above shows the
bundled faces on the device.

## What the first build showed, and the text-scaling fix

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
| `a3-dark-scale1.0-p01`, `a3-light-scale1.0-p01` | attempt 3, 100%: display steps with identity rows |
| `a3-dark-scale2.0-p01/p10/p17/p30`, `a3-light-scale2.0-p01/p30` | attempt 3, 200%: displayLarge, headlineLarge, titleLarge Hindi, labelSmallEmphasized and numberHero identity rows |
| `compare-titleLarge-200pct-before-after.png` | titleLarge, 200%, first build (left: descenders and matras on the box edges) and fixed build (right) |
| `before-scale2.0-p03/p04` | first build, dark, 200%: headlineSmall and titleLarge |
| `dark-scale1.0-p01/p05/p08/p10` | fixed, dark, 100%: display, title, label and figure steps |
| `dark-scale2.0-p01/p03/p13/p18/p22/p24` | fixed, dark, 200%: displayLarge, display/headline, titleLarge, body, labels, numberHero |
| `light-scale1.0-p01/p05`, `light-scale2.0-p13/p24` | fixed, light, 100% and 200% |
| `final-dark-scale2.0-p13/p24`, `final-light-scale2.0-p13/p24` | merged build `98e17df`, 200%: titleLarge/headlineSmall and labels/figures (header on p01 of each run reads `fontScale 2`) |

Re-run the checks on them: `python3 -I docs/evidence/DS-2/probes/edge-ink.py docs/evidence/DS-2/captures a3-dark-scale2.0`
and `python -I docs/evidence/DS-2/probes/font-identity.py "$PWD" docs/evidence/DS-2/captures a3-dark-scale2.0 subset`
(uharfbuzz and Pillow; 9 of 9 one-line samples at the bundled width). On the attempt 2 pages
(`dark-scale1.0`) the same probe fails 3 of 11: the fallback bold. For the edge check on attempt 2 pages:
`… edge-ink.py docs/evidence/DS-2/captures dark-scale2.0`
(the subset covers fewer samples than the full runs above; all its edges are clean, and the two
`before-` pages show 4 inked edges).

## Not covered

- One device class: an API 34 emulator. A low-end physical Android (PRD §23.1, QA-11's reference
  models) was not available.
- Raw React Native `Text` outside `AppText` (tab labels in the two tab layouts, `ReceiptScreen`) still
  scales natively; see the handoff.
- Build cache: babel-preset-expo inlines `EXPO_PUBLIC_` values, but Metro's transform cache key did
  not include them, so a normal build after a specimen build could reuse the specimen layout (code
  review, attempt 3; reproduced). `apps/mobile/metro.config.js` now keys the cache on the flag:
  specimen export with a cleared cache 2 hits for `specimen-id-`, then a normal export on the warm
  cache 0, then a specimen export on the warm cache 2.
- During the first attempt 3 capture a phone was plugged into the host; adb refused every command
  ("more than one device"), nothing reached the phone, and the run was discarded. The capture script
  now pins `ANDROID_SERIAL` to the emulator and refuses any device that is not `fitlog-test`.
- One ANR (input dispatch timed out, 5.5 s) occurred once while paging the 100% specimen on the
  intermediate `44e4a3d` build, with the host under load (load average about 8). It did not recur in any later run (the
  rest of that session at 200%, a 100% rerun, and two full sets of four runs, the last on the final
  build, and the four `98e17df` runs): the emulator's `am_anr` count for the app stayed at 1 (the
  entry is the 00:00 IST one).
