# SC-7 evidence: system states on an Android release build

Done-when box 3: every state captured in both themes. Boxes 1 and 2 are proved by tests (see the handoff).

## What was captured

The states gallery (`apps/mobile/src/states/StatesGallery.tsx`), one scroll through the whole screen per theme, with
illustrative fake content. It draws, in order, each state of docs/22 page 15:

| Frame | State | Pages (dark and light differ by one at most; each `.xml` dump lists the headings on its page) |
| --- | --- | --- |
| L-01a | Empty | `p01` |
| L-01b | Filtered empty | `p01`-`p02` |
| L-01c | Loading, the busy wavy bar | `p01`-`p02` |
| L-02a | Offline, saved rows kept, "Last updated"; and the refresh-failed banner with "Try again" | `p01`-`p03` |
| L-02b | Sync centre: pending, conflict (pressable), rejected with a support reference and no server text | `p03`-`p05` |
| L-03 | Error with a support reference | `p04`-`p06` |
| L-04 | Not found | `p05`-`p06` |
| L-05 | Session expired | `p06`-`p07` |
| L-06 | Permission primer before the prompt (`p07`-`p08`), and after a denial with the manual alternative and Open Settings (`p08`-`p09`) | `p07`-`p09` |
| L-07 | Sync conflict, both versions, no default | `p09`-`p10` |
| L-08 | Maintenance and degraded banners | `p10`-`p11` |

- `captures/states-dark-p01..p11.png` and `captures/states-light-p01..p11.png`: screenshots, 1080 x 2400.
- `captures/*.xml`: the matching `uiautomator dump` of each page (the accessibility tree the device exposed).
- `capture-states.sh`: the script that produced them (adapted from `docs/evidence/DS-4/capture-gallery.sh`).
- `capture-run.txt`: its output.
- `mutation-checks.txt`: the guards broken on purpose in the tests (not a capture).

## Build

| Item | Value |
| --- | --- |
| Build type | Android release (`assembleRelease`), not a debug or dev-client build |
| Commands | `expo prebuild --platform android --no-install --clean`, then `EXPO_PUBLIC_KIT_GALLERY=states NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` with `JAVA_HOME=/opt/homebrew/opt/openjdk@17` |
| Metro cache | `extraPackagerArgs = ["--reset-cache"]` added by hand to the gitignored `android/app/build.gradle`, plus the existing `cacheVersion` key in `metro.config.js` |
| versionName | 0.1.0 |
| APK size | 52,411,073 bytes |
| APK SHA-256 | `4507be91a7ca9b4693f5351f5392a88745a505909b2987059f1cdf0c54cb19e5` |
| Built from | commit `bb680dc` (the app code is unchanged by the later documentation commits) |

The gallery opens as the app's first screen only when built with `EXPO_PUBLIC_KIT_GALLERY=states`. The gate is an
inline flag comparison with the `require` inside it, like the DS-2 and DS-4 ones. `root-layout-gate.test.tsx` asserts
that unset, `1`, `true` and the empty string never show it, and that `states` alone does.

## The gallery is absent from a normal bundle

A string that only `StatesGallery.tsx` holds (`new row violates`, a fake server error the sync centre must never
draw) was searched for in the Hermes bytecode (`LC_ALL=C grep -a -c`):

| Bundle | Count |
| --- | --- |
| normal `expo export`, Android `.hbc`, final head | 0 |
| normal `expo export`, iOS `.hbc`, final head | 0 |
| `EXPO_PUBLIC_KIT_GALLERY=states expo export`, Android `.hbc` (positive control) | 1 |

The strings in `states-copy.ts` do ship in normal builds (the catalogue is shared), only the gallery module does not.

## Device

Emulator `fitlog-test`, Android 14 (API 34), arm64, 1080 x 2400, serial `emulator-5554`, started headless for this run
(`emulator -avd fitlog-test -port 5554 -no-window -no-audio -gpu host`). A second emulator (`emulator-5556`) was running
for another goal; every adb call here names `-s emulator-5554`, and the script refuses any device that is not the
`fitlog-test` AVD.

## Method

For each theme the script sets `cmd uimode night yes|no`, resets `font_scale` to 1.0, force-stops and relaunches the
app, waits for fonts, then screenshots and dumps the tree, swipes up, and repeats until two consecutive screenshots are
identical. Both themes reached the end (11 pages each; the 12th repeated the 11th). On exit it restores the night mode
and `font_scale` it found, and releases its lock directory. Result: `ANR events for com.fitlog.app since boot: 0`.

## Limits, stated plainly

- Emulator only. No reference physical device was used, so haptics, real GPU timing and OEM font rendering are not covered.
- Captured at 100% text, English only. 200% text is asserted in Jest (`StatePanel` has no fixed height); Hindi is not shown here, and the Hindi strings are unreviewed (OW-13).
- The captures were not compared pixel by pixel with the Figma L-01 to L-08 frames. The states follow `docs/22` and the PRD wording, with the DS-4 kit.
- The states are shown with fake data in a gallery, not inside real screens; the permission primer runs against a fake gateway and an in-memory store, because no native permission module is installed (adding one is a native dependency decision for the screens that need it).
- The wave animation runs in the captures, so the loading bar's phase differs between shots. Banners drop in on a spring, so a page captured mid-scroll shows them settled.
- The shared lock directory the script takes was private to this run (`FITLOG_ANDROID_LOCK` in the scratchpad), because the other emulator is a different device.
