# Handoff — G14.app · Strings catalog, locale formats and the Hindi spine        attempt 2 · `plan/g14.app-i18n-hindi-spine` · see final commit

**Outcome claimed.** The spine is in place and live in the app:
- the catalog;
- the en-IN and hi-IN formatters;
- the user-facing literal scan;
- the language preference.

Each part is backed by tests that ran, and every guard was mutation-checked: 40 deliberate breaks, all
caught by a named failing test.

The language preference is saved three ways:
- through the profile contract already on `main`;
- in the encrypted member cache;
- on the device, for screens before sign-in. `LanguageProvider` is mounted in the root layout, and
  onboarding sends the device language.

Attempt 1 (Codex) had no shell and left every test unrun. Attempt 2 adopted that work through merge
`b91a34d`, then ran it, fixed it and extended it. Nothing in this handoff rests on an unrun claim.

The coordinator waived lane ownership of `src/app/_layout.tsx` (S3) and
`src/features/auth/OnboardingScreen.tsx` (S3) for the mount change, because the owner is a solo
developer and lanes are not separate people. Those are the only out-of-lane code files in the diff.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| The catalog parity test and a source scan for user-facing literals each fail on a planted literal, and the scan covers every directory that holds screens | yes | See [box 1 evidence](#box-1-evidence) |
| en-IN and hi-IN formatter tests pass (₹1,00,000, dates, plurals, units) | yes | See [box 2 evidence](#box-2-evidence) |
| The language preference persists locally and through the profile contract, and docs/23 §9 states the rule: every string on a screen goes through the catalog | yes | See [box 3 evidence](#box-3-evidence) |

### Box 1 evidence

**Command:** `pnpm --filter @fitlog/mobile exec jest --runInBand src/lib/i18n` → `Tests: 90 passed, 90 total`.

**Parity test** (`catalog.test.ts`):
- "fails on a planted literal that only one catalog carries";
- "fails on empty copy and on placeholders that differ between languages".

**Scan tests** (`copy-literals.test.ts`):
- "fails on a planted literal in every screen directory (scratch copy only)";
- "passes a real screen as it is and fails it with one planted literal";
- "fails a real screen on a planted const, alert button or screen title…".

**Coverage** ("covers every directory that holds a screen, including route groups"):
- The test lists the screen directories by name: `(member)`, `gym/[gymId]/(tabs)` and `src/data`, which
  holds MemberProvider's screens.
- It also asserts that the scanner's file list equals an independent walk of every `.ts` and `.tsx`
  file under `src/`.

**Scan CLI:** `node apps/mobile/scripts/copy-literal-scan.cjs` → `Copy literal scan passed: 141 files, 13 baselined literals in other lanes' screens`.

**Mutations killed:**
- inherited guards M01–M14;
- N02 and R04.

All are recorded in `docs/evidence/G14.app/mutation-checks.md`.

### Box 2 evidence

**Tests** (`format.test.ts`, 26 tests):
- "en/hi shows ₹1,00,000 with Indian grouping";
- "en/hi groups digits the Indian way and keeps Latin digits";
- "agrees with the CLDR grouping the platform ships";
- "agrees with CLDR currency formatting for INR";
- "formats a local date in English" and "formats the same dates in Hindi";
- "names weekdays in both languages";
- "handles leap days and refuses dates that do not exist";
- "shows a 12-hour wall clock in the given IANA zone";
- "places an instant on the local date of its zone";
- "follows the CLDR one/other rules for English and Hindi";
- "formats counted nouns with grouped numbers";
- "chooses the plural form from the number it shows";
- "formats canonical measures with the PRD §4.2 display precision";
- "formats the same measures in Hindi";
- "converts from canonical kg and cm with the PRD factors";
- "shows a dash, never a crash or NaN…".

**Command:** same as box 1, which passes.

**Mutations killed:** M15 (Indian grouping), M16 (Hindi plural), N05 (L1), R05 and R06.

### Box 3 evidence

**Through the profile contract** (`profile-language.test.tsx`).

The contract on `main` is the AR-1 binding "direct profiles column update". The tests below assert it
against the migrations:
- "constrains profiles.locale to exactly the languages the catalog ships": the `check (locale in ('en','hi'))` constraint equals `SUPPORTED_LOCALES`, and no later migration alters it;
- "lets a member update their own locale column, and onboarding validates the same set": `grant update(…locale…)` after the last revoke, the own-row `profile_update` policy, and `complete_onboarding`'s `p_locale` check;
- "exposes locale on the generated profile row and update types": types, enforced by `tsc` in `pnpm check`.

"is written through the profile contract, applied, and kept in the member cache on the device" drives
the real MemberProvider and ProfileScreen. Picking हिन्दी and saving sends exactly one
`profiles.update({…locale:'hi'…}).eq('id', <own id>)`.

**Locally, signed in (encrypted member cache):**
- The test above shows the language saved as `__profile.locale`.
- "comes back from the member cache after a relaunch with no network".
- "applies the account language when the profile loads online, over the cached copy".
- "keeps the old language everywhere when the profile write fails".

**Locally, before sign-in (device copy, through the real root layout)** (`root-language.test.tsx`).
This file runs on a simulated Hindi device and renders the real `RootLayout`:
- "signs a Hindi device up in Hindi and keeps Hindi on the device":
  - onboarding is shown in Hindi;
  - `complete_onboarding` receives `p_locale: 'hi'`;
  - the device copy is then written once, as `'hi'`. English is never written.
- "opens signed out in the language saved on the device, over the device language": a saved `'en'`
  opens the sign-in screen in English on a Hindi device.
- "opens signed out in the device language when nothing is saved": control.
- Store-level tests in `profile-language.test.tsx` and `language.test.tsx`:
  - the account overrides an older device choice (D-G14-5);
  - the hydration races;
  - "opens in Hindi on a Hindi device".

**RED before the change**, on `ec2731c`:
- `Expected: "hi" Received: "en"` (onboarding sent `'en'`);
- `Unable to find an element with text: Train. Eat.` (the saved language was ignored).

The output is in `mutation-checks.md`, run 4.

**Mutations killed:**
- N08: ProfileScreen stops writing `locale`;
- N09: it stops applying the language;
- N10: MemberProvider ignores the profile language;
- N12: the migration allows `'ta'`;
- N13: the grant is dropped;
- S01: onboarding sends `'en'`;
- S02: the provider is unmounted;
- S03: the provider is moved inside MemberProvider;
- S04: the saved device value is never applied.

**docs/23 §9 rule 4** now reads "Every string on a screen goes through the catalog…", names the literal
scan and its test, and says what the scan does not detect. The test "is the guard docs/23 §9 names…"
pins the text, and mutation N01 was killed.

## Acceptance evidence

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| none | — | — | `status.mjs show G14.app` lists no ledger row, and `ACCEPTANCE.md` does not name G14.app | no |

## Gates

All gates ran on this branch on 3 December 2026, on `798c28a`, the last code and evidence commit. Only
this handoff and the checkpoint follow it.

| Gate | Command | Result |
|------|---------|--------|
| Install | `pnpm install --frozen-lockfile` | exit 0 |
| Standard check | `pnpm check` | exit 0. Domain `# pass 37 # fail 0`. Mobile `Test Suites: 19 passed, 19 total` and `Tests: 264 passed, 264 total`. Plan `# pass 22 # fail 0`. `Design rules verified…`. `plan.json and board.html match GOALS.md` |
| i18n suites | `pnpm --filter @fitlog/mobile exec jest --runInBand src/lib/i18n` | `Tests: 90 passed, 90 total` |
| Native JS export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0. `iOS Bundled … (1560 modules)` and `Android Bundled … (1704 modules)`, `Exported: .expo/export-native` |
| Plan build | `node scripts/plan/build.mjs --check` | `plan.json and board.html match GOALS.md` |
| Backend | `pnpm backend:test` | Not required: no change under `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/`. The shared stack on port 55321 was not touched |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| Attempt 1 (Codex) | Catalog spine, formatters, scan, baseline and device store, all written but never run | **Held.** All 67 inherited tests passed on the first run, and all 17 planned mutations were killed (run 1) |
| Attempt 1 | "No frozen preferences contract exists; box 3's contract half unprovable until MB-1" | **Did not hold.** `profiles.locale` (check, grant and policy) is the AR-1 binding on `main`. It is now tested |
| QA-1 | `pnpm check` green on `main` | Held, re-run as part of this branch's gate |
| AR-1 | Profile binding is a direct `profiles` column update, Partial, owner MB-1 | Held (`docs/architecture/003-architecture-freeze.md:1005`). The migration tests check the parts it names |

## Mutation checks

All 40 are in `docs/evidence/G14.app/mutation-checks.md` (four runs; 40 killed, 0 survived). The runner
and the specs are in `docs/evidence/G14.app/mutation/`.

A first attempt at run 4 used malformed specs for S02 and S03. Those results were discarded and the
specs corrected, as the evidence file explains.

Representative lines:
- M01 parity ignores missing keys → `✕ fails on a planted literal that only one catalog carries`
- M05 scan skips `src/data` → `✕ covers every directory that holds a screen, including route groups`
- M15 thousands grouping → `✕ en shows ₹1,00,000 with Indian grouping`
- N03 Progress puts the Hindi unit in the number face → `✕ Progress shows body weight as a number with its Hindi unit in a Devanagari font`
- N08 ProfileScreen drops `locale` from the update → `✕ is written through the profile contract…`
- N12 the migration allows `'ta'` → `✕ constrains profiles.locale to exactly the languages the catalog ships`
- R01 the device language is always English → `✕ opens in Hindi on a Hindi device when nothing has been chosen (PRD §5.3)`
- S01 onboarding sends `'en'` → `✕ signs a Hindi device up in Hindi and keeps Hindi on the device`
- S02 the provider is unmounted → `✕ signs a Hindi device up…` and `✕ opens signed out in the language saved on the device…`
- S03 the provider is moved inside MemberProvider → the same two tests fail

## Review findings left open

The self-review used code-reviewer, security-reviewer and tdd-guide on `git diff main...HEAD`. The one
High finding, that `LanguageProvider` was unmounted, is **resolved**: it is mounted with the onboarding
fix (`647da88`). No critical or high finding remains.

- **medium · tdd-guide gap 8 · dates are spot-checked.**
  - Only October and March are pinned in Hindi.
  - Node's CLDR spells Hindi October अक्टूबर, while the app's table has अक्तूबर.
  - Handed to G14.hi, the Hindi reviewer, for spelling.
- **low · format.ts · `formatNumber`, `formatDate` and `weekdayName` still throw on bad input during
  render.**
  - Measures now show `—` instead.
  - No reachable path was found: dates are Zod-validated, and the weekly goal is 1–7.
  - The app has no error boundary (S3/SC-7).
- **low · `copy-literal-scan.cjs` `scanSource` (~127 lines) · long closure.** A refactor would risk the
  mutation-checked behaviour for no functional gain.
- **low · `copy-literal-scan.cjs:419` · `removeTree` accepts any `fitlog-copy-scan-*` folder in the temp
  directory.** Only tests call it, and it cannot reach outside the temp directory.
- **low · `copy-literal-scan.cjs:408` · `writeScratchTree` leaves its temp folder behind when it rejects a
  path.** Test-only.
- **low · `format.ts` `formatDateTime` · builds the wall clock twice per call.**
- **low · `locale.ts` · the device language is cached for the life of the process.** An Android
  language change applies on restart; Android normally restarts the activity anyway.
- **low · six migrated screens have no Hindi render test:** EditSet, History, Plates, Programme,
  Schedule and NewGoal. The literal scan covers their text, and SC-2/SC-3 own their screen tests.
- **info · existing accounts keep `'en'` and write it to the device.**
  - Accounts created before this change have `profiles.locale = 'en'`, the old onboarding default.
  - Under D-G14-5 the account wins, so after their next sign-in the device copy becomes `'en'`.
  - They can switch on the profile screen.
- **info · sign-out keeps the device language.** It is a display preference, not personal data.

## Left undone, and why

- **The MB-1 parts of the profile contract.** The binding exists, but MB-1 still has to add:
  - a versioned preferences command and envelope;
  - a profile revision or a stated concurrency rule;
  - a `localeSchema` in `packages/domain`;
  - `loadProfile` parsing `locale` instead of casting it (`src/data/api.ts:25`).

  `setCurrentLocale` now tolerates a bad value (L2), so a corrupted cache can no longer lock the app.
- **M6, a locale-aware decimal parser.** It is not on the card. See "Found for other goals".
- **A language picker before sign-in.** No such screen exists. The device copy is kept from the
  account and restored before sign-in. A picker on the auth screens would be SC-5's.

## Found for other goals

- **MB-1:**
  - the profile-contract gaps listed above;
  - mapping AR-1 error codes to catalog keys, because raw `e.message` English reaches screens.
- **SC-2:** `value.replace(',', '.')` and `Number("1,500")` misread Indian grouping in EditSetScreen
  and ProgrammeScreen (review M6). A shared `parseDecimal(text, locale)` in the spine is the natural
  home.
- **SC-1, SC-4, SC-6, G17.app:** remove your baseline entries in
  `apps/mobile/scripts/copy-literal-baseline.json`. The baseline is pinned shrink-only.
- **SC-7, G17.app:** `toLocaleString` and raw `Intl` in SyncScreen, GymHomeScreens, ReceiptScreen and
  FreezeScreen should use `formatDateTime`.
- **SC-3, MB-1:** the profile `weightUnit` and `lengthUnit` are not applied yet. `formatWeight` and
  `formatLength` are ready.
- **G14.hi:**
  - review the Hindi `weekProgress` wording (`इस हफ़्ते · {goal} में से {done}`);
  - review the unit symbols and the month spellings.
- **Domain (S8):** `platePairs` loops forever on huge finite targets such as `1e300`. Cap the target.

## Requests for other lanes' files

1. **S3: `src/ui/AppText.tsx`.** Use `useLocale()` rather than `getCurrentLocale()`, so a language
   change re-renders the open screens without navigating.
2. **SC-6: `ProfileScreen.tsx`.** Use `LANGUAGE_NAMES` from `@/lib/i18n` for the two choices. That
   removes 2 baseline entries.
3. **MB-1: `src/data/api.ts` `loadProfile`.** Validate `locale` instead of casting it.

## Decisions forced (for the tracker decision log)

- **D-G14-1, money.** Money shows 2 decimals by default, per PRD §4.2. `{ wholeUnits: true }` gives
  `₹1,00,000` for whole rupees. Paise are integers and are never rounded.
- **D-G14-2, digits and grouping.** Both languages use Latin digits and Indian grouping, as the CLDR
  hi-IN default does. Output is built from tables rather than `Intl`; `Intl` is used only for
  wall-clock parts.
- **D-G14-3, unit precision.** The PRD §4.2 precision is a maximum, with trailing zeros trimmed.
  Missing or non-finite values show `—`.
- **D-G14-4, baseline.** Literals already in other lanes' screens sit in a shrink-only baseline pinned
  in the test, each naming its owning goal. G14.app may not own an entry.
- **D-G14-5, device language copy (decided and live).**
  - The account language is the source of truth once the profile loads.
  - The device copy, held by `LanguageProvider` around `MemberProvider`, mirrors every explicit
    language: a profile load or a profile save.
  - Before sign-in, the saved device copy applies. With nothing saved, the app follows the device
    language.
  - Onboarding sends the current language, so a new account starts in the device's language.
  - An unsupported stored or profile value falls back to following the device.
- **D-G14-6, phrases with numbers.** A phrase that contains numbers is one catalog entry with named
  placeholders, for example `weekProgress`. It is never built from pieces, so Hindi word order is a
  translation choice.
- **D-G14-7, lane waiver.** The coordinator waived S3 ownership of `_layout.tsx` and
  `OnboardingScreen.tsx` for the provider mount and onboarding locale. The reason is that the owner is a
  solo developer.

## Traps hit

- In the test environment the device locale is en-US, and English is also the fallback, so
  "follows the device" tests cannot catch a change to "always English". Fixes:
  - in `language.test.tsx`, an isolated module with a spied `Intl.DateTimeFormat` that resolves `hi-IN`;
  - in `root-language.test.tsx`, the same spy installed before anything reads the device language.

  The spy has to keep the `timeZone` that OnboardingScreen reads.
- `act` warnings from MemberProvider's async session read and ProfileScreen's `finally`. The fix is to
  flush inside `act`.
- `LanguageProvider` renders its fallback while it reads, after the splash has hidden. The layout
  passes its loading view, so there is no blank frame.
- Mutating other lanes' files and migrations is fine *temporarily*, to prove a test can fail. The
  runner restores them in `finally`, and `git status` stayed clean.
