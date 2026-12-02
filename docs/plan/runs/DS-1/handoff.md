# Handoff — DS-1 · Colour tokens and theme        attempt 2 · plan/ds-1-colour-tokens · last source commit 055a20a (this handoff is committed after it)

**Outcome claimed.** Every colour in `apps/mobile/src` now comes from Momentum's semantic roles, in
Dark and Light, and three things show it:
- a recipe-driven generator regenerates `momentum.json` from seed `#C6F432` with no diff;
- a contrast matrix pins every text, action, error, coach and gym pair in both schemes;
- a wired ESLint guard fails on a literal colour anywhere outside `src/theme/themes/` and tests.

Box 3 is **not met**. A local Android release build was made, installed and signed in against a
disposable backend. It then stops at an error in the member data lane's encrypted local cache
(`NativeDatabase.prepareAsync … file is not a database`), before Today renders. As device proof that
both schemes render, the same build's sign-in screen was captured in Dark and Light.

The earlier attempt's 602-line Codex handoff is in git history at
`77f565d:docs/plan/runs/DS-1/handoff.md`. Attempt 2 adopted its source unchanged, ran it for the first
time, and fixed what the reviews found.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The palette regenerates from seed `#C6F432` by script with no diff, and contrast tests pin every text, action, error, coach and gym pair in both themes, including the light-lime-as-container rule | yes (one recorded gap) | `pnpm --filter @fitlog/mobile theme:generate` prints `momentum.json matches its recipe: seed #C6F432, Material vibrant 2025, 33 recorded curations, no diff.` See the note below. `src/theme/__tests__/contrast.test.ts` (145 cases): the six families × both schemes, the `covers every text, action, error, coach and gym family in both schemes` case, and `describe('the light lime is a container, never ink')`. The new `src/ui/__tests__/momentum-asset-contrast.test.ts` (54 cases) adds each glyph on its design backdrop. Mutation E (light `dataTrain` set to the lime) fails 10 named tests; mutation D fails both seed-drift tests. **Gap, pinned and not passed:** Light `coachOutline` on `coachContainer` measures 2.70:1, below the 3:1 non-text bar. It is pinned as a known gap (`toBeCloseTo(2.7)` and `< 3`) under the recorded AUTH-01 decision: violet is decoration only, and the conditions move to DS-4. Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`, `palette-regeneration.md`, `contrast-matrix.md`. |
| The lint guard rejects a literal colour outside theme files (seen to fail) | yes | Probe `src/ui/__guard_probe__.tsx` → `pnpm exec eslint` exit 1, with 3 `fitlog-colors/no-literal-color` errors (`"white"`, `"#FF0000"`, `"black"`). **G1**, guard unwired: the named colours pass, `test-design-rules.cjs` gives `AssertionError … The wired fitlog-colors/no-literal-color must reject a literal colour in UI code. 0 !== 1`, and color-guard has 10 of 101 failing. Restored to an empty diff. The guard is proven on every top-level `src/` folder (`rejects a named colour in src/<folder> through eslint.config.js`). Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`. |
| Today in both themes on an Android release build sits beside Figma page 02 in `docs/evidence/DS-1/` | no (blocked outside DS-1) | **Blocker:** `apps/mobile/src/data/cache.native.ts`, the S8 lane (MB-1/MB-3). After sign-in, the release build shows `Call to function 'NativeDatabase.prepareAsync' has been rejected. → Caused by: Error code : file is not a database`. It does so on a fresh install (`pm clear`) and again on Retry, so Today never renders. Evidence: `docs/evidence/DS-1/today-release-capture.md`, which gives the method, the APK SHA-256, the AVD and the local-only changes. Alongside it are the Figma references `figma-02-7-101-today-dark.png` and `figma-02-11-420-today-light.png`, the blocked screen `release-today-blocked-cache-error-dark.png`, and, **not box 3**, the release sign-in screen in both schemes (`release-auth-dark.png`, `release-auth-light.png`). The note has a recipe to redo the capture in minutes once the cache works. |

**What "regenerates from seed" means here (box 1).** No Material setting reproduces the approved Figma
palette. The recipe keeps docs/22's setting (Vibrant, 2025 spec, phone, contrast 0). Of the 36 values
Material's scheme supplies, 33 are curated pins; each pin records the Material value it replaces.
Only 3 Light values come straight from the seed. The rest of the palette is 9 aliases and 4 brand
values.

The no-diff check proves three things:
- the committed file is exactly the recipe's output;
- a seed or library change fails loudly, naming the old and new Material values (mutation D);
- a hand edit fails (mutation E).

It does not prove that the seed alone decides the palette. This is the earlier attempt's recorded
decision, kept here.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| (none) | `status.mjs show DS-1` lists no acceptance-ledger rows for DS-1 | — | — | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Root check | `pnpm check` (typecheck, lint, test, plan:build --check) | exit 0. Mobile: `Test Suites: 20 passed, 20 total` · `Tests: 715 passed, 715 total`. Plan: `plan.json and board.html match GOALS.md`. Domain and plan node tests: `# fail 0`. |
| Mobile lint | `pnpm --filter @fitlog/mobile lint` | ESLint 0 problems; `Design rules verified: raw visual values fail; fitlog-colors/no-literal-color is wired; semantic tokens pass.` |
| Palette | `pnpm --filter @fitlog/mobile theme:generate` | `… 33 recorded curations, no diff.` |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0. `› ios bundles (1)`, `› android bundles (1)`, `Exported: .expo/export-native`. It was re-run, with `pnpm check`, after the temporary `app.config.ts` edit was reverted. |
| Backend | not run | The diff touches no `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/` file. |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| Attempt 1 / Codex phases (`77f565d`) | The contrast matrix, generator, guard, asset roles and AppButton focus ring pass (all were "UNRUN, predicted") | Yes. 490/490 on first run. Each mutation matched its prediction, with two count differences explained in the runtime note: F1 failed 3 at the 1:1 ratio assertion where 4 were predicted, and E is 10 now against 14 recorded. |
| Attempt 1 | DS-3's `src/motion/**` might trip the stronger guard after the rebase | No. `pnpm lint` passes over it. |
| QA-1 (Done) | Theme tests and the design-rule lint exist | Yes. `theme.test.ts` and `test-design-rules.cjs` run green. |

## Mutation checks
All are recorded in `docs/evidence/DS-1/runtime-2026-12-02.md`. Each was applied alone and then
restored, leaving `git status` clean.

- **G1, unwire `colorGuardConfig()`:** `AssertionError … must reject a literal colour in UI code`, and
  10 of 101 color-guard tests fail.
- **G2, a hex fill back in an SVG:** `✕ imgNotifications has no hardcoded colour…`, and lint reports
  `Literal colour "#CAFD00"`.
- **G3, `tintKey` disabled:** 5 of 101 fail, plus the design-rules script.
- **G4, Reanimated matched by name, not binding:** 10 of 101 fail, including the 4 scope negatives.
- **G5, asset default set to `onSurface`:** 46 of 145 fail.
- **D, stale-curation check off:** `✕ fails every pin when the seed changes…` and
  `✕ fails every curation when the seed moves…`.
- **E, light `dataTrain` set to the lime:** 10 fail, including
  `✕ light · data · dataTrain on surface ≥ 4.5:1` and `✕ is not reused by any ink or stroke role`.
- **F1, the old focus colour:** 29 of 29 fail. **F2, the availability gate back in:** 24 of 29 fail.
  **F3, a border only while focused:** 29 of 29 fail.
- **New in attempt 2:**
  - Trophy glyph set to `primaryContainer`: `✕ dark · imgTrophyFill (primaryContainer) on primary ≥ 3:1`.
  - A global `ignores: ['src/features/**']` block: `✕ rejects a named colour in src/features through eslint.config.js`.
  - The guard's SVG-reference fix, run RED before the fix: 5 new cases failed
    (`✕ allows an SVG paint reference to a gradient id`, …,
    `✕ still rejects a real fill beside a gradient reference in the same markup`), then all 114 passed.

## Review findings left open
Reviews were run on `git diff main...HEAD` by code-reviewer, security-reviewer and tdd-guide. None found
anything critical. The one high (tdd-guide) and two mediums are fixed:
- **Asset glyphs in the light lime, untested.** Fixed by `momentum-asset-contrast.test.ts`. Roles stay
  design-faithful. The two Light hero-art shapes are pinned as decorative gaps at 1.16:1.
- **Guard false positives on `url(#fade)` and `href="#bed"`.** Fixed in `no-literal-color.cjs`, test
  first.
- **No test of guard scope per folder.** Fixed in `color-guard.test.ts`.

Left open:
- **medium · `no-literal-color.cjs:28`.** A space-preceded short hex in plain text, such as
  `"Set #100"`, is still reported as a colour. Narrowing it would miss shadow strings
  (`"0 1px 2px #000"`). Strings belong in i18n, so this has not happened yet. Revisit if a real string
  trips it.
- **medium · tdd-guide #2.** The light-lime-as-container rule is pinned on palette roles and asset
  glyphs, not in lint. `color: theme.colors.primaryContainer` passes lint. Current code complies:
  lime is used only as a fill. A lint check of role use would be a new rule, beyond this card.
- **medium/low · `contrast.test.ts:68`.** `outlineVariant` is listed as decorative, but
  `features/auth/OnboardingScreen.tsx:27` uses it as a Switch off-track (about 1.9 to 2.1:1). That file
  is outside this lane. See "Found for other goals".
- **low.** Numbers under colour-named keys (`numColors: 3`) are reported. `useSharedValue("white")` and
  named colours inside `boxShadow` or `filter` strings get through. Every hex literal is reported twice
  while the older `no-restricted-syntax` colour selector stays; removing it belongs to whoever next
  edits that shared array.
- **low · `AppButton.tsx:39`.** The pressed border is untested. In Dark primary it is still lime on lime,
  which predates DS-1, and pressed-while-focused shows the ring.
- **low.** The known-gap list has no length guard. Light `error` on `errorContainer` (2.06:1) is unused
  and unmeasured. Some rejection tests use `toBeGreaterThanOrEqual(1)`.
- **low (security).** The earlier attempt's evidence files (`guard-review-2026-11-01-audit.json`,
  `*-collected.md`, `guard-source-audit-*.md`) carry local absolute paths and agent session ids. There
  are no secrets. main already carries similar paths. They are left as historical records, and the
  owner may prefer to scrub them.

## Left undone, and why
- **Box 3.** The release capture of Today is blocked by the local-cache error above. It is outside
  DS-1's lane, and the shared 55321 stack is off limits. Patching `cache.native.ts` locally would make
  the APK differ from the branch, so the capture would prove nothing about it. Once MB-1/MB-3 (or
  whoever owns the cache) fixes the cache, redo the capture with the recipe in
  `today-release-capture.md`.
- The medium and low review findings listed above.

## Found for other goals
- **MB-1 / MB-3 (S8, encrypted local store). Likely high.**
  - **Symptom:** on an Android release build, a member cannot get past sign-in. After a fresh install
    and sign-in, `src/data/cache.native.ts` fails with
    `NativeDatabase.prepareAsync … file is not a database`, and Retry repeats it.
  - **Repro:** `docs/evidence/DS-1/today-release-capture.md`.
  - **Cause:** not established. An unverified hypothesis is a mismatch between the SecureStore key and
    the database file's key, for example from two racing first opens that each generate a key.
  - It also blocks DS-1 box 3, and any goal that captures a signed-in screen on a release build.
- **DS-4 (component kit).**
  - The AI proposal card must meet the coach-outline conditions:
    - a visible text label naming it a proposal;
    - if it can be acted on, a visible text control or a boundary of at least 3:1;
    - no state that depends on the outline.

    Main's GOALS.md carries this.
  - In Light, a selected `Choice` differs from an unselected one only by lime fill (about 1.03:1). Add
    a check mark or a ring of at least 3:1.
  - The AppButton pressed border is lime on lime in Dark primary.
  - The new roles `dataGoldContainer`/`onDataGoldContainer`, `dataStreakContainer` and
    `onCoachContainer` are ready to use.
- **SC-3 (Today).** On the week strip in Light, a logged day differs from an unlogged one only by lime
  fill (about 1.02:1). Figma draws a check glyph on `primary`, and `imgCheck` is mapped for that.
- **Auth/onboarding owner.** The `OnboardingScreen.tsx:27` Switch off-track uses `outlineVariant` (below
  3:1). Use `outline`, or record a gap.
- **QA-2 (docs).** Several of docs/22 §4's contrast claims are false as measured:
  - "every on-container pair ≥ 6.0": the minimum is 4.53;
  - "Secondary text ≥ 5.3": it is 4.80 on `surfaceHighest`;
  - "Accent 16.7:1": it is 14.64.

  Details are in `contrast-matrix.md`.
- **QA-9.** `color-guard.test.ts` imports `@typescript-eslint/parser`, which `apps/mobile` does not
  declare. It resolves only through hoisting.
- **Release/platform (PL lane).** `app.config.ts` has no `android.package`, so `expo prebuild` stops
  until one is set. Box 3 used a temporary, uncommitted `com.anonymous.fitlog`.

## Requests for other lanes' files
- `apps/mobile/app.config.ts` (platform): set `android.package` and `ios.bundleIdentifier`. That is an
  owner decision about app identity. DS-1 did not commit one. Also give the `expo-splash-screen` plugin
  an image, or stop prebuild referencing `drawable/splashscreen_logo`; without one, a release build
  fails at `processReleaseResources`.
- The shared `no-restricted-syntax` array in `apps/mobile/eslint.config.js`: drop its colour selector,
  which the wired guard now covers, in the next change that edits that array.

## Decisions forced (for the tracker decision log)
- **Palette provenance.** The approved palette is curated. The generator records 33 pins against
  Material's Vibrant 2025 output for `#C6F432` and fails on seed or library drift. This is kept from
  attempt 1 (AUTH-01, 27 Oct 2026).
- **Light coach outline at 2.70:1.** It is kept as decoration under conditions owned by DS-4 (AUTH-01,
  27 Oct 2026).
- **Asset glyph roles are design-faithful.** Each bundled asset paints its Figma role. Legibility is
  pinned per design backdrop. The Light hero-art Clover4 and gymnast shapes are decorative gaps at
  1.16:1, as drawn in Figma 11-420.
- **AppButton focus ring.** It is drawn in the label colour on its own fill, with no availability gate.
  It replaces `primary`, which was lime on lime in Dark.
- **Box 3 environment.** The capture used a disposable second Supabase project
  (`fitlog_ds1_capture_20261202`, ports 563xx, started only through `--workdir` on a scratch copy, and
  stopped afterwards) and a synthetic `@example.invalid` member. It used a debug-signed
  `assembleRelease` with three local-only native changes, recorded in the capture note. The shared
  55321 stack was not touched.

## Traps hit
- **A shared scratchpad.** Parallel agents share one session scratchpad. Another agent overwrote this
  agent's `build.sh` and `build.log` mid-run, so the first build attempt ran under a replaced script.
  Use a unique subfolder per agent.
- **The worktree-isolation guard refuses some shell commands.** Commands that use `eval` or compound
  `git` in one line are refused. Run them as plain, separate commands.
- **Jest needs AsyncStorage mocked to import from `@/theme`.** A pure palette test should import
  `@/theme/themes/momentum` directly.
- **`expo prebuild` rewrites `apps/mobile/package.json` scripts** (`expo run:android`). Revert that
  before committing.
- **Prebuild and release hurdles.**
  - `app.config.ts` has no `android.package`, so prebuild stops.
  - It sets no splash image, but prebuild still references `drawable/splashscreen_logo`, so
    `processReleaseResources` fails.
  - A release build blocks cleartext HTTP to a local backend.

  All three were worked around locally, and none of the workarounds is committed.
- **`adb shell input text` mangles `!` in a password.** The synthetic password was reset to an
  alphanumeric one.
- **The emulator is shared.** This agent's `adb install -r` of `com.anonymous.fitlog` (about 18:25Z,
  2 Dec) replaced any build of the same package that DS-2 had installed, since both use the same debug
  keystore. DS-2 must reinstall its own APK before capturing. The emulator was left with
  `uimode night no` and the app force-stopped.
