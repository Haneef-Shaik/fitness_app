# AP-8 on the phone

## Method

- **Device:** OnePlus CPH2381, Android 14 (API 34), stock launcher, 1080 x 2412 at density 480.
- **Build:** release APK `com.fitlog.app.journeys` from `scripts/journeys/build-apk.mjs`, commit `c3ba4dce`,
  sha256 `face2cc0e63670cf7096be6675ae9502145058b27844152469d89f4cd137ed21`, built 23 December 2026 UTC.
  Two later commits change the lock-screen widget's row, iOS redaction of the status label, tests, a comment
  (`5465257e`) and the settings screen's wording (`5a47c20a`); the Android home widget's code is the same as in this
  build.
- **Backend:** a disposable local Supabase replay (project `fitlog_ap8_replay`) behind the journeys fault proxy.
  Never the shared stack, never a hosted one.
- **Account:** a fresh seeded member in `Asia/Tehran`, chosen so that the member's midnight fell during the run. The
  phone's clock stayed on its own zone (IST) and was never changed. Protein target 150 g, one meal of 32 g.
- **Sample size:** one device, one run of each step below.
- **Capture:** `screenrecord` crashes on this phone (exit 139, with and without `--size`), so each recording is a
  `screencap` loop (about two frames a second) composed into an animated WebP. To keep the owner's home screen out of
  the repository, home-screen frames are cut to the widget's own band and app frames lose the status bar. The
  `-frames.png` files are key frames of the same recordings.
- **Driving:** the widget was added with the app's own "Add to home screen" button. Maestro logged the set and the
  meal. Widget taps and Home were `adb shell input`.

## Results

| Step | What the widget showed | Evidence |
|---|---|---|
| Added from the app | Wed 23 Dec, "Nothing planned", 32 g of 150 g | run log only |
| After one committed set, app left for Home | "In progress", "Empty workout", "1 set logged", as of 11:40 pm | first frame of `set.webp` |
| After a second set | "2 sets logged", as of 11:43 pm | `set.webp`, `set-frames.png` |
| After a committed meal (520 kcal, 45 g protein) | 77 g of 150 g, as of 11:45 pm | `meal.webp`, `meal-frames.png` |
| Tap the workout panel | opens Train | `taps.webp`, `taps-frames.png` |
| Tap the protein panel | opens Food | same |
| Tap the date line | opens Today | same |
| Cold taps: app process killed before each, widget just added from the launcher's picker, signed out (6 taps) | tap 1 opened nothing and the widget redrew wider; taps 2 to 6 each opened the app | see "The first tap after adding is lost" |
| Member's midnight passes, app process dead | still "Wed 23 Dec", "As of 11:46 pm" for about 8 minutes | `midnight.png` |
| Android's half-hourly update | "A new day", "Last updated Wed 23 Dec, 11:46 pm", no figure; Android started the process for it | `midnight.png` |
| Open the app on the new day, then Home | "Thu 24 Dec", workout still in progress, protein a dash and "Nothing logged", as of 12:11 am | `signout.webp`, `signout-frames.png` |
| Sign out | "Open FitLog to set up", no figure | same |

## The first tap after adding is lost

Seen twice: on the first build (`3af80ec6`, widget added from the app, signed in), where a cold tap on the protein panel
opened nothing, and reproduced on the `c3ba4dce` build (widget added from the launcher's picker, signed out):

```
tap 1: pid_before=[] process_started_for_click=1 deep_link_started=0
tap 2: pid_before=[] process_started_for_click=1 deep_link_started=1
tap 3 to 6: the same as tap 2
```

The cause is in `react-native-android-widget` 0.26.1. This launcher reports a smaller size than the slot it gives, so
the widget is first drawn narrow. On a tap, `RNWidgetProvider.onReceive` asks `RNWidgetSizing.correct` to infer the
true size from the click's bounds; when it differs from the size drawn, the library redraws and deliberately drops
that tap, because the picture and the touch areas may not line up. The size is then remembered, so later taps work. It
can happen again when the size profile changes (the library keys it on the phone's configuration).

## How long the day before can stay

With the app closed, Android redraws a widget only on its own half-hourly alarm, which is inexact. In this run the
member's midnight was 20:30:00 UTC, the widget still showed the day before at 20:37:56 and showed "A new day" at
20:38:52. `dumpsys alarm` gave that alarm a 22.5-minute delivery window on a 30-minute repeat, so on this phone the
worst case is near 52 minutes, and battery saving could stretch it further (not measured). Through that time the widget
shows the older date and its "As of" time: it is dated, and it does not claim to be today. The settings screen says the
phone may take up to an hour (`5a47c20a`, a wording change made after these recordings).

## Layout faults the phone found, both fixed

- On the first build (`3af80ec6`) the 76 dp ring was cut off on a narrow 4 x 2 widget.
- On `a56f6a67` it was still cut off: the widget library turns `flex` into a weight over the space the words leave, so
  the workout panel took the protein panel's room. Each panel now has its own width (`c3ba4dce`).

## Not shown on a device

- **Lock-screen widget:** Android 14 does not offer lock-screen widgets on this phone. The privacy choice and the
  lock widget's drawing are proven by tests only, which is what the box asks for.
- **iOS:** OW-17.
- **The smallest size:** figures with their date and "As of" were seen at about 146 dp and 185 dp high. The declared
  minimum, 110 dp, is checked only against the drawn tree, which cannot show clipping.
- **Account deletion and switching account clearing the widget:** tests only; sign-out was run.
- **Dark theme and Hindi on the launcher:** tests only.
