# Telling people about a new release

When a signed-in person opens FitLog and Google Play has a newer release for them, a sheet says **A new version is ready**, with **Update
now** and **Later**.

- **Update now** opens Google Play's own full-screen update. Play downloads and installs it, then opens FitLog again. If Play
  cannot run it, FitLog's page in the Play Store opens instead.
- **Later** closes the sheet. It comes back the next time the app starts, or after four hours if the app was only left in the
  background, since Android can keep an app alive for days.
- It opens only over a main screen: the tabs, a member's gym card or the list of gyms. During a workout, in a form, or while a
  sheet or dialog is open, it waits. Nobody sees it on the sign-in and first setup screens.
- When Play cannot be asked, for example with no connection, nothing is shown and no error appears.

## What you do for a release

Nothing extra. Publish the bundle on Google Play with a higher version code, as always. The app asks Play, and Play knows which
release each account may have, so there is no version number to keep up to date anywhere.

- **The first release with the notice cannot announce itself.** People get that one the usual way. The notice appears from the
  release after it.
- It appears when Play offers the update to that account, which can be a while after you publish.
- It is for copies installed from Google Play. Do not expect it in an APK installed by hand.
- It says only that a new version is ready. Play does not give the app the release notes.

## Checking it for real

Play has to have two releases, so this cannot be done with an APK from this Mac:

1. Publish a release that has the notice, and install it from Google Play on a phone whose account is a tester.
2. Publish a second release with a higher version code.
3. Open the Play Store on the phone and wait until FitLog's page says **Update**. Do not press it.
4. Close FitLog fully and open it. The sheet should appear. Press **Later**, then close and open FitLog: it should be back.
5. Press **Update now**. Play's screen should run and FitLog should open again on the new version.

## Where it lives

| Part                                     | Place                                                              |
| ---------------------------------------- | ------------------------------------------------------------------ |
| When to show it, and the sheet           | `apps/mobile/src/features/update/UpdateNotice.tsx`                 |
| Asking Play and falling back to the page | `apps/mobile/src/features/update/app-update.ts`                    |
| The Android side (Play in-app updates)   | `apps/mobile/modules/fitlog-app-update`                            |
| Knowing that a sheet or dialog is open   | `apps/mobile/src/ui/open-windows.ts`, used by `Sheet` and `Dialog` |
| The words                                | `apps/mobile/src/lib/i18n/update-copy.ts`                          |

iOS has none yet, because FitLog is not on the App Store. The web app is always the newest version after a reload.
