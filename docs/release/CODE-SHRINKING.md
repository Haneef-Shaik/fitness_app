# Code shrinking on Android (R8)

Every Android **release** build runs R8: the Play bundle, the staging APK, the journeys' APK and the dev APK. It removes the
Android and library code nothing uses, and shortens the names of what is left. `apps/mobile/plugins/with-code-shrinking.js`
turns it on, and the Play bundle's build stops if the generated project no longer takes the setting.

## What it does and does not do

- It makes the app smaller: the Android code went from 57.8 MB to 21.3 MB, and the unsigned upload from 90.2 MB to 85.5 MB
  (26 December 2026). Most of the rest is native libraries, which R8 does not touch.
- It is not protection for the source: the repository is public.
- It does not touch FitLog's own JavaScript, which Hermes compiles to bytecode.
- It hides no secret. An address or a key inside the app can still be read from it.
- Resource shrinking stays **off**. React Native finds images by name at run time, which R8 cannot see, so it could remove one
  that is used.

## When a library breaks

R8 cannot see code that is reached by name at run time. The build then succeeds and the feature fails on the phone, often
quietly: a caught error can look like "no screenshot" or "no result".

1. Look in `adb logcat` for `ClassNotFoundException`, `NoClassDefFoundError`, `NoSuchMethodError`, `NoSuchFieldError` or
   `UnsatisfiedLinkError`.
2. Find the real name of a shortened one in `apps/mobile/android/app/build/outputs/mapping/release/mapping.txt`.
3. Add a `-keep` rule for that class only. A FitLog module takes it through `consumerProguardFiles` in its `build.gradle`; for a
   library, let `with-code-shrinking.js` append it to `android/app/proguard-rules.pro`, since `expo prebuild` makes that file again
   on every build.
4. If the build stops on missing classes, read
   `apps/mobile/android/app/build/outputs/mapping/release/missing_rules.txt` and check each class before adding a `-dontwarn`.

A debug build is not shrunk, so it proves nothing here. After adding or upgrading a native library, run the journeys
(`journeys/README.md`) on a phone, then try by hand what they do not reach: a real barcode scan, the home-screen widget, weight
sync with Health Connect, a receipt PDF, a problem report with its screenshot, and linking Google (the dev APK only).

## When the build runs out of memory

R8 runs inside Gradle. The same plugin gives Gradle 4 GB of heap and 1 GB of metaspace, because the React Native template's 2 GB
and 512 MB were too little for the hosted build. If a build stops with `OutOfMemoryError`, raise those two numbers there. The
hosted machine has 16 GB, and the journeys' emulator takes 4 GB of it.

## Reading a crash

Each build has its own mapping file, and `expo prebuild` deletes the last one.

- **Play bundle:** the mapping is inside the `.aab`, at `BUNDLE-METADATA/com.android.tools.build.obfuscation/proguard.map`, so Play
  Console shows real names in Android crashes. Keep the `.aab` of every version sent to testers.
- **APKs:** copy `mapping.txt` away before the next build if the APK is going to anyone.
- **Sentry** does not get the mapping. An Android stack trace there has shortened names, and so can an Expo error code that comes
  from a class name (`ERR_B`). JavaScript errors are not affected.
