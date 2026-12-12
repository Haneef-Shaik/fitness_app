# SC-6 accessibility audit notes: settings paths (AC31 member part), 12 Dec 2026

**Setup.**
- Build: the Android release APK from `tools/build-apk.sh`. Its sha256 is in the run record at the top of `journeys-run.txt`.
- Device: emulator-5640, AVD `fitlog-sc6` (Android 14, API 34, Google APIs image), created for SC-6.
- Backend: the disposable replay `fitlog_sc6_replay`.
- Method: the scripted journey `tools/journeys.sh`. Each line in `journeys-run.txt` is an assertion on screen text or on server state. Final run: `117 PASS, 0 FAIL`, on the APK built from 98a41c13.
- Not used: no physical phone and no iOS.

| Condition | How it was set | What was asserted | Result |
|-----------|----------------|-------------------|--------|
| Notifications denied for good | `pm revoke … POST_NOTIFICATIONS` + `pm set-permission-flags … user-set user-fixed` before launch | K-06 opens. No primer shows while reminders are off. Turning reminders on offers **Open Settings** and does not re-prompt. Days and time still save, and the screen says reminders wait for permission. Reopening shows the manual alternative again with no prompt (J4, from a fresh app launch). | **pass** (all J4 checks). Android 14 still reported the permission as askable, so the primer showed once and the journey tapped Continue. After that, **Open Settings** shows, the primer is gone, and no system dialog is on screen. The save shows the waiting copy, and reopening K-06 shows Open Settings without prompting. |
| Photos denied | The app declares no photo permission that settings use; any declared media permission is revoked | No settings screen asks for photos, and every walk below runs with it denied (J5) | pass |
| 200% text | `settings put system font_scale 2.0`, app relaunched | Every settings screen opens from the hub and shows its own content, licences included. Rows below the fold are reached by scrolling (J6). Jest also renders K-01 at `fontScale: 2`. | pass (all 10, K-10 and licences included), and each screen's main action can be scrolled to and is a clickable, labelled control: Change password, Save preferences (K-03, K-04, K-06), Delete account (K-07), Request export. K-08 is read-only and has no action. |
| Reduce Motion | `window_animation_scale`, `transition_animation_scale` and `animator_duration_scale` set to 0 | The same walk of every settings screen (J7). Jest renders K-01 with `reduced: true`. | pass (all 10) |
| TalkBack | TalkBack (`com.google.android.marvin.talkback`, present on this image) enabled through `enabled_accessibility_services` | With TalkBack on, the node tree it reads is dumped per screen (`talkback/*.jsonl`). Each control must be a clickable node with its own label: the 6 hub rows; K-02 Current password, New password, Change password; K-06 Workout reminder, Save preferences; K-07 Request or download an export, Delete account; K-07b Type DELETE to confirm. The disabled Delete account is read out as unavailable, with the reason (J8). | pass (all) |

**Notes from the code and tests (Jest, `src/features/settings/__tests__`):**
- **Switches and checkboxes.**
  - Switches carry `accessibilityRole="switch"` and their checked state, and show "On"/"Off" text and a check mark, so the state never depends on colour alone.
  - Day chips are checkboxes.
  - Per-device sign-out actions have their own labels naming the device and its sign-in date.
- **Live regions.** Status lines (with the support reference of a failure) are polite live regions. The unauthorized state is announced, like the error state. The typed-word field auto-capitalises.
- **Limits, stated plainly.**
  - Under TalkBack the journey checks what the screen reader is given (labels, clickability, disabled state) on the hub, K-02, K-06, K-07 and K-07b. It scrolls with TalkBack off, because TalkBack takes one-finger swipes for itself, and it does not drive gestures.
  - A full gesture-driven TalkBack pass is left to the QA-3 journey suite.
