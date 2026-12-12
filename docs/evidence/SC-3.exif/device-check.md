# SC-3.exif device check (box 3): portrait photos are stored upright, with no Exif or location data

**Method.** The Android release APK, built from commit `8f9970ba` (all app code of this goal; the only later commits are
evidence and docs), was installed on an emulator and driven through the real screens with `uiautomator` taps (`tools/drive.mjs`):
sign in, first-run setup, then Progress photos > Add photo > Choose a photo (the system file picker, DocumentsUI) > pick a file
from Downloads > Save photo. Each photo travelled the whole path: picker, orientation read, on-phone re-encode, metadata strip,
`personal-image-url-v1`, private bucket. The stored objects were then read back from the replay's Storage with the service key
(`tools/server.mjs photos` and `object`) and examined with two independent oracles: the JPEG's own start-of-frame size and
segment markers (`server.mjs photos`), and its pixels (`tools/pixels.py`, `tools/compare.py`, Pillow), so "upright" is judged
from what the picture shows, not from any tag.

| Item | Value |
|---|---|
| Build | Android release APK `fitlog-sc3exif.apk`, 54,956,187 bytes, sha256 `3618bcb9224767e4758685967ad79eb63fbc990831ea5a07b8d6be193c7a9c98`, built by `tools/build-journey-apk.sh` from `8f9970ba42cb236f713f771f1be8359a3bad82ac`; `expo prebuild` generated project, `assembleRelease`, arm64-v8a, cleartext allowed for the local replay only |
| Device | emulator-5660, AVD `fitlog-sc6` (Android 14, API 34, `sdk_gphone64_arm64`), own instance on port 5660; the owner's phone was not used |
| Backend | disposable replay `fitlog_sc3exif_replay`, ports 601xx, own copy of `supabase/` (not the shared 55321 stack); synthetic member `@example.invalid` |
| Fixtures | synthetic, made by `tools/make-fixtures.py` (4032x3024 files with Orientation 6, 8 and 1, a made-up GPS block at 12 58 N, 77 35 E, a yellow arrow and a red band drawn so the way up is visible) and the two 64x32 test fixtures `camera-o6.jpg`, `camera-o3.jpg`. sha256 of the large files: portrait-o6 `c45b99ae...`, portrait-o8 `5156f2c7...`, o6-big `b59a5987...`, landscape-o1 `da84b75d...` |
| Sample | 6 photos, one upload each, all through the picker |

## Result

| Photo as the camera stored it | Picked size | Stored by the app (read back from Storage) | Exif / GPS | Upright |
|---|---|---|---|---|
| 4032x3024, Orientation 6 (the CR-H4 case) | 1,835,752 | **3024x4032**, 1,305,138 bytes | none; markers `e0 e2 db db c0 c4 c4 c4 c4 da`, no `e1`; `exif:false gps:false` | yes: red band at the bottom, arrow in the upper half |
| 4032x3024, Orientation 8 | 1,836,010 | **3024x4032**, 1,305,380 bytes | none | yes |
| 4032x3024, Orientation 6, near the cap | 4,969,399 | **3024x4032**, 3,634,624 bytes (under the 5 MiB cap of 5,242,880; the re-encode at 0.9 made it smaller) | none | yes |
| 4032x3024, Orientation 1 (control) | 1,837,768 | **4032x3024**, 1,837,592 bytes: byte for byte the picked file minus its Exif segment (176 bytes); not re-encoded | none | yes (unchanged) |
| 64x32, Orientation 6 (the card's fixture) | 853 | **32x64**, 891 bytes | none | yes: mean pixel difference 2.97 against the camera file with Orientation applied |
| 64x32, Orientation 3 | 853 | 64x32, 879 bytes | none | yes: pixel difference 2.92 against the turned file, 86.42 against the unturned one (a half turn keeps the size, so only pixels can show it) |

Raw outputs: `journeys/verify-stored.txt` (the oracles), `journeys/server-photos.json` (the server's rows and the stored objects'
facts), `journeys/run.log`. Screenshots in Dark and Light: `captures/dark|light/i05-o6-upright-list.png` and
`i05-six-photos.png` (the portrait photos show arrow up, red band at the bottom). The oracle is not vacuous: run on the unturned
Orientation-6 camera file it reads `NOT UPRIGHT`.

## What this settles, and what it does not
- Android's image loader applies the Orientation and does not downsample: the re-encoded 12 MP photos came back at exactly
  3024x4032, so the picker's exact size check holds on a real Android 14 decode.
- Re-encoding at quality 0.9 shrank every large file; the 5 MiB cap was never at risk in this sample (largest 4,969,399 in,
  3,634,624 out). Photos.ts still refuses anything over the cap after the re-encode.
- Not tested: iOS (no device or simulator here; the iOS path is the manipulator's own orientation fix, read in
  `expo-image-manipulator/ios`), Orientations 2, 4, 5 and 7 on a device (mirrored; the reader and size rules are unit-tested for
  all eight), a 50 MP or larger photo (refused before decoding by the 64 MP limit, unit-tested), and any phone camera's real files.
