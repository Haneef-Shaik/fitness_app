# MS-2 gate evidence: kit gallery and both shells on an Android release build, both themes

Exit check this answers: "The kit gallery and both shells render in both themes on an Android release build from `main`."

Result: all eight required capture sets were made on the current `main` (gallery, member shell, staff shell as owner, staff shell as front desk, each in dark and light), and every capture was opened and read (the gallery pages as contact sheets of five, the shell screenshots in sets of four to five at reduced size, plus single full-size views of some). Every screen rendered real content; no blank or error screen was captured outside the gallery's own error samples. Four findings and the limits are listed at the end; read them before relying on this.

## What was built and from which commit

| Item | Value |
| --- | --- |
| `main` at build time | `b4a6e7e2055c1847a8791856019a767ccf07a6ad` (`docs(SC-7): handoff and status`). Still `main`'s head when the captures ended. |
| Commit built | `d97dfec9bf5e7321be2efacc5c1b653725216447`: `b4a6e7e` merged into this branch (a merge commit, no rewrite) plus `docs/evidence/MS-2/` only. `git diff main...HEAD --name-only` lists nothing outside `docs/evidence/MS-2/`. No product code differs from `main`. |
| Earlier attempt | An earlier set of captures was taken from `83c2394` (then `main`'s head). `main` moved on during the task (SC-7 and MB-5 merged, touching `_layout.tsx`, `StatePanel`, `Banner`), so everything was rebuilt and recaptured from `b4a6e7e`. The `83c2394` captures were replaced and are not evidence here. |
| Build type | Android release (`assembleRelease`), arm64-v8a only. Not a debug or dev-client build. |
| Toolchain | OpenJDK 17.0.20.1 (Homebrew `openjdk@17`), Android SDK in `~/Library/Android/sdk`, Expo prebuild then Gradle. |
| versionName | 0.1.0 |
| Gallery gate | The merged `_layout.tsx` still opens the component kit only for `EXPO_PUBLIC_KIT_GALLERY=1` (SC-7 added a separate `=states` value), and `metro.config.js` still keys the Metro cache on the flag. The gallery captures show "Component kit", so the right gallery was built. |

| APK | Flag | Size | SHA-256 |
| --- | --- | --- | --- |
| `fitlog-gallery.apk` | `EXPO_PUBLIC_KIT_GALLERY=1`, no backend configured | 52,415,141 bytes | `5b3c7a7ee08569bbc0fd8912c0532c83adbf23e11e397e11016fc457d6f6e310` |
| `fitlog-app.apk` | no gallery flag, backend `http://10.0.2.2:55321` with the local publishable key | 52,415,277 bytes | `19968bba82369277e4dee2c35dbefaa563717cfbb92c9d5f9704d7363665268e` |

APKs and the generated `android/` folder are not committed (`apps/mobile/android` is gitignored). `expo prebuild` also rewrites two `scripts` lines in `apps/mobile/package.json`; that was reverted with `git checkout`, and the diff holds docs only.

Two things make the app APK differ from a plain release build, both for this local evidence only, both done by `build-apks.sh` to the generated output. The app APK is for the local emulator only and must never be distributed or installed on a real device.

1. `android:usesCleartextTraffic="true"` is added to the generated `AndroidManifest.xml`. A release build refuses plain http and the local Supabase stack has no TLS. The gallery APK has no such patch.
2. `EXPO_PUBLIC_SUPABASE_URL` and the local `sb_publishable_` key are baked into the app bundle (the local-only demo key from `supabase status`, never a real one). Both builds start Metro with `--reset-cache` (set in the generated `build.gradle`), because Metro's cache key includes the gallery flag but not the other `EXPO_PUBLIC_` values.

Commands (from the worktree; `build-apks.sh` runs the prebuild and Gradle steps once per variant):

```
pnpm install --frozen-lockfile
zsh docs/evidence/MS-2/build-apks.sh <absolute out dir>   # builds gallery, then app
#   cd apps/mobile && pnpm exec expo prebuild --platform android --no-install --clean
#   (sed: extraPackagerArgs = ["--reset-cache"]; for app only: usesCleartextTraffic, EXPO_PUBLIC_* env)
#   cd android && NODE_ENV=production ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
adb -s emulator-5556 install -r <out dir>/fitlog-gallery.apk   # then capture-gallery.sh
adb -s emulator-5556 install -r <out dir>/fitlog-app.apk       # then seed-users.mjs, signin.sh, capture-shell.sh
```

Both Gradle builds ended `BUILD SUCCESSFUL` (1m 24s and 2m 29s).

## Device

AVD `fitlog-ms2` (created for this task from the installed `system-images;android-34;google_apis;arm64-v8a`, Pixel 6 profile) on `emulator-5556`, started with `emulator -avd fitlog-ms2 -port 5556 -no-snapshot-save -no-audio -no-boot-anim -gpu host -memory 4096`: Android 14 (API 34), arm64, 1080 x 2400, 420 dpi, 4 GB RAM, `font_scale` 1.0 (text size 100%, set by the scripts before every run). Gmail, YouTube, Photos and Maps are disabled on this AVD, because their background work caused "Process system isn't responding" dialogs on a first, 2 GB boot of it. No such dialog appeared during any run behind the cited captures. Every `adb` call used `-s emulator-5556`, and the scripts refuse to run unless that serial is the `fitlog-ms2` AVD. Another agent's `emulator-5554` was never touched.

## Sign-in users and the backend

The app talked to the shared local Supabase stack at `http://127.0.0.1:55321` (`http://10.0.2.2:55321` from the emulator), at 25 of 25 migrations (the number on `main`). Only auth and API calls were made: `seed-users.mjs` follows `scripts/backend/verify-gym.mjs` (auth admin API to create users, `complete_onboarding` RPC, `gym_command_v1` for the gym, member, plan, membership, payment and visit, service-role REST to grant roles). No schema, policy, function or grant was touched, and the stack was not reset, started, stopped or restarted. A read-only count of applied migrations was run in its database container.

| Label | Account (`ms2-evidence-<label>-<run>@example.invalid`) | Role | Used for |
| --- | --- | --- | --- |
| member | member | none (a plain member, not linked to any gym) | member shell |
| owner | owner | `owner` of "MS2 Evidence Gym (disposable)", created by `gym.create` | staff shell |
| frontdesk | frontdesk | `front_desk` of the same gym | staff shell |
| manager | manager | `manager` of the same gym | seeded, not captured (see limits) |

The gym held one adult member, one plan (One month, Rs 1,000), one membership, one cash payment of Rs 1,000 and one visit, so the staff screens show data. Everything was deleted at the end through the same REST and auth admin APIs by `cleanup-users.mjs`: "Cleaned run 68e2639c: 4 accounts and the gym are gone." That line reports HTTP success only; nothing was read back afterwards. Two earlier runs (2673624f, c73cc1b4, from the first attempt) were deleted the same way.

Signing in went through the app's real sign-in screen (`signin.sh`): email and password typed with `adb input text`, then a check that the Today tab is showing and the sign-in screen is not.

## Captures

All PNGs are 1080 x 2400 screenshots from `adb exec-out screencap -p`, in `captures/`. Scripts: `capture-gallery.sh`, `capture-shell.sh`, `signin.sh`, helper `ui.mjs`. The shell captures use fixed tap positions for the tab bar (tabs spread evenly across 1080 px, icons at y 2230); I read every screenshot to confirm it shows the tab its filename says.

### Kit gallery (gallery APK) in `captures/gallery/`

`gallery-dark-p01..p14.png` and `gallery-light-p01..p12.png`. The script sets night mode, relaunches, then scrolls one swipe at a time until two consecutive screenshots are identical. In dark, pages p12 to p14 are the same end-of-screen view, differing by a few pixels (the end test took two extra swipes); in light, p12 is the end view. Run result: night mode `yes` then `no` as intended, `ANR events for com.fitlog.app since boot: 0`.

What the pages show, in both themes: "Component kit" title; buttons (Log set, primary, secondary, outline, unavailable, saving); the wavy timer ring "0:54" with -15 s / +15 s / Skip, wavy progress bars, the "96 Protein" ring, the kg / lb segmented control; "Coach proposals" (waiting with actions, waiting with a tick box, "Added to your log", "Not used", each labelled "Coach suggests" in a dashed card); chips and badges (PR pace, Freeze left, Coach suggests, Chest, lb) and four shape badges; rows and cards (Bench press row, "This week's win" card); banners (Set 3 logged, You are offline, Maintenance tonight, Couldn't sync with Try again); shared states (Loading your history, No sessions yet, No matches with Clear filters, Couldn't load with Try again and "Support reference: FL-4F2A", Not available to you); the Open sheet and Open dialog buttons at the end. Dark uses a near-black surface with lime accents; light uses a cream surface with the same lime. The sheet and dialog are not opened.

### Member shell (app APK, signed in as member) in `captures/member/`

`member-{dark,light}-{today,train,food,progress}.png`. The tab bar shows four tabs, Today, Train, Food, Progress, and no Gym tab (the pilot flag `EXPO_PUBLIC_GYM_PILOT` was not set, which is the "Gym hidden" state). Only the selected tab shows its label.

| Tab | What the screen shows (same content in both themes) |
| --- | --- |
| Today | Date, the user's name as the title, Settings link; lime "Your next session" card ("Find your next good session.", Start workout, "Counts toward: Unscheduled"); "This week - 0 of 3" with day dots; Protein ring and Body weight tiles, cut off by the tab bar at the bottom of the first screen |
| Train | Title, History link; New programme; "Your training, your way." empty card; Empty workout, Exercises, Schedule |
| Food | Title, Nutrition targets link; Date field 2026-12-06; ring showing 0 with Calories, Protein, Carbs, Fat as "-- / --"; Meals with Breakfast (Add food) and the top of Lunch |
| Progress | Title, Goals link; Strength / Body / Habits chips; "Your records are ahead of you."; Workout history |

These are empty-account states (a brand-new user), shown as designed, not errors.

### Staff shell as owner in `captures/staff-owner/`, and as front desk in `captures/staff-frontdesk/`

`staff-{owner,frontdesk}-{dark,light}-{today,members,money,visits,more}.png`. The tab bar shows five tabs, Today, Members, Money, Visits, More (icons home, people, rupee, QR scanner, three dots; label on the selected tab only). Both roles got the same five tabs and the same screens.

| Tab | What the screen shows |
| --- | --- |
| Today | Gym name "MS2 Evidence Gym (disposable)" with a Workspaces link; line `<date> - <role>`; tiles Outstanding dues Rs 0, Visits 1, Active register 1, Corrected collections Rs 1,000; Receipts list with the Rs 1,000 cash payment; Members button |
| Members | Add member link; search field; Active / Archived register chips; "1 Members"; the member row "#1 - Adult (18+)"; Previous page and Next |
| Money | Outstanding dues Rs 0, "Corrected collections: Rs 1,000"; the payment row with Receipts; Record received payment |
| Visits | "Staff verified"; the visit row with its time; Mark visit; Previous page, Next |
| More | Gym name; `<role> - Asia/Kolkata`; Membership plans, Workspaces; "Pending operations" with Sync now |

Real data from the live local backend, not placeholders. The owner and front-desk screens are identical apart from the role word. I did not check what the front-desk role may do inside each screen; only what each tab renders.

How the staff shell was reached: there is no in-app route to it from the member shell in this build (no Gym tab without the pilot flag; I did not search every screen for another entry), so `capture-shell.sh` launches the app normally, then sends `am start -a android.intent.action.VIEW -d fitlog://gym/<gym id>/today` to the running app. A cold start through the same link did not open it (finding 1).

## Findings (real behaviour seen while capturing; no product code was changed)

1. **Cold-start deep link into the staff workspace lands on the member Today screen.** With the owner signed in and the app force-stopped, `am start -a android.intent.action.VIEW -d fitlog://gym/<id>/today` opened the member shell's Today with its four member tabs (`captures/findings/coldstart-deeplink-owner-dark.png`, dark, on the 4 GB emulator, 15 s after launch). The same link sent to the already-running app opened the staff Today. This reproduced on both builds (83c2394 and b4a6e7e; the light run of the first build is not kept). The cause was not investigated, and I did not fix it (product code, not trivial).
2. **The staff Today and More screens show raw internal values.** The role appears as the database word (`owner`, `front_desk`, with an underscore) and the date as `2026-12-06`. See the Today and More captures of both roles. The code in `GymHomeScreens.tsx` prints `{role}` directly. Not checked against the copy rules.
3. **"Membership plans" is offered to front desk.** The More screen shows it to `front_desk` (`staff-frontdesk-*-more.png`). In `shell/staff-actions.ts` the `plan.manage` action is for owner and manager only, and `GymMoreScreen` does not filter the button by role. I did not open the plans screen to see whether it is read-only for front desk, and `verify-gym.mjs` shows the server refuses `plan.save` for that role.
4. **Light theme "Couldn't sync" banner** is a saturated coral red with dark text (`gallery-light-p07.png` to `p09.png`). Observation for the design owner, not a defect claim.

## Limits, stated plainly

- Emulator only. No physical device, so haptics, real GPU timing and OEM font rendering are not covered. Text size 100% only; the 200% behaviour is covered by Jest tests, not shown here. Android only; no iOS capture.
- The app APK differs from a pure release build by the cleartext manifest attribute and the baked-in local backend URL and key (described above). The gallery APK has neither.
- Manager was seeded but not captured. The task asked for owner or manager, plus front desk, so owner and front desk were captured.
- The "Gym tab enabled" state of the member shell (a build with `EXPO_PUBLIC_GYM_PILOT=1`) was not captured, because that needs a third build. The "hidden" state was.
- Each tab was captured once at its first screen. Sub-screens, sheets and dialogs were not visited. The member Today screen continues below the tab bar; only its first screen was captured.
- The wave animation in the gallery runs during capture, so the wave phase differs between shots.
- Dark and light were captured in separate launches; the staff dates and times on screen are the emulator clock (6 December 2026).
- The seeded dates are fixed in `seed-users.mjs` (membership from 2026-12-01 for one month), so a re-run after early January shows different numbers.
- Known gaps in the scripts, found by the code review and left as they are: `build-apks.sh` takes an absolute out directory only, does not unset `EXPO_PUBLIC_GYM_PILOT`, and does not fail if the publishable key comes back empty; `capture-gallery.sh` stops silently at 60 pages; `cleanup-users.mjs` reports success on HTTP status and does not read back. None affected these captures (the key was present, the out directory absolute, the Gym tab absent as seen on screen).
- This diff is docs and scripts only, with no product code, so no test-first or mutation checks apply. The scripts themselves were exercised by the runs above.
- I used `pkill -f` once, in the first attempt, to stop a mistaken run of my own capture script (it matched only that script, no emulator or adb process).

## Files

- `build-apks.sh`: builds both APKs (see above).
- `capture-gallery.sh`, `capture-shell.sh`, `signin.sh`, `ui.mjs`: the capture drivers.
- `seed-users.mjs`, `cleanup-users.mjs`: the disposable test users, create and delete (the credentials file lives outside the repo, mode 0600).
- `CHECKPOINT.md`: the resume note.
- `captures/gallery`, `captures/member`, `captures/staff-owner`, `captures/staff-frontdesk`, `captures/findings`.
