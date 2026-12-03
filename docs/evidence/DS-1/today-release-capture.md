# DS-1 box 3: Today on an Android release build, beside Figma page 02

**Result: met.** Today is captured in Dark and Light on a release build, beside the Figma frames. To get
there, the release build had to be made usable: before the fix, no member could get past sign-in.

| Theme | Side by side (Figma left, release right) | Figma frame | Release capture |
|---|---|---|---|
| Dark | [`today-dark-side-by-side.png`](today-dark-side-by-side.png) | [`figma-02-7-101-today-dark.png`](figma-02-7-101-today-dark.png) (node 7-101) | [`release-today-dark.png`](release-today-dark.png) |
| Light | [`today-light-side-by-side.png`](today-light-side-by-side.png) | [`figma-02-11-420-today-light.png`](figma-02-11-420-today-light.png) (node 11-420) | [`release-today-light.png`](release-today-light.png) |

## What matches, and what does not (and whose it is)

**Colour, which is DS-1's.** Every surface and ink on the captured screen is a Momentum role. Each one
matches the role Figma draws in the same place, in both schemes:
- the warm-grey surface and cards (`surface`, `surfaceContainer`);
- the lime hero (`primaryContainer`) with `onPrimaryContainer` ink;
- the lime logged days in the week strip;
- the tonal card (`secondaryContainer` with `onSecondaryContainer`);
- the `primary` accent text ("Settings", today's weekday);
- the tab bar's selected pill.

**The tab pill changed during this capture.** The first capture showed Android's default lavender pill
under the selected tab. That is not a Momentum colour, so it was fixed here: `src/ui/native-tab-colors.ts`
now draws `secondaryContainer`, the same as Figma, with a test and a mutation check.

**Layout and content, which are not DS-1's.** They belong to SC-3 (Today) and DS-4 (components):
- the greeting, avatar and bell;
- the hero art, the plan meta line, and the play icon on Start workout;
- Start workout is a tonal (secondary) button, not the dark filled one;
- logged days are a lime fill with a date rather than a check glyph;
- there is no streak chip, "This week's win" or gym card;
- tab labels show only on the selected tab.

**Data.** Protein reads 0 g because the synthetic meals are dated 2 Dec, and the capture ran on 3 Dec
(IST).

## The release-build blocker, root-caused and fixed

**Symptom** (a build at an earlier commit, `d3fe7a8`, rebased as `7f0ff49`). After sign-in the app showed
`Call to function 'NativeDatabase.prepareAsync' has been rejected. → Caused by: Error code : file is not a database`
(`release-today-blocked-cache-error-dark.png`).
- A **clean uninstall and install** of that same APK showed the same error
  (`release-before-fix-clean-install-dark.png`).
- So it was **not a stale file** left by an earlier install.

**Root cause.**
- `src/data/cache.native.ts` opened the SQLCipher file and ran `PRAGMA key` on that connection.
- It then wrote through `withExclusiveTransactionAsync`. In expo-sqlite 57 that call opens a **new native
  connection**: `Transaction.createAsync` sets `useNewConnection: true`
  (`node_modules/expo-sqlite/src/SQLiteDatabase.ts`).
- The new connection never received the key, so its first prepared statement read an encrypted file
  unkeyed and failed with SQLITE_NOTADB.
- SQLCipher itself was enabled (`expo.sqlite.useSQLCipher=true`), and the key was applied before the first
  statement on the main connection, so the other suspected causes did not apply.
- Development builds do not use SQLCipher, so the bug showed only in release builds.

**Fix, test first.**
- `src/data/__tests__/cache-native.test.ts` uses a fake of expo-sqlite in which each connection holds its
  own key. Before the fix it failed with the same message; it passes after.
- Writes are now one atomic upsert on the keyed connection.

**Recovery decision** (recorded in the handoff).
- On open, the file's readability is checked.
- If the file is unreadable under a key **created in this call**, its key no longer exists and nothing
  in it can ever be decrypted. That happens after an earlier install, or after a backup restored without
  its keystore entry. Such a file is replaced.
- With a **stored** key the file is **never deleted**, because unsynced work may still be in it; the error
  is surfaced instead.
- A new key is saved only after the file opens with it, so a failed recovery can run again.
- Opens are serialized per member, so two first-launch opens cannot encrypt one file under two keys.

**Mutation checks** (each restored):

| Mutation | Tests that failed |
|---|---|
| The exclusive transaction put back | 5 of 8 (every test that writes): `✕ writes and reads back through the keyed connection…`, `✕ reopens the same file…`, `✕ replaces a file left without a key…`, `✕ gives the recovery another chance…`, `✕ opens one owner at a time…`. Each fails with "file is not a database". |
| Recovery allowed with a stored key | `✕ never deletes a file whose stored key exists…` |
| No readability probe | `✕ replaces a file left without a key…` |
| No per-member serialization | `✕ opens one owner at a time on first launch…` |
| The key saved before the file opens | `✕ gives the recovery another chance…` |

## Method

- **Build.** `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`.
  - It is the release variant signed with the generated **debug** keystore, which is fine for local
    evidence and is not a store build.
  - JS: Hermes, with `NODE_ENV=production`.
  - APK SHA-256: `101e61f994ab5e3899566014a0fee3ffa8e5df5268486738efd08f36850f1964`.
  - Source: branch `plan/ds-1-colour-tokens` at `992f758` (rebased as `13ecbae` on 3 Dec; map in the handoff). That was every source change in this goal up to attempt 2; attempt 3 changed only the onboarding consent Switch, which is not on Today.
- **Native project.** `expo prebuild --platform android --no-install --clean`, run from the committed
  `app.config.ts`. That file now sets `android.package`/`ios.bundleIdentifier` `com.fitlog.app` and a
  splash image, so prebuild and the release build need no workaround.
  - `apps/mobile/android/` is gitignored.
  - Prebuild rewrites the `android`/`ios` scripts in `apps/mobile/package.json`; that change was
    reverted.
  - **One local-only change**, for the evidence environment only: `android:usesCleartextTraffic="true"`
    in the generated manifest. It lets the release build reach the local HTTP backend at
    `10.0.2.2:56321`; production uses HTTPS.
- **Backend.** A **disposable** Supabase project, not the shared 55321 stack:
  - a scratch copy of `supabase/` with `project_id = "fitlog_ds1_capture_20261202"` and ports 563xx;
  - started and stopped only with `--workdir <copy>`;
  - every migration applied;
  - its local publishable key baked into the build as `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
- **Synthetic member.** Created by [`capture-seed.mjs`](capture-seed.mjs), with keys passed as arguments:
  - "Arjun", `@example.invalid`, weekly goal 4;
  - the current programme, whose "Push day" has 6 exercises;
  - sessions completed on 30 Nov and 1 Dec;
  - a body weight of 78.4 kg;
  - a protein target of 140 g.
- **Device.** The shared AVD `fitlog-test`: Android 14, arm64-v8a, 1080 × 2400 at 420 dpi (411 × 914 dp,
  against Figma's 412 × 915).
  - **Sequence:** `adb uninstall`, `adb install`, then sign in with `night yes` and capture, then
    `cmd uimode night no` and capture. The theme follows the system live.
  - All of it ran under `/Users/Adya/personals/.fitlog-android.lock`, released by a trap.
  - The side-by-side images scale each image to 1200 px tall; the individual PNGs are native size.
- **Not box 3.** `release-auth-dark.png` and `release-auth-light.png` are the earlier build's sign-in
  screen in both schemes.
