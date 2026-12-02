# DS-1 box 3: Today on an Android release build, beside Figma page 02

**Result: not met.** Today did not render on the release build. After sign-in, the member workspace
stops at a local-cache error, before any member screen:

```text
Call to function 'NativeDatabase.prepareAsync' has been rejected.
→ Caused by: Error code : file is not a database
```

The error comes from the encrypted local store, `apps/mobile/src/data/cache.native.ts` (SQLCipher with
a SecureStore key, used by `src/data/MemberProvider.tsx`). That code belongs to the S8 member-backend
lane (MB-1/MB-3), not to DS-1. DS-1 did not change it. Patching it locally for the capture would mean
the APK no longer matches this branch, so it was not done.

| File | What it shows |
|---|---|
| [`figma-02-7-101-today-dark.png`](figma-02-7-101-today-dark.png) | The reference: Figma page 02, B-01 Today, Dark (node 7-101, from the 1 Dec 2026 archive) |
| [`figma-02-11-420-today-light.png`](figma-02-11-420-today-light.png) | The reference: Figma page 02, B-01 Today, Light (node 11-420) |
| [`release-today-blocked-cache-error-dark.png`](release-today-blocked-cache-error-dark.png) | The release build after sign-in: the cache error in place of Today |
| [`release-auth-dark.png`](release-auth-dark.png), [`release-auth-light.png`](release-auth-light.png) | **Not box 3.** The same release build's sign-in screen with the system in Dark and in Light. This is device proof that both Momentum schemes render from the generated palette and follow the system mode. Its design references are on archive page 06 (Auth). |

## Method

- **Build.** `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`. This is the release variant
  signed with the generated debug keystore, which is fine for local evidence and not a store build.
  - JS bundle: Hermes, `NODE_ENV=production`.
  - APK SHA-256: `a0cdbbdc7a159220fef7c3c817faad9441ed4d67f0170a7a304e18431c879bfb`, 50,975,466 bytes.
  - Source: branch `plan/ds-1-colour-tokens` at `055a20a`. It holds every source change in this
    goal; the commits after it change docs only.
- **Native project.** `expo prebuild --platform android --no-install`. `apps/mobile/android/` is
  gitignored and not committed. Local-only changes, none committed:
  - `android.package: 'com.anonymous.fitlog'` set temporarily in `app.config.ts`, because prebuild
    refuses without one; reverted afterwards;
  - `android:usesCleartextTraffic="true"` in the generated main manifest, so the release build can
    reach a local HTTP backend;
  - a placeholder `res/drawable/splashscreen_logo.xml`, because `app.config.ts` sets no splash image and
    prebuild references a drawable that is missing;
  - `prebuild` rewrote `apps/mobile/package.json` scripts; reverted.
- **Backend.** A **disposable** local Supabase project, not the shared 55321 stack:
  - a scratch copy of `supabase/` with `project_id = "fitlog_ds1_capture_20261202"` and ports
    563xx (API `127.0.0.1:56321`);
  - started with `supabase start --workdir <copy> -x studio,imgproxy,logflare,vector,realtime,storage-api,edge-runtime,postgres-meta,supavisor`;
  - all migrations from `supabase/migrations/` applied;
  - the build had `EXPO_PUBLIC_SUPABASE_URL=http://10.0.2.2:56321` and that project's local publishable
    key baked in.
- **Synthetic member.** [`capture-seed.mjs`](capture-seed.mjs), with keys passed as arguments:
  - an `@example.invalid` account named "Arjun", weekly goal 4;
  - the current programme with a "Push day" of 6 exercises;
  - completed sessions on 30 Nov and 1 Dec 2026;
  - 96 g of a 140 g protein target on 2 Dec 2026.
- **Device.** The shared AVD `fitlog-test`: Android 14, arm64-v8a, 1080 × 2400 at 420 dpi, which is
  411 × 914 dp against Figma's 412 × 915. The theme was switched with `adb shell cmd uimode night yes|no`,
  and captures were taken with `adb exec-out screencap -p`. All work held the shared
  `.fitlog-android.lock`.
- **Repro of the blocker.**
  1. `pm clear com.anonymous.fitlog`, then launch, which shows the sign-in screen.
  2. Sign in with the synthetic account. The server accepted the credentials, so the network path
     works.
  3. The error screen above appears. **Retry** shows the same error.
  4. `run-as` is refused (`package not debuggable`), so the database file cannot be inspected on this
     build.
  - The symptom is recorded, not the cause. One unverified hypothesis: the stored SecureStore key does
    not match the key the file was created with. That would happen, for example, if two first opens
    raced, each generating a key.

## To redo box 3 once the cache works (minutes)

1. Start the disposable stack from a scratch copy, as above. Never start it from the repo root, which
   targets the shared stack.
2. Run `node capture-seed.mjs <publishable> <secret> <out.json>`.
3. Run `prebuild`, apply the three local-only changes, then `assembleRelease` with the two
   `EXPO_PUBLIC_*` values, under the lock.
4. Install, sign in, then capture Today with `night yes` and `night no`, and place the captures beside
   the two Figma PNGs here.
