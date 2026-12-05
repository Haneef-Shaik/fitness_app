# DS-5 evidence: minimum OS and native dependency versions (DEC-12, row MS-2)

The architecture record is [004](../../architecture/004-minimum-os-and-native-versions.md). This folder holds the
build output that backs its Android and iOS numbers.

## Method

Run on 5 December 2026 on macOS, from the DS-5 worktree after `pnpm install --frozen-lockfile`
(Expo `expo` 57.0.34, React Native 0.86.3, lockfile versions).

1. `pnpm exec expo prebuild --platform ios --no-install --clean`, then the same for `android`. Generated
   `apps/mobile/ios/FitLog.xcodeproj/project.pbxproj` (`IPHONEOS_DEPLOYMENT_TARGET = 16.4`, three
   build configurations) and `Podfile` (`platform :ios, podfile_properties['ios.deploymentTarget'] || '16.4'`).
   The native folders are gitignored and were deleted afterwards. Prebuild also rewrote two `package.json`
   scripts, which was reverted.
2. `cd apps/mobile/android && ./gradlew :app:processReleaseMainManifest -PreactNativeArchitectures=arm64-v8a --offline`
   with OpenJDK 17.0 and the Android SDK 36 platform. `BUILD SUCCESSFUL`. The merged release manifest is
   [`merged-release-manifest.xml`](merged-release-manifest.xml): `android:minSdkVersion="24"`,
   `android:targetSdkVersion="36"`. A library that needed a higher minSdk would have failed the merge.
3. `node apps/mobile/scripts/native-versions.cjs` reads every podspec in the dependency closure. Result:
   every Expo SDK 57 package declares iOS 16.4; React Native and `react-native-screens` 15.1; the iOS floor of the
   stack is 16.4. The same output is embedded in the architecture record and compared with it on every Jest run.

## Result

| Platform | PRD target | Real floor | Verdict |
| --- | --- | --- | --- |
| iOS | 16 | 16.4 | Target not reachable; minimum recorded as 16.4 |
| Android | 10 (API 29) | build minSdk 24 | Target holds; support promise stays Android 10 |

## Limits

No device or simulator ran the app on Android 10 or iOS 16.4. The Android build was a manifest merge, not a
full APK build; DS-4 built and ran a full release APK on an Android 14 emulator. No iOS build was made (no
usable simulator on this machine; `pod install` and `xcodebuild` were not run). Reference-device performance is
row B (MS-5), not this row.
