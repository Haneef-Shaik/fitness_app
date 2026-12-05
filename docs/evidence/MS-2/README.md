# MS-2 gate evidence: kit gallery and both shells on an Android release build, both themes

Exit check this answers: "The kit gallery and both shells render in both themes on an Android release build from `main`."

Result: all eight required capture sets were made (gallery, member shell, staff shell as owner, staff shell as front desk, each in dark and light), and every capture was opened and read (the gallery pages as contact sheets of four, every other screenshot individually or in sets of four to five at reduced size). Every screen rendered real content. No blank or error screen was captured in any of them. Three findings and the limits are listed at the end; read them before relying on this.

## What was built and from which commit

| Item | Value |
| --- | --- |
| Commit built | `83c2394204d00c5cd0552574175452aeb42b9776` (`docs(DS-5): handoff and status`), which was `main`'s head when this task started. This branch is that commit plus `docs/evidence/MS-2/` only. |
| Where `main` is now | `b4a6e7e`. Since 83c2394 it gained SC-7 (states gallery, sync centre, `StatePanel`, `Banner`, `_layout.tsx`, `+not-found.tsx`) and MB-5 (food screens and contracts). Nothing under `apps/mobile/src/shell/` changed, and the two tab layouts did not change. The evidence is for 83c2394, not for b4a6e7e. |
| Build type | Android release (`assembleRelease`), arm64-v8a only. Not a debug or dev-client build. |
| Toolchain | OpenJDK 17.0.20.1 (Homebrew `openjdk@17`), Android SDK in `~/Library/Android/sdk`, Expo prebuild then Gradle. |
| versionName | 0.1.0 |

| APK | Flag | Size | SHA-256 |
| --- | --- | --- | --- |
| `fitlog-gallery.apk` | `EXPO_PUBLIC_KIT_GALLERY=1`, no backend configured | 52,383,857 bytes | `067b65b9aab0100d14f712b2abf74b449b68c55c79ccfad6cc99427636cf0944` |
| `fitlog-app.apk` | no gallery flag, backend `http://10.0.2.2:55321` with the local publishable key | 52,383,965 bytes | `44ceb965c8b9343f939fde79667e2c764783f04cf6c846e687a6d7772362c085` |

APKs and the generated `android/` folder are not committed (`apps/mobile/android` is gitignored). `expo prebuild` also rewrites two `scripts` lines in `apps/mobile/package.json`; I reverted that with `git checkout`, so the diff holds docs only.

Two things make the app APK differ from a plain release build, both for this local evidence only, both done by `build-apks.sh` to the generated output:

1. `android:usesCleartextTraffic="true"` is added to the generated `AndroidManifest.xml`. A release build refuses plain http and the local Supabase stack has no TLS. The gallery APK has no such patch.
2. `EXPO_PUBLIC_SUPABASE_URL` and the local `sb_publishable_` key are baked into the app bundle (the key is the local-only demo key from `supabase status`, never a real one). Both builds start Metro with `--reset-cache` (set in the generated `build.gradle`), because Metro's cache key includes the gallery flag but not the other `EXPO_PUBLIC_` values.

Commands (all from the worktree; `build-apks.sh` runs the prebuild and Gradle steps once per variant):

```
pnpm install --frozen-lockfile
zsh docs/evidence/MS-2/build-apks.sh <out dir>          # builds gallery, then app
#   cd apps/mobile && pnpm exec expo prebuild --platform android --no-install --clean
#   (sed: extraPackagerArgs = ["--reset-cache"]; for app only: usesCleartextTraffic, EXPO_PUBLIC_* env)
#   cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

Both Gradle builds ended `BUILD SUCCESSFUL` (4m 22s and 2m 18s).

## Device

AVD `fitlog-ms2` (created for this task from the installed `system-images;android-34;google_apis;arm64-v8a`, Pixel 6 profile), `emulator-5556`: Android 14 (API 34), arm64, 1080 x 2400, 420 dpi, `font_scale` 1.0 (text size 100%, set by the scripts before every run). Every `adb` call used `-s emulator-5556`. Another agent's `emulator-5554` was never touched.

RAM: the AVD ran with its default 2 GB for the gallery, member and owner captures. Under host load Android then showed "Process system isn't responding" dialogs, so I powered it off with `adb -s emulator-5556 shell reboot -p` and restarted it with `-memory 4096` (and disabled Gmail, YouTube, Photos and Maps on the AVD) before the front-desk captures. The scripts choose "Wait" on that dialog if it appears (`unstick` in `capture-shell.sh`); none of the cited screenshots has a dialog in it.

## Sign-in users and the backend

The app talked to the shared local Supabase stack at `http://127.0.0.1:55321` (`http://10.0.2.2:55321` from the emulator), on `main`'s schema. Only auth and API calls were made: `seed-users.mjs` follows `scripts/backend/verify-gym.mjs` (auth admin API to create users, `complete_onboarding` RPC, `gym_command_v1` for the gym, member, plan, membership, payment and visit, service-role REST to grant roles). No schema, policy, function or grant was touched and the stack was not reset, started, stopped or restarted.

| Label | Account (`ms2-evidence-<label>-<run>@example.invalid`) | Role | Used for |
| --- | --- | --- | --- |
| member | member | none (a plain member, not linked to any gym) | member shell |
| owner | owner | `owner` of "MS2 Evidence Gym (disposable)", created by `gym.create` | staff shell |
| frontdesk | frontdesk | `front_desk` of the same gym | staff shell |
| manager | manager | `manager` of the same gym | seeded, not captured (see limits) |

The gym held one adult member, one plan (One month, Rs 1,000), one membership, one cash payment of Rs 1,000 and one visit, so the staff screens show data. Everything was deleted at the end with `cleanup-users.mjs` through the same REST and auth admin APIs: "Cleaned run c73cc1b4: 4 accounts and the gym are gone." (an earlier run, 2673624f, was deleted the same way after a password-typing fix).

Signing in went through the app's real sign-in screen (`signin.sh`), email and password typed with `adb input text`.

## Captures

All PNGs are 1080 x 2400 screenshots from `adb exec-out screencap -p`, in `captures/`. Scripts: `capture-gallery.sh`, `capture-shell.sh`, `signin.sh`, helper `ui.mjs`.

### Kit gallery (gallery APK) in `captures/gallery/`

`gallery-dark-p01..p12.png` and `gallery-light-p01..p11.png`. The script sets night mode, relaunches, then scrolls one swipe at a time until two consecutive screenshots are identical (the dark run needed one more page than the light run). Run result: night mode `yes` then `no` as intended, `ANR events for com.fitlog.app since boot: 0`.

What the pages show, in both themes: "Component kit" title; buttons (Log set, primary, secondary, outline, unavailable, saving); the wavy timer ring "0:54" with -15 s / +15 s / Skip, wavy progress bars, the "96 Protein" ring, the kg / lb segmented control; "Coach proposals" (four variants: waiting with actions, waiting with a tick box, "Added to your log", "Not used", each labelled "Coach suggests" in a dashed card); chips and badges (PR pace, Freeze left, Coach suggests, Chest, lb) and four shape badges; rows and cards (Bench press row, "This week's win" card); banners (Set 3 logged, You are offline, Maintenance tonight, Couldn't sync with Try again); shared states (Loading your history, No sessions yet, No matches with Clear filters, Couldn't load with Try again and "Support reference: FL-4F2A", Not available to you); the Open sheet and Open dialog buttons at the end. Dark uses a near-black surface with lime accents; light uses a cream surface with the same lime. Nothing is blank, clipped to a broken state or showing an error that is not part of the gallery's own error samples.

### Member shell (app APK, signed in as member) in `captures/member/`

`member-{dark,light}-{today,train,food,progress}.png`. The tab bar shows four tabs, Today, Train, Food, Progress, and no Gym tab (the pilot flag `EXPO_PUBLIC_GYM_PILOT` was not set, which is the "Gym hidden" state). Only the selected tab shows its label.

| Tab | What the screen shows (identical content in both themes) |
| --- | --- |
| Today | Date, the user's name as the title, Settings link; lime "Your next session" card ("Find your next good session.", Start workout, "Counts toward: Unscheduled"); "This week - 0 of 3" with day dots; Protein ring and Body weight tiles, cut off by the tab bar at the bottom of the first screen |
| Train | Title, History link; New programme; "Your training, your way." empty card; Empty workout, Exercises, Schedule |
| Food | Title, Nutrition targets link; Date field 2026-12-05; ring showing 0 with Calories, Protein, Carbs, Fat as "-- / --"; Meals with Breakfast (Add food) and the top of Lunch |
| Progress | Title, Goals link; Strength / Body / Habits chips; "Your records are ahead of you."; Workout history |

These are empty-account states (a brand-new user), shown as designed, not errors.

### Staff shell as owner in `captures/staff-owner/`, and as front desk in `captures/staff-frontdesk/`

`staff-{owner,frontdesk}-{dark,light}-{today,members,money,visits,more}.png`. The tab bar shows five tabs, Today, Members, Money, Visits, More (icons home, people, rupee, QR scanner, three dots; label on the selected tab only). Both roles got the same five tabs and the same screens.

| Tab | What the screen shows |
| --- | --- |
| Today | Gym name "MS2 Evidence Gym (disposable)" with a Workspaces link; line `<date> - <role>`; tiles Outstanding dues Rs 0, Visits, Active register 1, Corrected collections Rs 1,000; Receipts list with the Rs 1,000 cash payment; Members button |
| Members | Add member link; search field; Active / Archived register chips; "1 Members"; the member row "#1 - Adult (18+)"; Previous page and Next |
| Money | Outstanding dues Rs 0, "Corrected collections: Rs 1,000"; the payment row with Receipts; Record received payment |
| Visits | "Staff verified"; the visit row with its time; Mark visit; Previous page, Next |
| More | Gym name; `<role> - Asia/Kolkata`; Membership plans, Workspaces; "Pending operations" with Sync now |

Real data from the live local backend, not placeholders. The only difference between owner and front desk on screen is the role word, and the Today Visits tile (1 for the owner, 0 for the front desk): the owner captures show date 2026-12-05 and the front-desk ones 2026-12-06, and the one visit was recorded at 11:37 PM on 5 December, so the day had rolled over between the runs. I did not check what the front-desk role is allowed to do inside each screen (for example whether Membership plans is read-only for it); only what each tab renders.

How the staff shell was reached: there is no in-app route to it from the member shell in this build (no Gym tab without the pilot flag), so the capture script launches the app normally, then sends `am start -a android.intent.action.VIEW -d fitlog://gym/<gym id>/today` to the running app. This shows the owner's and front desk's gym workspace. A cold start through the same link did not (finding 1).

## Findings (real behaviour seen while capturing; no product code was changed)

1. **Cold-start deep link into the staff workspace lands on the member Today screen.** With the owner signed in and the app not running, `am start ... -d fitlog://gym/<id>/today` opened the member shell's Today (`captures/findings/coldstart-deeplink-owner-dark.png`, `...-light.png`, both show the member Today with the four member tabs), in both themes. The same link sent to the already-running app opened the staff Today. The cause was not investigated. Caveat: those two cold-start tries ran on the 2 GB emulator under host load, and I did not repeat them on the healthy 4 GB one (the test accounts were already deleted). Treat it as an observation to re-test, not a proven bug.
2. **The staff Today and More screens show raw internal values.** The role appears as the database word (`owner`, `front_desk`, with an underscore) and the date as `2026-12-05`. These are the strings in `staff-owner-*-today.png` and `staff-frontdesk-*-more.png`. Not checked against the copy rules.
3. **Light theme "Couldn't sync" banner** is a saturated coral red with dark text (`gallery-light-p07.png`, `p08`, `p09`). Observation for the design owner, not a defect claim.
4. **One unexplained sign-out.** In my first front-desk run the app showed the sign-in screen at every capture after a successful sign-in script run. That run was on the 2 GB emulator with "system isn't responding" dialogs and I deleted its screenshots. After the emulator restart the same user signed in and stayed signed in across relaunches and a theme change. Not reproduced, cause unknown.

## Limits, stated plainly

- Emulator only. No physical device, so haptics, real GPU timing and OEM font rendering are not covered. Text size 100% only; the 200% behaviour is covered by Jest tests, not shown here. Android only; no iOS capture.
- The build is from 83c2394. `main` has moved to b4a6e7e (see above); this evidence does not cover those later commits.
- The app APK differs from a pure release build by the cleartext manifest attribute and the baked-in local backend URL and key (described above). The gallery APK has neither.
- Manager was seeded but not captured. The task asked for owner or manager, plus front desk, so owner and front desk were captured.
- The "Gym tab enabled" state of the member shell (a build with `EXPO_PUBLIC_GYM_PILOT=1`) was not captured, because that needs a third build. The "hidden" state was.
- Each tab was captured once at its first screen. Sub-screens, sheets and dialogs were not visited. The member Today screen continues below the tab bar; only its first screen was captured.
- The wave animation in the gallery runs during capture, so the wave phase differs between shots.
- The dark owner shots were taken with an earlier version of `capture-shell.sh` that found each tab by its label; the light owner and all front-desk shots use the final position-based taps. I read every screenshot afterwards; each shows the tab its filename says.
- The emulator ran an early gallery capture, member capture and owner dark capture on 2 GB, and the rest on 4 GB (see Device).
- I once ran `pkill -f` to stop a mistaken run of my own capture script (it matched only that script, no emulator or adb process).
- Everything ran on a loaded host (load average above 20 at times), which is why the system dialogs appeared.

## Files

- `build-apks.sh`: builds both APKs (see above).
- `capture-gallery.sh`, `capture-shell.sh`, `signin.sh`, `ui.mjs`: the capture drivers.
- `seed-users.mjs`, `cleanup-users.mjs`: the disposable test users, create and delete (credentials file lives outside the repo, mode 0600).
- `CHECKPOINT.md`: the resume note.
- `captures/gallery`, `captures/member`, `captures/staff-owner`, `captures/staff-frontdesk`, `captures/findings`.
