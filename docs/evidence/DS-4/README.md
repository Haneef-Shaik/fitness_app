# DS-4 evidence: component kit gallery on an Android release build

Done-when box 4: the dev gallery captured in both themes on an Android release build.

## What was captured

The kit gallery (`apps/mobile/src/ui/KitGallery.tsx`), one scroll through the whole screen per theme.

- `captures/gallery-dark-p01..p11.png` and `captures/gallery-light-p01..p11.png`: screenshots, 1080 x 2400.
- `captures/*.xml`: the matching `uiautomator dump` of each page (the accessibility tree the device exposed).
- `capture-gallery.sh`: the script that produced them.

## Build

| Item | Value |
| --- | --- |
| Build type | Android release (`assembleRelease`), not a debug or dev-client build |
| Commands | `expo prebuild --platform android --no-install --clean`, then `EXPO_PUBLIC_KIT_GALLERY=1 NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` |
| JDK / SDK | OpenJDK 17, Android SDK in `~/Library/Android/sdk` |
| Metro cache | `--reset-cache` set locally in the gitignored `android/app/build.gradle`, plus the `cacheVersion` key in `metro.config.js` that includes the gallery flag |
| versionName | 0.1.0 |
| APK size | 52,356,669 bytes |
| APK SHA-256 | `ec5bd1379bfc3343dc49cbadb4a89d8ab98af885201ac77bdf12053acf3f906a` |
| Built from | the commit after the review fixes (`fe505be`), so the gallery shown is the final component code |

The gallery opens as the app's first screen only when built with `EXPO_PUBLIC_KIT_GALLERY=1`; `root-layout-gate.test.tsx` asserts that the gate is off by default and on only for `'1'`. The gallery code itself is still in every bundle, because the existing `/design-system` route (`__DEV__ ? <ComponentGalleryScreen /> : <Redirect />`, from QA-1) imports it and now renders `KitGallery`. That route redirects in a release build, so the gallery is unreachable there without the flag. A native export on the final head shows the module in both the iOS and Android `.hbc` (`KitGallery` string count 1 each), so absence is not claimed.

## Device

Emulator `fitlog-test`, Android 14 (API 34), arm64, 1080 x 2400, serial `emulator-5554`. The script refuses to run on any other device.

## Method

For each theme the script sets `cmd uimode night yes|no`, resets `font_scale` to 1.0, force-stops and relaunches the app, waits for fonts, then screenshots and dumps the tree, swipes up, and repeats until two consecutive screenshots are identical. Both themes reached the end on page 11 (page 12 repeated page 11). On exit it restores the night mode and `font_scale` it found, and releases its lock directory.

Result of the run: `Night mode: yes` then `no` as intended, 11 pages per theme, `ANR events for com.fitlog.app since boot: 0`.

## What the captures show

Buttons (logger 96 dp, standard, secondary, outline, unavailable, saving), the wavy ring and bar, the segmented unit control, the four AI proposal variants (waiting with actions, waiting with a tick box, accepted, dismissed) each with the visible "Coach suggests" label, chips and shape badges, list rows and cards, banners, state panels (loading, empty, filtered empty, error with support reference, unauthorized) and the sheet and dialog triggers.

## Limits, stated plainly

- Emulator only. No reference physical device was used, so haptics, real GPU timing and OEM font rendering are not covered.
- The gallery was captured at 100% text. The 200% text behaviour is asserted in the Jest tests (box 1), not shown here.
- The sheet and dialog are captured closed (their triggers are on the last page). Their open states are covered by `overlays.test.tsx`.
- The wave animation is running in the captures, so the exact wave phase differs between shots.
- The lock directory the script takes was private to this run, because the shared emulator lock path was not known to this run. If another session was driving the same emulator at the time, the script would not have known.
