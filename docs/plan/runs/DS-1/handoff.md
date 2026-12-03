# Handoff — DS-1 · Colour tokens and theme        attempt 2 · plan/ds-1-colour-tokens · last production-source commit 992f758 (later commits change only tests and docs)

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

The earlier attempt's 602-line Codex handoff is in git history at `77f565d:docs/plan/runs/DS-1/handoff.md`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The palette regenerates from seed `#C6F432` by script with no diff, and contrast tests pin every text, action, error, coach and gym pair in both themes, including the light-lime-as-container rule | yes (one recorded gap) | `pnpm --filter @fitlog/mobile theme:generate` prints `momentum.json matches its recipe: seed #C6F432, Material vibrant 2025, 33 recorded curations, no diff.` `src/theme/__tests__/contrast.test.ts` has 145 cases: the six families × both schemes, `covers every text, action, error, coach and gym family in both schemes`, and `describe('the light lime is a container, never ink')`. `src/ui/__tests__/momentum-asset-contrast.test.ts` (54 cases) measures each glyph on its design backdrop. Mutation E fails 10 named tests and mutation D fails both seed-drift tests. **Gap, pinned and not passed:** Light `coachOutline` on `coachContainer` measures 2.70:1, below 3:1. It is pinned as a known gap under the recorded AUTH-01 decision; its conditions move to DS-4. Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`, `palette-regeneration.md`, `contrast-matrix.md`. |
| The lint guard rejects a literal colour outside theme files (seen to fail) | yes | The probe file `src/ui/__guard_probe__.tsx` makes `pnpm exec eslint` exit 1 with 3 `fitlog-colors/no-literal-color` errors. **G1, guard unwired:** the named colours pass; `test-design-rules.cjs` fails with `AssertionError … must reject a literal colour in UI code. 0 !== 1`; color-guard fails 17 of 114 on the final suite (10 of 101 on 2 Dec, before attempt 2 added 13 cases, the 7 per-`src`-folder ones among the new failures). Restored to an empty diff. The guard is proven on every top-level `src/` folder. Evidence: `docs/evidence/DS-1/runtime-2026-12-02.md`. |
| Today in both themes on an Android release build sits beside Figma page 02 in `docs/evidence/DS-1/` | yes | Side by side: `docs/evidence/DS-1/today-dark-side-by-side.png` (Figma 7-101) and `today-light-side-by-side.png` (Figma 11-420). Native-size captures: `release-today-{dark,light}.png`. Build: debug-signed `assembleRelease`, arm64-v8a, APK SHA-256 `101e61f994ab5e3899566014a0fee3ffa8e5df5268486738efd08f36850f1964`, from `992f758`. Device: AVD `fitlog-test` (Android 14, 1080×2400 @420 dpi), clean uninstall and install, then sign-in of a synthetic member on a disposable Supabase project; theme switched with `cmd uimode night yes/no`. Every colour on screen matches the Figma role. The layout and content differences belong to SC-3 and DS-4. Method, root cause, fix and decision: `docs/evidence/DS-1/today-release-capture.md`. |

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
| Root check | `pnpm check` (typecheck, lint, test, plan:build --check) on the final tree (with the tdd-guide follow-up tests) | exit 0. Mobile: `Test Suites: 23 passed, 23 total` · `Tests: 736 passed, 736 total`. `Design rules verified: … fitlog-colors/no-literal-color is wired …`. Domain and plan tests: `# fail 0`. `plan.json and board.html match GOALS.md`. |
| Palette | `pnpm --filter @fitlog/mobile theme:generate` | `… 33 recorded curations, no diff.` |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` at `992f758` | exit 0: `› ios bundles (1)`, `› android bundles (1)`, `Exported: .expo/export-native`. Every later commit changes only tests or docs, so the bundle is unchanged. |
| Release build | `expo prebuild --platform android --no-install --clean`, then `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` | `BUILD SUCCESSFUL` from the committed config, with no prebuild or resource workaround. The only local change is cleartext HTTP to the local evidence backend. |
| Backend | not run | `src/data/cache.native.ts` is device-local storage: no backend code and no contract. Its tests run in `pnpm check`. No `supabase/`, `packages/domain/` or `scripts/backend/` file changed. |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| Attempt 1 / Codex phases (`77f565d`) | The contrast matrix, generator, guard, asset roles and AppButton focus ring pass (all were "UNRUN, predicted") | Yes. 490/490 on the first run, and the mutations matched their predictions apart from two explained count differences. |
| Attempt 1 | DS-3's `src/motion/**` might trip the stronger guard | No. `pnpm lint` passes over it. |
| QA-1 (Done) | Theme tests and the design-rule lint exist | Yes. |
| `src/data/cache.native.ts` (S8) | The encrypted cache works on device | **No.** It failed on every release build, and DS-1 fixed it (see below). |

## Mutation checks
Each mutation was applied alone, then restored. Full output is in `docs/evidence/DS-1/runtime-2026-12-02.md`
and `today-release-capture.md`.

- **Colour guard:**
  - G1, unwiring the guard: the AssertionError above, and 17 of 114 fail on the final suite, the 7 per-`src`-folder cases among them (10 of 101 on 2 Dec).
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

## Review findings left open
`code-reviewer`, `security-reviewer` and `tdd-guide` reviewed `git diff main...HEAD`. `code-reviewer` and
`security-reviewer` reviewed the cache, config and tab follow-up again, and `tdd-guide` audited it
(`d3fe7a8..HEAD`). None found anything critical. `tdd-guide` confirmed every test commit came before its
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
landed in `085bb6d`, one commit before its test (`e93c437`). The test now covers it.

Left open (none high):
- **medium · `no-literal-color.cjs:28`.** A short hex after a space in plain text (`"Set #100"`) is
  reported as a colour. Narrowing the rule would miss shadow strings.
- **medium · tdd #2.** The light-lime rule is pinned on roles and glyphs, not in lint:
  `color: theme.colors.primaryContainer` passes lint. Current code complies.
- **medium/low · `contrast.test.ts:68`.** `outlineVariant` is marked decorative, but the Switch off-track
  in `OnboardingScreen.tsx:27` uses it.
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
- **Auth/onboarding.** The Switch off-track (`outlineVariant`) is below 3:1.
- **QA-2.** Several contrast claims in docs/22 §4 are false as measured (`contrast-matrix.md`).
- **QA-9.** `@typescript-eslint/parser` is used but not declared in `apps/mobile`.

## Requests for other lanes' files
- None outstanding. Under the coordinator's waiver DS-1 changed:
  - `app.config.ts` (PL);
  - `src/data/cache.native.ts` (S8);
  - the two `_layout.native.tsx` tab layouts (SC).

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
- **One branch commit lacks DS-1 in its subject:** `77f565d chore(checkpoint): preserve unfinished
  ds1-theme progress`. It is the adopted Codex checkpoint. History was not rewritten.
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
