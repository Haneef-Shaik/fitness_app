# Android download size (box 3), 19 Dec 2026

Bar (PRD 23.1): Android download at most 60 MB. Reference device: OnePlus CPH2381 (Android 14, API 34, 480 dpi, arm64-v8a).

## Method

1. A store-shaped Android App Bundle was built from this branch with the ordinary release configuration
   (`expo prebuild` then `./gradlew :app:bundleRelease`, JDK 17): `app-release.aab`, 99,469,676 bytes, SHA-256
   `f73a4db395afd623b1764fbe06a2c68d0942db4d20760dd8f21292227344499b`. It carries all four ABIs (arm64-v8a, armeabi-v7a, x86, x86_64).
   The app code is the code of this branch before the evidence commits (no production source changed after the build).
2. `bundletool 1.18.1` (`bundletool-all-1.18.1.jar` from the official GitHub release, SHA-256
   `675786493983787ffa11550bdb7c0715679a44e1643f3ff980a529e9c822595c`) generated the split APK set the store would serve
   (`build-apks`, signed with the local debug key, so the signature is not a store one) and `get-size total` computed the
   download size for a device spec of the reference phone (`supportedAbis` arm64-v8a, armeabi-v7a, armeabi; `supportedLocales`
   en, hi; `screenDensity` 480; `sdkVersion` 34).

## Result

| Measure | Bytes | MB |
| --- | --- | --- |
| Estimated store download for the CPH2381 (`get-size total`, compressed transfer size) | 30,809,366 | 30.8 |
| Same splits, each APK gzipped separately by hand (cross-check): master 20,423,989 + arm64 10,315,830 + en 17,120 + hi 12,709 + xxhdpi 39,795 | 30,809,443 | 30.8 |
| Install size of those splits (uncompressed APK files) | 83,152,890 | 83.2 |
| Journey release APK (single ABI, no split by density or language), `fitlog-journeys-arm64-v8a.apk` | 55,291,311 | 55.3 |

The estimated download is 30.8 MB: about half of the 60 MB bar. The bar is the download; it is met. The universal single-ABI APK
(55.3 MB) is below 60 MB as well, so the bar holds even for a sideloaded APK on a phone that is served no splits.

## Honest limits

- The download is an estimate from bundletool, not a Play Console number: no store listing exists yet (OW-3). Play serves
  compressed splits much like this, but the final figure may differ by a few per cent.
- The release build is not minified: the four `classes*.dex` files are 44 MB in the base split. Turning on R8 shrinking would cut
  the install size (83 MB on the device) a good deal; it is not needed for the 60 MB download bar and was not done here, because a
  shrinker changes what runs on every device and belongs in its own goal with its own device run.
- Optional media (exercise GIFs and similar) is not in the build; if it is later bundled the figure must be measured again.
- The AAB was built locally and signed with the debug key; nothing was uploaded or submitted.
