# AP-10 · weight sync with Health Connect on a phone

Run on 24 December 2026, about 03:05 to 03:28 IST. One phone, one pass; nothing here is a repeated measurement.

| | |
|---|---|
| Phone | OnePlus CPH2381, Android 14 (Health Connect built in) |
| App | `com.fitlog.app.journeys`, release build, APK sha256 `4b91f281c8d29e1fcc3a4f738f9cfed338663c8b7f076d4d9d70e05e262fddfc` |
| Built from | `28449720` with `build-probe-apk.mjs` (this folder). That commit is kept at `refs/ap10/pre-rebase`; its equivalent after the rebase onto AP-8 is `6834f68d`, which also holds AP-8's widgets, absent from this APK |
| Backend | a disposable local replay with its own project id and ports, stopped afterwards; one synthetic member |
| Recording | `device-sync.webp`: an edited slide sequence, not real time. Screenshots were taken about once or twice a second while the app or the permission request was in front (`screenrecord` crashes on this phone): 1,077 frames, 216 distinct, of which 44 were picked by hand, kept in order and given chosen display times. `device-key-moments.webp` is nine of the frames |

## Changes after this APK

`206a2d01` (the Apple Health adapter; the screen draws "Open" only where the store has one) and `74bf15ea` (a running sync asks
the phone's own session who is signed in, instead of the store's server-held check). The second changes a path Android uses.
This run was online throughout, where the two checks answer alike; the offline and cold-start cases are covered by tests only.

## The owner's health data was not read

The build carries `EXPO_PUBLIC_HEALTH_PROBE=1`, which is honoured only against `127.0.0.1`. It limits every Health Connect read to
records written by `com.fitlog.app.journeys` (`dataOriginFilter`), and adds three test actions: write a test weight, list the
records, remove them. So the weight standing in for "another app's" (64.5 kg) is one the test app wrote **without** FitLog's
marker. What a real scale app's record looks like to FitLog was not observed on this phone; the unit tests cover it.

## What happened

| # | Action | Seen on the phone | Server rows (`body_entries`) |
|---|---|---|---|
| 1 | Log 71.4 kg in FitLog, open Connected apps | both directions off | one typed row |
| 2 | Turn on Read, then Write | the system asks for Weight only, one direction at a time | |
| 3 | (sync runs) | Copied to Health Connect: 1. Records: 71.4 (from FitLog) | |
| 4 | Write the test weight 64.5, Sync now | Added to FitLog: 1 | 64.5, `health_connect`, `com.fitlog.app.journeys`, external id set |
| 5 | Sync now again | Added 0, Copied 0, Removed 0; still two records | no new row |
| 6 | Open the imported entry | "From Health Connect" | |
| 7 | Delete the typed 71.4 in FitLog | Removed from Health Connect: 1; only 64.5 left | 71.4 soft-deleted |
| 8 | In Health Connect, remove both permissions ("Also delete FitLog data" left unticked) | both "no longer lets FitLog" warnings, "Your history is unchanged" | unchanged |
| 9 | Log 72.8 kg while removed | last sync time does not move, nothing copied | 72.8 saved |
| 10 | Allow again | Copied: 1. Records: 64.5 (test), 72.8 (from FitLog) | |
| 11 | Edit 72.8 to 72.6 | Copied: 1; still two records, now 72.6 | same row, revision 2 |
| 12 | Remove test weights (FitLog's copy goes with them), then delete 72.6 in FitLog | Removed: 1, no error | 72.6 soft-deleted |
| 13 | Stop syncing | "Syncing is off. Nothing in your history was removed"; 0 records | 64.5 still in history |

Final rows: 71.4 typed, revision 2, deleted; 64.5 `health_connect`, revision 1, live; 72.6 typed, revision 3, deleted.

The permission removal (step 8) was done on Health Connect's own page for FitLog. That page was not captured: the settings
around it name the owner's other apps. `adb shell pm revoke` is refused on this phone.

## Left on the phone

Nothing. No test record remained (step 13), the test app was uninstalled (its Health Connect grants go with it), the port
mapping was removed and the phone lock released. `com.fitlog.app.staging` was not touched.

## Not shown here

Apple Health (OW-17). Health Connect's install or update prompt on Android 13 and earlier. A sync with a large history.
