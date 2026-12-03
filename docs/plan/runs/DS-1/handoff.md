# Handoff — DS-1 · Colour tokens and theme        attempt 3 · plan/ds-1-colour-tokens · rebased onto main 28e4630 (QA-9 merged) · HEAD is the commit that adds this handoff

**Attempt 3 in brief.** The verifier failed box 1 on one point: the onboarding consent Switch drew its off
track in `outlineVariant`, at 2.09:1 (Dark) and 1.92:1 (Light) on `surface`, and that pair was neither
passing nor pinned. Following the coordinator's choice (b), with lane ownership waived, the UI was fixed
instead of a gap being pinned:
- the off track is `outline`, on Android (`trackColor.false`) and on iOS (`ios_backgroundColor`, which
  is what paints the off track there);
- the thumb is `onSurface` when off and `primary` when on;
- every part that identifies the control or its state is pinned at 3:1 in both schemes;
- `outlineVariant` stays decorative, with a guard that fails if any UI code draws it.

As the coordinator directed, the branch was rebased twice, with no conflicts either time: first onto
main `4280463`, then onto main `28e4630`, which brought in QA-9's checks. QA-9 adds a touched-file
Prettier check, coverage ratchets, a lint-scope pin and type-suppression guards to `pnpm check`. To meet
them:
- `pnpm exec prettier --write` was run on exactly the 27 touched JavaScript and TypeScript files the
  format check named (`db1a4ad`). That is formatting only, and the palette still regenerates with no
  diff. JSON, Markdown and images were not reformatted; the check does not read them.
- QA-9 pins `apps/mobile/eslint.config.js` as reviewed text in `scripts/quality/lint-scope.mjs`, and
  DS-1's wiring of the colour guard changes that file. The pinned text was updated in the same diff, as
  the pin requires (`151e1e1`). The guard is now a single `require(…).colorGuardConfig()` entry at the
  end of the array, so QA-9's existing line-number cases still hold, apart from the end-of-file case
  (25 to 28). A new case shows that removing the guard line fails the ratchet.
- No coverage threshold changed.

The old-to-new hash map is in "Rebase map" at the end.

**Outcome claimed.** Every colour in `apps/mobile/src` now comes from Momentum's semantic roles, in
Dark and Light. Four things show it:
- a recipe-driven generator regenerates `momentum.json` from seed `#C6F432` with no diff;
- a contrast matrix pins every text, action, error, coach and gym pair in both schemes;
- a wired ESLint guard fails on a literal colour anywhere outside `src/theme/themes/` and tests;
- Today is captured in both themes on an Android release build, beside Figma page 02.

Box 3 needed the app's most serious release bug fixed first. The coordinator assigned that fix to DS-1
and waived lane ownership for it. On a release build, no member could get past sign-in: the encrypted
cache wrote through an unkeyed SQLCipher connection and failed with "file is not a database". It is
fixed test-first, with safe recovery. Along the way:
- `app.config.ts` gained a native id and a splash image, so prebuild and the release build need no
  workarounds;
- the native tab bars now take their indicator and icon colours from Momentum roles.

The earlier attempt's 602-line Codex handoff is in git history at `f545370:docs/plan/runs/DS-1/handoff.md`
(`77f565d` before the rebase).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The palette regenerates from seed `#C6F432` by script with no diff, and contrast tests pin every text, action, error, coach and gym pair in both themes, including the light-lime-as-container rule | yes (one recorded gap) | `pnpm --filter @fitlog/mobile theme:generate` prints `momentum.json matches its recipe: seed #C6F432, Material vibrant 2025, 33 recorded curations, no diff.` `src/theme/__tests__/contrast.test.ts` has 157 cases: the six families × both schemes, `covers every text, action, error, coach and gym family in both schemes`, and `describe('the light lime is a container, never ink')`. **Consent Switch (attempt 3):** `consent switch · {outline on surface, onSurface on surface, onSurface on outline, primary on surface, primary on secondaryContainer} ≥ 3:1`, in both schemes. Also `describe('decorative roles stay decorative')`: `no UI code draws outlineVariant…` and `scans the UI folders…`. `src/features/auth/__tests__/onboarding-consent-switch.test.tsx` (10 cases) renders the real OnboardingScreen in each scheme, reads the colours the Switch actually gets in its off and on states, and measures them against the nearest painted ancestor (`surface`): off track 4.21 / 3.82, off thumb on track 4.34 / 3.01, on thumb on surface 16.09 / 5.72, on thumb on track 7.78 / 4.55 (Dark / Light). `src/ui/__tests__/momentum-asset-contrast.test.ts` (54 cases) measures each glyph on its design backdrop. Mutation E fails 10 named tests and mutation D fails both seed-drift tests. **Gap, pinned and not passed:** Light `coachOutline` on `coachContainer` measures 2.70:1, below 3:1. It is pinned as a known gap under the recorded AUTH-01 decision; its conditions move to DS-4. Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`, `palette-regeneration.md`, `contrast-matrix.md`. |
| The lint guard rejects a literal colour outside theme files (seen to fail) | yes | The probe file `src/ui/__guard_probe__.tsx` makes `pnpm exec eslint` exit 1 with 3 `fitlog-colors/no-literal-color` errors. **G1, guard unwired:** the named colours pass; `test-design-rules.cjs` fails with `AssertionError … must reject a literal colour in UI code. 0 !== 1`; color-guard fails 17 of 114 on the final suite (10 of 101 on 2 Dec, before attempt 2 added 13 cases, the 7 per-`src`-folder ones among the new failures). Restored to an empty diff. The guard is proven on every top-level `src/` folder. Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`. |
| Today in both themes on an Android release build sits beside Figma page 02 in `docs/evidence/DS-1/` | yes | Side by side: `docs/evidence/DS-1/today-dark-side-by-side.png` (Figma 7-101) and `today-light-side-by-side.png` (Figma 11-420). Native-size captures: `release-today-{dark,light}.png`. Build: debug-signed `assembleRelease`, arm64-v8a, APK SHA-256 `101e61f994ab5e3899566014a0fee3ffa8e5df5268486738efd08f36850f1964`, built from pre-rebase `992f758` (now `13ecbae`). The APK predates the rebase. On Today, main has since changed only text formatting: `git diff 5255e35 4280463 --stat -- apps/mobile/src/features/today apps/mobile/src/theme apps/mobile/src/ui` shows one file, `TodayScreen.tsx`, +12 −11, from G14.app. That change localizes dates, counts and units; every colour role on Today is unchanged, and main touched nothing in `src/theme` or `src/ui`. Attempt 3 changed only the onboarding Switch, which is not on Today, so per the coordinator no new APK or capture was made. Device: AVD `fitlog-test` (Android 14, 1080×2400 @420 dpi), clean uninstall and install, then sign-in of a synthetic member on a disposable Supabase project; theme switched with `cmd uimode night yes/no`. Every colour on screen matches the Figma role. The layout and content differences belong to SC-3 and DS-4. Method, root cause, fix and decision: `docs/evidence/DS-1/today-release-capture.md`. |

**What "regenerates from seed" means (box 1).**
- No Material setting reproduces the approved Figma palette. Of the 36 values Material's scheme
  supplies, 33 are curated pins, and each pin records the Material value it replaces. Only 3 Light
  values come straight from the seed.
- The no-diff check therefore proves three things: the committed file is the recipe's output; a change
  of seed or library fails loudly (mutation D); and a hand edit fails (mutation E).
- It does not prove the seed alone decides the palette.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| (none) | `status.mjs show DS-1` lists no acceptance-ledger rows for DS-1 | — | — | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Root check | `pnpm check` (QA-9's coverage ratchet and touched-file format check, then typecheck, lint, test, plan:build --check), run on the final tree on main `28e4630`, with the content of `151e1e1` | exit 0. `Coverage ratchet verified. Mobile (apps/mobile/coverage-thresholds.json): statements 36.19, branches 31.17, functions 27.44, lines 49.96. … Nothing is below the floor or 2 Git baseline(s).` Also: `… apps/mobile/eslint.config.js is as reviewed …` and `Formatting verified: the 34 touched JavaScript and TypeScript files match Prettier 3.6.2 with .prettierrc.json. Base: main@28e463028e3e.` Mobile: `Test Suites: 30 passed, 30 total` · `Tests: 846 passed, 846 total`, with coverage `Statements 38.06% · Branches 32.08% · Functions 28.78% · Lines 52.8%`, every figure above its threshold. `coverage-thresholds.json` is unchanged from main. `Design rules verified: raw visual values fail; fitlog-colors/no-literal-color is wired; semantic tokens pass.` Domain, quality and plan tests: `# fail 0` (QA-9's quality scripts `# pass 99`). `plan.json and board.html match GOALS.md`. |
| Palette | `pnpm --filter @fitlog/mobile theme:generate`, after the Prettier pass | `momentum.json matches its recipe: seed #C6F432, Material vibrant 2025, 33 recorded curations, no diff.` |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native`, on the same final tree | exit 0: `› ios bundles (1)`, `› android bundles (1)`, `Exported: .expo/export-native`. |
| Release build | `expo prebuild --platform android --no-install --clean`, then `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` | `BUILD SUCCESSFUL` from the committed config, with no prebuild or resource workaround. The only local change is cleartext HTTP to the local evidence backend. |
| Backend | not run | `src/data/cache.native.ts` is device-local storage: no backend code and no contract. Its tests run in `pnpm check`. No `supabase/`, `packages/domain/` or `scripts/backend/` file changed. `pnpm backend:test` would run against the shared 55321 stack, which this goal was told not to touch. |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| Attempt 1 / Codex phases (`f545370`, was `77f565d`) | The contrast matrix, generator, guard, asset roles and AppButton focus ring pass (all were "UNRUN, predicted") | Yes. 490/490 on the first run, and the mutations matched their predictions apart from two explained count differences. |
| Attempt 1 | DS-3's `src/motion/**` might trip the stronger guard | No. `pnpm lint` passes over it. |
| QA-1 (Done) | Theme tests and the design-rule lint exist | Yes. |
| `src/data/cache.native.ts` (S8) | The encrypted cache works on device | **No.** It failed on every release build, and DS-1 fixed it (see below). |

## Mutation checks
Each mutation was applied alone, then restored. Full output is in `docs/evidence/DS-1/runtime-2026-12-02.md`
and `today-release-capture.md`.

- **Colour guard:**
  - G1, unwiring the guard: re-run on main `28e4630` by deleting the
    `require('./scripts/lint-rules/no-literal-color.cjs').colorGuardConfig(),` line. Three things fail:
    the design-rules AssertionError above; QA-9's ratchet, with `eslint.config.js is not the reviewed
    ESLint config (first difference at line 26`; and 17 of 114 color-guard tests on the final suite, the 7 per-`src`-folder cases among them (10 of 101 on 2 Dec).
  - G2, a hex in an SVG: `✕ imgNotifications has no hardcoded colour…`, plus a lint error.
  - G3, `tintKey` off: 5 fail.
  - G4, Reanimated matched by name: 10 fail.
  - G5, the asset default set to `onSurface`: 46 fail.
  - A global `ignores: ['src/features/**']`: `✕ rejects a named colour in src/features…`.
  - SVG-reference fix: 5 cases were RED before the fix.
- **Palette:**
  - D, stale-curation check off: `✕ fails every pin when the seed changes…` and `✕ fails every curation when the seed moves…`.
  - E, the light lime used as ink: 10 fail, including `✕ light · data · dataTrain on surface ≥ 4.5:1`.
  - Trophy glyph set to `primaryContainer`: `✕ dark · imgTrophyFill (primaryContainer) on primary ≥ 3:1`.
- **AppButton focus:** F1 fails 29 of 29, F2 fails 24 of 29, F3 fails 29 of 29.
- **Release cache fix** (`src/data/__tests__/cache-native.test.ts`, RED first with the device's exact
  "file is not a database"):
  - exclusive transaction put back: 5 of 8 fail (every test that writes, starting with `✕ writes and
    reads back through the keyed connection…`), each with "file is not a database";
  - recovery allowed with a stored key: `✕ never deletes a file whose stored key exists…`;
  - no readability probe: `✕ replaces a file left without a key…`;
  - no per-member serialization: `✕ opens one owner at a time on first launch…`;
  - key saved before the file opens: `✕ gives the recovery another chance…`.
  - Four more tests were added after the `tdd-guide` re-review. They describe code that already behaved
    correctly, so each was proven by mutating that code:
    - M1, `getItemAsync(…).catch(() => null)`: `✕ never treats a failed key read as "no key"…`;
    - M2, a failed `setItemAsync` swallowed: `✕ fails the first open when the new key cannot be saved…`;
    - M3, `closeAsync()` without `.catch` in the probe: `✕ still replaces an orphan file when closing…
      also fails`;
    - M4, `clear()` as a no-op: `✕ clears the member cache on sign-out`.

    M3 and M4 were applied together and each failed only its own test.
- **Config:** `app-config.test.ts` was RED on the id and splash cases before the change. The id is now
  pinned exactly: changing it to `com.fitlog.other` fails `✕ gives both platforms the same reverse-DNS
  application id`.
- **Tab colours:** dropping `indicatorColor` fails `✕ draws the selected pill and icons in the Figma
  roles` in both schemes.
- **Consent Switch (attempt 3).** Each was applied alone to `OnboardingScreen.tsx` or `contrast.test.ts`,
  then restored to a clean `git status`. `tdd-guide` re-ran S1, S2, S5 and S6 independently.
  - S1, the original `outlineVariant` off track (the first RED, `cd526fd`): `✕ … draws its off track in
    outline, at the 3:1 graphics bar on that surface` in Dark (received 2.09) and Light (1.92), and
    `✕ decorative roles stay decorative › no UI code draws outlineVariant` (received
    `["features/auth/OnboardingScreen.tsx"]`).
  - S2, track set to `surfaceHighest`: the same off-track test fails in both schemes (1.26 and 1.19). The
    test measures the colour; it does not only name the role.
  - S3, the pinned pair in `contrast.test.ts` set back to `outlineVariant`: `✕ dark · consent switch ·
    outlineVariant on surface ≥ 3:1` and the same in light.
  - S4, the guard's walker skipping `features/`: `✕ decorative roles stay decorative › scans the UI
    folders, so a use there would be seen`.
  - S5, `ios_backgroundColor` dropped: the off-track test fails in both schemes (received `undefined`).
  - S6, a fixed `primary` thumb: `✕ … shows the off state with a thumb that holds 3:1 on the surface and
    on the off track`. Light fails on contrast (received 1.50), Dark on the exact role.
  - Second RED (`0c5f768`) before its fix (`26b7d7d`): 4 failures, namely the missing iOS prop in both
    schemes, Light's off thumb at 1.50, and Dark's off thumb not being `onSurface`.

## Review findings left open
`code-reviewer`, `security-reviewer` and `tdd-guide` reviewed `git diff main...HEAD`. `code-reviewer` and
`security-reviewer` reviewed the cache, config and tab follow-up again, and `tdd-guide` audited it
(`7f0ff49..37f659f`, was `d3fe7a8..7eb139f`). None found anything critical. `tdd-guide` confirmed every test commit came before its
fix; it checked this by running the tests at each commit.

Fixed:
- each test first:
  - the tdd high (asset glyphs in the light lime);
  - the mediums: guard false positives on `url(#…)`/`href`, guard scope per folder, cache recovery
    getting only one chance, and racing first-launch opens;
  - the low on `closeAsync` hiding the original error.
- `tdd-guide`'s two highs on the follow-up. The code was right, but no test would have caught it
  breaking:
  - a failed SecureStore read, such as a locked keychain, being taken for "no key" and so deleting
    unsynced work;
  - a failed save of the new key being swallowed.

  Tests were added and proven by mutations M1 and M2.
- Its lows:
  - the `closeAsync`-masking claim now has a test (M3);
  - `clear()` is tested (M4);
  - the app id is pinned exactly;
  - the dark splash image is pinned.

`tdd-guide` medium, recorded but not fixed: the guard that only "file is not a database" allows recovery
landed in `dfaf7e1` (`085bb6d` before the rebase), one commit before its test, `db006d0` (`e93c437`).
The test now covers it.

**Attempt 3 reviews** (`code-reviewer` and `tdd-guide`, on `cd526fd..HEAD`; no critical findings).
`security-reviewer` was not run: the change is one colour role and its tests, with no auth, data or
network surface.
- **Fixed:**
  - code-reviewer high: iOS paints the off track from `ios_backgroundColor`, and `trackColor.false` is
    only its border there. It is now set, and S5 shows the test catches its removal.
  - code-reviewer medium: a `primary` thumb on the off track is 1.50:1 in Light. The thumb now follows
    the state, pinned and proven by S6.
  - code-reviewer medium: the backdrop was read from the screen root. It is now the Switch's nearest
    painted ancestor.
  - tdd-guide lows:
    - the switch is turned back off and the thumb checked;
    - the guard also scans `.js`/`.jsx`;
    - a comment marks the Dark exact-role assertion as load-bearing.
- **Left open (low):**
  - The guard matches the role's name as a word, so `colors[role]` with a computed key gets past it,
    and a comment that names the role fails it.
  - The guard skips all of `src/theme`, where the palette and role list must name the role.
  - The switch test reads the composite Switch's props through `UNSAFE_getByType`. The host element's
    prop names differ per platform.

Left open (none high):
- **medium · `no-literal-color.cjs:28`.** A short hex after a space in plain text (`"Set #100"`) is
  reported as a colour. Narrowing the rule would miss shadow strings.
- **medium · tdd #2.** The light-lime rule is pinned on roles and glyphs, not in lint:
  `color: theme.colors.primaryContainer` passes lint. Current code complies.
- **low · cache.**
  - `deleteDatabaseAsync` leaves `-wal`/`-shm` behind. SQLite drops a WAL next to an empty file, so this
    is harmless in practice.
  - The stored key is not checked for `^[0-9a-f]{64}$` before it goes into `PRAGMA key` (defence in
    depth).
  - The member gets no notice when an unreadable orphan file is replaced.
  - A connection is left open if `PRAGMA key` or `cipher_version` throws. This fails safely.
  - The test fake does not share one connection per path, as expo-sqlite does.
- **low · tabs.** On iOS there is no pill (`indicatorColor` is Android-only), so the selected icon
  differs only slightly from the others. The tab-layout test matches source text.
- **low · guard and tests.**
  - `numColors: 3` is reported as a colour.
  - `useSharedValue("white")` and named colours in `boxShadow` get through.
  - Every hex is reported twice while the old `no-restricted-syntax` selector remains.
  - The pressed border on AppButton is untested.
  - The known-gaps list has no length guard.
  - Light `error` on `errorContainer` is unmeasured.
- **low · security.** The earlier attempt's evidence files hold local absolute paths and agent session
  ids. They contain no secrets.

## Left undone, and why
- The medium and low findings above.
- The capture used the debug keystore and a local HTTP backend. A store-signed build against staging is
  PL's.

## Found for other goals
- **MB-1 / MB-3 (S8).** DS-1 fixed the release sign-in blocker in `src/data/cache.native.ts`.
  - Every statement must run on the one keyed connection. Never use `withExclusiveTransactionAsync` or
    `useNewConnection` there.
  - Take on the low cache follow-ups above.
  - MB-3's durable-commit p95 must be measured on a release build. Because of this bug, it never ran
    there before.
- **PL / OW-1 / DS-6.**
  - `com.fitlog.app` is provisional. Confirm it with the final name, and check it is free on Play,
    before the first upload; it cannot change after that.
  - DS-6 replaces the transparent `assets/splash-mark.png`.
- **SC-3 (Today) / DS-4.** These are layout and content gaps against B-01, not colour:
  - the greeting, avatar and bell;
  - the hero art and meta line;
  - the dark filled Start workout button with its play icon;
  - check glyphs on logged days. Without them, Light logged and unlogged days differ only by fill, at
    about 1.02:1;
  - the streak chip, the win and gym cards, and tab labels on every tab.

  DS-4 also needs:
  - a selected `Choice` that is more than a lime fill;
  - an AppButton pressed border that is not lime on lime;
  - the AI proposal card conditions.
- **DS-4 (components).** There is no shared Switch yet; the consent Switch sets its own roles in
  `OnboardingScreen.tsx`. When DS-4 builds one, it should carry the same roles and pairs (see Decisions).
  The on-track fill (`secondaryContainer`, 2.07 / 1.26 on `surface`) is not relied on. If DS-4 wants the
  track itself to show "on", Light needs a different thumb, because no role clears 3:1 against both
  `surface` and a `primary` thumb.
- **QA-2.** Several contrast claims in docs/22 §4 are false as measured (`contrast-matrix.md`).
- **QA-9.** `@typescript-eslint/parser` is used but not declared in `apps/mobile`.

## Requests for other lanes' files
- None outstanding. Under the coordinator's waiver DS-1 changed:
  - `app.config.ts` (PL);
  - `src/data/cache.native.ts` (S8);
  - the two `_layout.native.tsx` tab layouts (SC);
  - `src/features/auth/OnboardingScreen.tsx`, the consent Switch colours (attempt 3);
  - QA-9's `scripts/quality/lint-scope.mjs` and `lint-scope.test.mjs`. `REVIEWED_ESLINT_CONFIG` now
    holds the wired colour guard and the Prettier-wrapped selector line. The end-of-file case moved from
    line 25 to 28, and a new case, unwiring the guard, fails at line 26. This was done because the pin
    requires the config and its text to change in the same diff, under the coordinator's instruction
    to bring DS-1 up to date with QA-9.

  Tell those owners at integration.
- The shared `no-restricted-syntax` colour selector in `eslint.config.js` is now redundant. Remove it in
  the next change to that array.

## Decisions forced (for the tracker decision log)
- **Encrypted cache recovery.**
  - If a cache file is unreadable under a key created in the same open, its key no longer exists (an
    earlier install, or a backup restored without its keystore entry). Nothing in it can ever be
    decrypted, so it is deleted and recreated.
  - With a stored key the file is never deleted, because unsynced work may still be in it. The error is
    surfaced instead.
  - A new key is saved only after the file opens with it.
  - Opens are serialized per member.
  - Writes are one atomic upsert on the keyed connection.
- **App id `com.fitlog.app`, provisional, on both Android and iOS.** `docs/` names no app id; the only
  related string is the `com.fitlog.test` container label in the AR-1 evidence. It is to be confirmed with
  the final name (OW-1, DS-6) before any store upload.
- **Splash placeholder.** A transparent 288 px `assets/splash-mark.png`, so the splash still looks as
  before (the plain surface of each scheme) while the native theme gets the image it needs.
- **Native tab colours.**
  - Selected pill: `secondaryContainer`.
  - Selected icon: `onSecondaryContainer`.
  - Other icons: `onSurfaceVariant`.

  This matches Figma page 02.
- **Consent Switch roles (attempt 3).** In each state, the parts that identify the control and its state
  reach 3:1 against what they touch. Off: the track is `outline` (Android `trackColor.false` and iOS
  `ios_backgroundColor`) and the thumb is `onSurface`. On: the thumb is `primary`, the Momentum accent.
  The on-track fill, `secondaryContainer`, is below 3:1 on `surface` and is not relied on. In Light no role
  clears 3:1 against both `surface` and a `primary` thumb (measured over every palette role).
- **`outlineVariant` stays decorative.** The recipe still generates it as Material's divider role, but no
  UI code may draw it. A purely decorative use must be listed, with its reason, in `decorativeUses` in
  `contrast.test.ts`; any other use fails `decorative roles stay decorative`.
- **Palette provenance, 33 curated pins** (AUTH-01, kept).
- **Light coach outline at 2.70:1** (AUTH-01, kept; conditions in DS-4).
- **Asset glyph roles follow the design.** Legibility is pinned per backdrop. Two Light hero-art shapes
  are decorative gaps at 1.16:1.
- **AppButton focus ring.** It uses the label colour on its own fill, with no availability gate.
- **Box 3 environment.**
  - A disposable Supabase project, `fitlog_ds1_capture_20261202` on ports 563xx, started and stopped
    only with `--workdir` on a scratch copy. The shared 55321 stack was never touched.
  - A synthetic `@example.invalid` member.
  - A debug-signed `assembleRelease` from a clean prebuild.
  - The only local change is cleartext HTTP to the local backend.

## Traps hit
- **One branch commit lacks DS-1 in its subject:** `f545370 chore(checkpoint): preserve unfinished
  ds1-theme progress` (`77f565d` before the rebase). It is the adopted Codex checkpoint, and its message
  was not changed.
- **QA-9 pins `apps/mobile/eslint.config.js` as text.** Any goal that changes the lint config must
  update `REVIEWED_ESLINT_CONFIG` in `scripts/quality/lint-scope.mjs` in the same diff. Its test pins
  first-difference line numbers, so add new entries at the end of the array. QA-9's format check covers
  only touched JavaScript and TypeScript files. Run Prettier on exactly those, never on generated JSON
  such as `momentum.json`.
- **On iOS, `Switch` `trackColor.false` is only the border.** The off track is painted from
  `ios_backgroundColor`. A props-only test cannot see this, so the test checks both props.
- **The branch changes nothing in `apps/mobile/src/theme/{index,theme,tokens}.ts`**, so DS-2 should not
  conflict with it there.
- **SQLCipher bugs appear only in release builds.** Jest and the dev client never exercise SQLCipher. In
  expo-sqlite 57, `withExclusiveTransactionAsync` opens a new, unkeyed connection.
- **A clean uninstall and install did not clear the error**, so a stale file was ruled out. The cause was
  in the code.
- **The scratchpad is shared between parallel agents.** Another agent overwrote this agent's build
  script mid-run. Use a unique subfolder.
- **The worktree guard refuses some shell commands:** `eval`, compound `git`, and large inline scripts.
- **Jest:**
  - importing from `@/theme` needs AsyncStorage mocked, so import `@/theme/themes/momentum` directly;
  - `jest.mock` factories may only reference `mock*` variables;
  - `import/first` wants imports at the top.
- **`expo prebuild` rewrites the `android`/`ios` scripts in `apps/mobile/package.json`.** Revert that
  every time.
- **`adb shell input text` mangles punctuation.** `capture-seed.mjs` now makes alphanumeric passwords.
- **The emulator is shared.**
  - Earlier `com.anonymous.fitlog` installs from DS-1 replaced DS-2's build of that package. DS-2 must
    reinstall its own APK before capturing.
  - The final DS-1 build is the separate package `com.fitlog.app` and is still installed.
  - The emulator was left in `uimode night no`.

## Rebase map
On 3 Dec 2026 the coordinator had the branch rebased twice. The first rebase went from base `5255e35`
onto main `4280463`, bringing in CT-1, G14.app, QA-2 and PL-1. The second went onto main `28e4630`,
bringing in QA-9. Neither had conflicts, and every commit kept its subject. "After" gives the current
hashes. Evidence written before the first rebase cites the "Before" hashes. Hashes from the interim first
rebase were replaced throughout these docs by the current ones.

Attempt 3's commits, current hashes:
- `cd526fd`: the RED test, off track;
- `3d639e2`: the fix, off track;
- `900b86d`: the docs, G1;
- `0c5f768`: the RED test, iOS and thumb;
- `26b7d7d`: the fix, iOS and thumb;
- `bc4c03e`: the follow-up tests;
- `d7fe0bc`: the docs;
- `db1a4ad`: Prettier;
- `151e1e1`: the ESLint pin.

| Before | After | Subject |
|--------|-------|---------|
| `77f565d` | `f545370` | chore(checkpoint): preserve unfinished ds1-theme progress |
| `cbdba59` | `e4251fe` | docs(DS-1): describe the wired colour guard in THEMING.md |
| `b27dc1b` | `3596fcb` | test(DS-1): record runtime gates, guard seen to fail and mutation c… |
| `29b1b98` | `37e8955` | test(DS-1): pin asset glyph backdrops and guard scope per src folder |
| `43c6c78` | `0819221` | fix(DS-1): colour guard ignores SVG url(#id) and href fragment refe… |
| `055a20a` | `7db8f54` | docs(DS-1): evidence index and archived Figma page 02 Today references |
| `9eb1c0d` | `e77ee22` | docs(DS-1): record the release-build capture attempt and its cache … |
| `d3fe7a8` | `7f0ff49` | docs(DS-1): attempt 2 handoff and checkpoint |
| `0ab8197` | `2b1b672` | test(DS-1): encrypted cache must write through its keyed connection… |
| `085bb6d` | `dfaf7e1` | fix(DS-1): members get past sign-in on release builds (keyed SQLCip… |
| `5a1f62a` | `5e46a30` | test(DS-1): app config needs a native id and a splash image (RED) |
| `76559a1` | `298c261` | fix(DS-1): native app id and splash image so prebuild and release b… |
| `2b8b8f1` | `d10b2e7` | test(DS-1): native tab bars take every colour from Momentum roles (… |
| `492553f` | `bf1a13e` | fix(DS-1): theme the native tab indicator and icons |
| `3425b55` | `18b2541` | docs(DS-1): Today in Dark and Light on the release build beside Fig… |
| `e93c437` | `db006d0` | test(DS-1): cache recovery survives a failed replace; first-launch … |
| `992f758` | `13ecbae` | fix(DS-1): save a new cache key only after the file opens; one open… (the APK's source) |
| `e79e8f6` | `4209d1d` | test(DS-1): keep cache test imports at the top for lint |
| `d6d52ef` | `7a8dbf2` | docs(DS-1): Today in Dark and Light on the fixed release build besi… |
| `52596ec` | `881c3c1` | docs(DS-1): handoff and checkpoint for attempt 2, all three boxes met |
| `7eb139f` | `37f659f` | test(DS-1): pin key-read and key-save failures, close masking, clea… |
| `8621d22` | `1a14b0c` | docs(DS-1): true mutation counts, tdd-guide follow-up and final gat… |
