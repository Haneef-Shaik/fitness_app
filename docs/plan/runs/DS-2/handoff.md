# Handoff — DS-2 · Type ramp and fonts        attempt 3 · `plan/ds-2-type-ramp` · code `999599d` (main `e25dbd0` merged; handoff commit follows)

**Outcome claimed.** Words (Google Sans Flex), figures (Roboto Condensed) and Hindi (Noto Sans
Devanagari) each have their licensed typeface and the full Momentum ramp in the tokens, behind a
hardened lint guard; every bundled font's licence is in the repo and the licence registry; and on an
Android 14 release build every ramp step renders English and Hindi at 100% and 200% without clipping,
after a fix attempt 2 found necessary (text now scales size and line height together), in the
bundled faces (attempt 3 fix: on Android and the web the family alone names the weight).

**Attempt 3, against the attempt 2 verdict (box 3 failed).**
- *Bold fell back to a system font on Android* (15 of 24 steps): fixed in `typography.ts`
  `styleFor` (`fontWeight` only on iOS), test first, mutation M28/M29. Rebuilt and recaptured; new
  probe `font-identity.py` shows the bundled faces on the device. README §2 corrected.
- *The specimen shipped in both Hermes bundles*: the root layout now compares the inlined flag
  literally and requires the module only inside that branch; normal export 0 hits, flag export 2
  (positive control). The code review then found, and I reproduced, that Metro's cache key ignored
  the flag, so a normal build after a specimen build reused the specimen layout:
  `apps/mobile/metro.config.js` keys the cache on it (M30).

Attempt 1's work (branch `codex/checkpoint-2026-11-02-ds2-type`, commit `03bbb4b`) was merged in as
`cbee7d3` and re-verified here. Its supervision records (`final-…`, `review-stop-…`) were removed from
`docs/evidence/DS-2/`.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| The ramp (Display 56/44/36, numbers up to 112) is in the tokens with tests, and the lint guard rejects a literal font size or family (seen to fail) | yes | **Ramp:** `apps/mobile/src/theme/tokens.ts` `typeScale` (24 steps); `typography.test.ts › has the display, headline, title, body, label and figure sizes from docs/22 §4` asserts `[56, 44, 36]` and `[112, 72, 48, 32, 22, 16]`. **Guard:** `apps/mobile/eslint.config.js` typography entry; `src/theme/__tests__/typography-guard.test.ts` lints 15 planted forms (17 tests) against the real config in `src/ui`, `src/features` and `src/app` (plain, `StyleSheet.create`, inline JSX, template, quoted key, conditional, nested conditional, `\|\|` fallback, negative, `as`/`satisfies`, `fontWeight`, `letterSpacing`) and accepts theme tokens. **Seen to fail:** M1/M1b, M16, M17 below (on the final six-alternative selector, removing `fontFamily` fails 5 named tests and removing `fontSize` fails 7; the original one-line selector fails all 6 bypass fixtures). Run: `pnpm --filter @fitlog/mobile exec jest --runInBand src/theme` → `Test Suites: 7 passed, 7 total` / `Tests: 176 passed, 176 total` (3 Dec 2026, before the main merge; the full suite on the final code is in Gates) |
| Each bundled font's licence file is in the repo and listed in the in-app licences data | yes | `apps/mobile/assets/licenses/` (4 notices) and `apps/mobile/src/theme/font-licences.ts` (4 entries). `font-licences.test.ts` checks: every `@expo-google-fonts` package in `pnpm-lock.yaml` is registered at its locked version; each notice is byte-identical to the `LICENSE_FONT` its package ships; the root layout loads exactly the registered text fonts. **Release artifact:** the attempt 3 release APK's (`f1d7357`) 7 `.ttf` resources (as the `ef6347c` and `98e17df` ones') hash-match exactly the 7 files of the 4 registered packages (`docs/evidence/DS-2/README.md` §3). `expo export` lists the same 7 |
| English and Devanagari samples render at 100% and 200% text on an Android release build without clipping (`docs/evidence/DS-2/`) | yes | `docs/evidence/DS-2/android-text-scaling.md` (attempt 3): release APK of app code **`f1d7357`** (Hermes, minified, debug-signed for local evidence; SHA-256 `1bf45fbe…c01d85`; bundle checked to hold the specimen), installed over DS-1's app on the API 34 emulator `fitlog-test`, dark and light, `font_scale` 1.0 and 2.0, all 24 steps in English and Hindi plus a one-word identity sample per step and script. **Edges** (`probes/edge-ink.py`): 84 samples × 2 edges × 4 runs, **672/672 clean**. **Faces** (`probes/font-identity.py`, HarfBuzz-shaped ink width of the bundled `.ttf` vs the measured ink, ±max(4 px, 2.5%)): **116/116 Latin and figure samples** at the bundled face's width (all identity samples checked in every run; largest deviation +2.3%); Hindi 86/86 width-consistent (the system Devanagari face is also Noto, so Hindi is not identity-proven by width). Negative control: the attempt 2 `98e17df` captures fail the probe (Latin bold 7% narrower, figures 11% wider). Later commits change only the Metro cache key, tests and docs, not rendering. Captures `docs/evidence/DS-2/captures/a3-*` |

## Acceptance evidence

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-16 · Font and seed-content rights before the stores (DS-2, CT-1, G14.data, QA-5; MS-5) | macOS worktree + release APK on API 34 emulator, 2–3 Dec 2026 | font half: 4 font packages / 7 files bundled, all registered, notices byte-identical to the shipped licences | `font-licences.test.ts`; `docs/evidence/DS-2/README.md` §3 (APK hash match) | **No**, DS-2 is not the last prover. Open for the row: the Google Sans Flex notice has no copyright line because the shipped licence has none; confirm upstream (google/fonts) from a primary source |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Frozen install | `pnpm install --frozen-lockfile` | done after merging main, no lockfile change |
| Root check | `pnpm check` (QA-9 coverage ratchet, touched-file Prettier, lint-scope, type-suppression) | on `999599d`, 3 Dec: exit 0. `Coverage ratchet verified. Mobile … statements 36.19, branches 31.17, functions 27.44, lines 49.96` (unchanged, met); `Formatting verified: the 30 touched JavaScript and TypeScript files match Prettier 3.6.2 … Base: main@e25dbd0344c5`; ESLint config as reviewed; `Design rules verified: … fitlog-colors/no-literal-color is wired …`; mobile `Test Suites: 39 passed, 39 total` / `Tests: 1078 passed, 1078 total`; other suites `# fail 0`; `plan.json and board.html match GOALS.md` |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --clear --platform ios --platform android --output-dir .expo/export-native` | on `999599d`: `iOS Bundled … (1580 modules)`, `Android Bundled … (1708 modules)`, 7 `.ttf` assets, `Exported: .expo/export-native`. **Specimen absent** (`LC_ALL=C /usr/bin/grep -a -c` on each `.hbc`): `TypeSpecimen` 0, `specimen-en-` 0, `specimen-id-` 0, `SpecimenRow` 0, in iOS and Android. Positive control: `EXPO_PUBLIC_TYPE_SPECIMEN=1 … export --clear` → `specimen-id-` 2 in the Android `.hbc`. Cache: flag export (cleared) 2 → normal export, warm cache 0 → flag export, warm cache 2. (Attempt 2's "no file contains EXPO_PUBLIC_TYPE_SPECIMEN" could not fail: the name is inlined away, and the grep used then misread binary files.) |
| Android release build | `expo prebuild --platform android --no-install --clean` (app.config.ts now has `com.fitlog.app` and a splash image; local `extraPackagerArgs = ["--reset-cache"]`), then `EXPO_PUBLIC_TYPE_SPECIMEN=1 NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` (JDK 17), shared lock held with a trap | `f1d7357`: gradle exit 0, APK 51,023,637 bytes `1bf45fbe…c01d85`, `adb install -r` Success; captures above |
| Backend | `pnpm backend:test` | not required: no `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` change |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| Card "Existing work" (002) | GSF, Roboto Condensed, Noto Sans Devanagari bundled with OFL notices | Held, incomplete: Material Symbols (Apache-2.0) also ships, via expo-router → expo-symbols; attempt 1 added its notice and entry |
| Attempt 1 handoff | Ramp, registry, tests M1–M8 | Held: all its tests pass on this branch; M1 re-run here. Its RN-source reading of Android text scaling was right, and the device showed the risk was real (see D6) |
| Attempt 1 requests R1 (AppText Hindi styles) and R2 (guard selector) | Addressed to other lanes | Both files are S3's (`src/ui/`) or the typography entry only of `eslint.config.js`; done here. DS-1's checkpoint (`77f565d`) adds its colour guard at the top and bottom of that file, not near this entry |
| QA-1 (Done) | Mobile gates baseline | Held |

## Mutation checks

Each: back up, break, run the named test, restore; `git status` clean afterwards.

| # | Guard → how broken | Test that failed |
|---|---|---|
| M1 | lint: `fontFamily` removed from every alternative of the final selector (re-run 3 Dec on this HEAD) | `typography-guard.test.ts › rejects a font family …`, `… inside StyleSheet.create …`, `… in an inline JSX style …`, `… a font family in a template literal …`, `… a font family as a fallback …` (5 failed of 17) |
| M1b | lint: `fontSize` removed from every alternative (same run) | `› rejects a font size …`, `… StyleSheet.create …`, `… inline JSX style …`, `… under a quoted key …`, `… in a conditional …`, `… with as or satisfies …`, `… in a nested conditional …` (7 failed of 17) |
| M2–M8 | attempt 1 (ramp size, faux bold, Hindi line box, cap, registry version, loader, notice fidelity) | see attempt 1's record; the guarded code is unchanged and its tests pass here; re-run on this branch: M2 (displayMedium 44→45 fails `› has the display, headline … sizes from docs/22 §4`), M4 (Hindi ratio 1.6→1.2 fails `font-files.test.ts › gives every Hindi style on android a line box at least …`), M5 (`fixedFromSize` 100→200 fails `› grows larger display text … stops at 100 dp`), M7 (tdd-guide; licence-inventory test fails). M3, M6, M8 not re-run (code unchanged) |
| guard bypass | original one-line selector (main) | 6 bypass fixtures fail (`template literal`, `quoted key`, `conditional`, `fallback`, `font weight`, `letter spacing`) |
| M9 | AppText: `allowFontScaling={false}` removed (native scaling back) | `app-text.test.tsx › scales size and line height together itself instead of through native scaling` |
| M10 | AppText: system text size ignored | 3 failed incl. `› doubles body text and holds hero figures at their cap` |
| M11 | AppText: `lang` ignored | `› lets a caller set the language of one run of text, whatever the app locale` |
| M12 | TypeSpecimen: Hindi row loses `lang="hi"` | `type-specimen.test.tsx › sets displayLarge … when the app locale is en` (and every word step) |
| M13 | `textStyleFor`: line height not scaled | `text-style.test.ts › scales displayLarge size and line height by the same capped factor at 200% text` (every variant) |
| M14 | `isTypeSpecimenBuild`: any non-empty flag | `type-specimen.test.tsx › is off unless … exactly 1`; `root-layout-gate.test.tsx › renders the app when the flag is anything but exactly 1` |
| M15 | Field: Hindi input set Latin | `field-type.test.tsx › sets typed Hindi in the Devanagari body style …` |
| M16 | lint: negative/`as`/`satisfies` alternative removed | `› rejects a negative letter spacing`, `› … as const`, `› … as or satisfies` |
| M17 | lint: nested-conditional alternative removed | `› rejects font sizes in a nested conditional` |
| M18 | Field: caller cap / `allowFontScaling` ignored | `field-type.test.tsx › honours a caller cap, and no scaling when the caller turns font scaling off, as AppText does` |
| M19 | ThemeProvider: `fontScale` fixed at 1 | 5 failed incl. `app-text.test.tsx › follows a change of system text size while the app is running` |
| M23 | scan: calls not followed in rendered positions | `copy-literals.test.ts › follows calls to same-file functions into the literals they return (DS-2)` (1 failed of 29) |
| M24 | scan: returns inside nested functions followed | same test (1 failed) |
| M25 | scan: recursion guard (`seen`) removed | same test (1 failed) |
| M26 | baseline: an unapproved DS-2 entry added to the JSON | `› has no user-facing literal beyond the shrink-only baseline`, `› baselines only other lanes’ screens…`, `› holds only entries from the pinned original 13…` (3 failed) |
| M27 | scan: calls not followed in option/spread/display-call positions | `› follows calls into the option objects, spread props and display-call arguments they return (DS-2)` (seen red before the fix) |
| M28 | `styleFor`: `fontWeight` re-added on Android and web | `typography.test.ts › never pairs a weight-named family with a fontWeight on android…`, `… on web…`, `› keeps the original variant names…`, `› sets Hindi words in Noto Sans Devanagari…` (4 failed of 22) |
| M29 | `styleFor`: `fontWeight` dropped on iOS | `› names on iOS only weights that have a bundled file, each with its own weight` (1 failed) |
| M30 | `metro.config.js`: flag removed from `cacheVersion` | `root-layout-gate.test.tsx › keys the Metro transform cache on the specimen flag…` (1 failed of 6) |
| M31 | root layout: static import of the specimen / flag via a function (attempt 2 form) | `› reaches the specimen only through an inline flag comparison…` (red before the fix) |
| M32 | font-identity probe on the attempt 2 captures (fallback bold) | exit 1: `dark-scale1.0` 6 Latin/figure samples off; on a missing prefix: exit 1, `nothing was checked` |
| M22 | `useTextStyle` subscribes to the app language (`useLocale`), the change tried and reverted after the main merge | `app-text.test.tsx › changes script with its text: on a language change the style follows when the screen re-renders the text, not before` (1 failed of 11) |
| M20 | root layout: specimen shown before fonts load (`ready &&` removed) | `root-layout-gate.test.tsx › waits for the bundled fonts before showing the specimen …` |
| layout gate | `ready && typeSpecimen ?` → `ready ?` | `root-layout-gate.test.tsx › renders the app, not the type specimen, in a normal build` (+1) |

## Review findings left open

Reviews: `code-reviewer` (three times; round 3 covered the post-merge delta), `security-reviewer`, `tdd-guide` (twice). The first review's one
high (Android 14 line boxes at 200%) was confirmed on the device and fixed (D6). No critical or high
remains.

- **Medium** · no guard stops a screen from importing raw `react-native` `Text`/`TextInput` outside
  `src/ui`; such text would still scale natively (and, on Android 14, with the line-box problem D6
  fixes). Today only the web-only tab layouts and `ReceiptScreen`'s print path use raw typography.
  For DS-1 / DS-4 (a lint rule restricting those imports to `src/ui`). tdd-guide round 2.
- **Medium, closed (not applicable on native)** · code-review round 2: the member tab labels use raw
  `theme.typography`. Android and iOS resolve `src/app/(member)/_layout.native.tsx` (platform
  `NativeTabs`, labels drawn by the OS); the JS `Tabs` file is web only. Noted under "Found for other
  goals" for web.
- **Low** · `src/ui/AppText.tsx` · a `fontSize`/`lineHeight` a caller passes in `style` is used as-is
  (native scaling is off), so it would not follow the system size. No call site does this; DS-4 should
  forbid size keys in `AppText`'s `style` or scale them.
- **Low** · `src/ui/ProgressRing.tsx:10,15` · fixed 116 dp ring; at 200% on Android 14 its `title` +
  `caption` labels (88 dp) may touch the stroke. iOS already behaved this way. For DS-4 / screen goals
  to capture Today and Food at 200%.
- **Low** · nested `AppText` no longer inherits an outer `allowFontScaling={false}`. No nested
  `AppText` exists.
- **Low** · the guard does not catch arithmetic (`fontSize: 16 * 1.5`) or deeper nesting; no such
  code exists.
- **Low** · the specimen's Hindi samples borrow catalogue keys (`freezeRejected`, `cancel`, `thigh`);
  a copy edit there changes the specimen and may fail `type-specimen.test.tsx`'s mark check. Dedicated
  keys would need S4's catalogue.
- **Low** · specimen flag could reach a store build via an untracked `.env.local` or an EAS profile.
  The gate is build-time only and the specimen shows no user data; request R-S1 below.
- **Low** · UI render tests run on the iOS theme (jest-expo); the Android theme is covered in
  `text-style.test.ts` and on the device.
- **Info** · one ANR (input dispatch timeout) once on the emulator under host load; not reproduced
  in later runs (evidence note).

- **Closed** · code review round 3 / coordinator: the specimen's QA capture labels had been moved
  into functions the copy-literal scan did not read through. Replaced (`b1e20c3`): the labels are
  inline again and listed in the shrink-only baseline as two pinned, approved additions
  (`APPROVED_ADDITIONS` in `copy-literals.test.ts`, owner DS-2, reason "dev-only type specimen behind
  EXPO_PUBLIC_TYPE_SPECIMEN, not shipped"; coordinator approval under AUTH-01), and the scan gap is
  fixed: a call to a same-file function is followed into what it returns (M23–M27).
- **Low** · `apps/mobile/scripts/copy-literal-scan.cjs` · still not followed: a function reached
  through an alias (`const g = f; g()`) and overloaded function declarations; recorded in
  `docs/evidence/G14.app/i18n-spine-notes.md` limit 3. Code review round 4.
- **Closed** · code review round 3: a `useLocale` subscription in `useTextStyle` made a mounted text
  switch script before its screen re-rendered the text (Hindi briefly in the Latin face), and flooded
  tests with act warnings. Reverted (`98e17df`); M22 pins the lockstep (D8).

- **Medium, fixed** · code review round 5 (attempt 3): Metro cache ignored the flag (high,
  reproduced, fixed: `metro.config.js`, M30); the identity probe passed with nothing checked and
  counted Hindi with Latin (fixed: exits 1, reports Hindi apart).
- **Low/medium** · `root-layout-gate.test.tsx` · the source check covers `_layout.tsx` only; an import
  of `@/ui/TypeSpecimen` elsewhere would ship it. The bundle grep above is the proof; a lint
  `no-restricted-imports` would need the reviewed ESLint config pin changed (QA-9); left for DS-4.
- **Low** · `font-identity.py` · Android draws about 1.5–2.3% wider than HarfBuzz predicts; the 2.5%
  tolerance has little headroom (false fails possible on longer strings, not false passes).
- **Low** · no iOS device evidence of the weights; RCTFont resolves the family by name and the
  weight within it, unchanged from attempt 2.

## Left undone, and why

- A physical low-end Android (PRD §23.1, QA-11's reference models): not available; the emulator is
  API 34, the case that matters for non-linear scaling.
- Figma line-height parity: docs/22 §4 fixes sizes only; line heights are decisions D1/D2 (attempt 1).
- The full capture runs (PNG + XML, about 80 pages) stayed in the session scratchpad; a 30-file subset
  is committed and the edge-ink probe re-runs on it.

## Found for other goals

- **DS-6 / PL (store art, app config):** `app.config.ts` has no splash image and no
  `android.package`. `expo prebuild` output fails `processReleaseResources` (missing
  `drawable/splashscreen_logo`). DS-1's release build will hit the same.
- **K-10 licences screen:** render `fontLicences` with each notice's text (Metro cannot `require()`
  `.txt` without an `assetExts` change).
- **DS-4:** build new text components on `useTextStyle` (`src/ui/text-style.ts`) with
  `allowFontScaling={false}`; add 200% tests per component (the DS-4 card asks for them).
- **S5 (`src/app/gym/[gymId]/(tabs)/_layout.tsx`) and web:** the JS `Tabs` layouts (web only; native
  builds use `_layout.native.tsx` platform tabs) pass raw `theme.typography` to `tabBarLabelStyle`.
  Not used on Android or iOS; web text scaling was not checked by this goal.
- **`ReceiptScreen` (S5)** uses `theme.typography` in a print/HTML path; not RN text scaling.
- **S7 / PL-1:** a CI check comparing `expo export` (or the APK) font assets with `fontLicences`.
- **DEC-16 (CT-1, G14.data, QA-5):** settle the Google Sans Flex copyright line upstream.

## Requests for other lanes' files

- **R-S1 (S1 Platform, `app.config.ts` / future `eas.json`):** fail the config when
  `EXPO_PUBLIC_TYPE_SPECIMEN=1` in a production profile, or give specimen builds their own
  application id.
- **R4 (THEMING.md owner):** document the ramp names, `theme.devanagariTypography`,
  `theme.maxFontSizeMultiplier`, `textStyleFor`/`useTextStyle` and D6, the licence registry, and the
  Material Symbols notice.
- **Done here, at the coordinator's direction (G14.app's files):** `scripts/copy-literal-scan.cjs`,
  `scripts/copy-literal-baseline.json`, `src/lib/i18n/__tests__/copy-literals.test.ts` and limit 3 in
  `docs/evidence/G14.app/i18n-spine-notes.md`. Also QA-9's `scripts/quality/lint-scope.mjs` (the
  reviewed ESLint config text now holds DS-2's typography selector, as its rule requires) and its test
  (the appended-line case derives its line number instead of a fixed 25). The earlier request R-S4 is
  dropped.
- **R3 (optional, DS-5):** move the `useFonts` map into `src/theme/fonts.ts` so `font-licences.test.ts`
  stops regex-scanning `_layout.tsx`.

## Decisions forced (for the tracker decision log)

- **D1–D5** (attempt 1, unchanged): Display Large 56/68; Hindi line height max(Latin, ⌈1.6 × size⌉ on
  4 dp); caps 2× to 24 dp tapering to 1× at 100 dp; legacy `display` alias 44/52; Material Symbols
  registered as a transitive font.
- **D6 · The theme applies the system text size, not React Native's native scaling.** Measured on the
  API 34 emulator: RN 0.86 (new architecture) converts `lineHeight` through Android 14's non-linear sp
  curve and ignores `maxFontSizeMultiplier` for it, so line boxes shrank relative to text and 8 of 84
  edges clipped at 200%. `textStyleFor` scales size and line height by one capped factor from
  `ThemeProvider`'s `fontScale`; `AppText` and `Field` set `allowFontScaling={false}`. Text still follows
  the user's setting; on Android 14 mid-size text now grows more than native scaling would (e.g.
  titleLarge 22 → 44 dp at 200%, natively about 35). PRD §23.1 asks for text scaling "up to 200%"
  without clipping, and THEMING.md says "keep text scaling enabled": text scaling stays on, it is
  applied by the theme rather than by the native prop (R4 asks THEMING.md to say so). One visible
  change on iOS: before this goal `AppText` passed no cap, so the largest accessibility sizes (about
  3.1×) grew without limit; now each variant stops at its cap (2× up to 24 dp), the PRD's 200%.
  This affects every screen's text.
- **D9 · On Android and the web the family names the weight; `fontWeight` is set on iOS only.**
  Each static weight is its own registered family; Android's slot lookup and the web's `@font-face`
  both break when a bold `fontWeight` is added.
- **D7 · Type specimen is a build-time QA mode.** `EXPO_PUBLIC_TYPE_SPECIMEN=1` makes the root layout
  render `TypeSpecimen` instead of the app; normal builds never show it.

- **D8 · The app language is read at render, not subscribed to.** `useTextStyle` takes the script
  from the language at render time, the same moment `t()` picks the words, so a language change
  restyles text only together with its new words. Screens that must follow a language change at once
  re-render through G14.app's mechanisms (`useMember`, `useLocale`).

## Traps hit

- expo-font registers each static face in Android's NORMAL slot; any `fontWeight` ≥ 700 beside a
  weight-named family makes React Native look in BOLD and fall back to a system face. Edge probes and
  hash checks do not see this; only a face check on device does.
- Metro's transform cache key does not include `EXPO_PUBLIC_` values: switching the flag without
  `--clear` reuses the other build's transforms (now keyed in `metro.config.js`).
- The `rtk` grep wrapper misreads binary files (it reported 0 for strings the `.hbc` held); use
  `/usr/bin/grep -a`.
- A phone plugged into the host made every adb call fail mid-capture (nothing reached it); the
  capture script now pins `ANDROID_SERIAL` to the emulator and checks the AVD name.
- DS-1 (main `e25dbd0`) also edited `apps/mobile/eslint.config.js` and QA-9's pin. The merge keeps
  DS-2's typography rule and DS-1's colour-guard line in both; `lint-scope.test.mjs` now derives every
  line number from the pinned text and has a case that narrowing the typography rule fails (9/9 pass).
  DS-1 changed colours, not type (no change to `theme.ts`, `typography.ts`, `tokens.ts` or
  `AppText`), so the `98e17df` device evidence still stands.
- QA-9 (main `28e4630`) pins `apps/mobile/eslint.config.js` as text in `scripts/quality/lint-scope.mjs`
  (a `String.raw` template: no backticks allowed in the config's comments), and checks Prettier on every
  touched file, so the scanner and test DS-2 edited were reformatted whole.
- `src/app/(member)/_layout.tsx` is web only: native builds resolve `_layout.native.tsx`. A test that
  imports the plain file gets the native one under jest-expo.
- jest-expo's default `useWindowDimensions` is not `fontScale: 1`; tests mock it explicitly.
- macOS `unzip` of an APK merges `res/Cr.ttf` and `res/cr.ttf` (case-insensitive disk); hash with
  `unzip -p` per entry.
- The shared emulator's night mode was changed between runs by another session; the capture script
  sets and restores it.
- Main moved (`4280463` → `b22b61a`, docs only) while the merge ran; the merge took `b22b61a`.
- Attempt 1's removal of the unused `hindiFonts` broke main's new `hindi-screens.test.tsx`
  (typecheck); it is back as a value derived from `fontFiles`.
- Main's copy-literal scan (CT-1/G14.app) counts template literals rendered in JSX, including the
  specimen's capture labels.
- `uiautomator dump` omits views that are off screen; the edge probe keys samples by testID, not by
  the preceding label.
