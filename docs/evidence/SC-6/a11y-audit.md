# SC-6 accessibility audit notes: settings paths (AC31 member part), 12 Dec 2026

**Setup.**
- Build: the Android release APK from `tools/build-apk.sh`. Its sha256 is in the run record at the top of `journeys-run.txt`.
- Device: emulator-5640, AVD `fitlog-sc6` (Android 14, API 34, Google APIs image), created for SC-6.
- Backend: the disposable replay `fitlog_sc6_replay`.
- Method: the scripted journey `tools/journeys.sh`. Each line in `journeys-run.txt` is an assertion on screen text or on server state.
- Not used: no physical phone and no iOS.

| Condition | How it was set | What was asserted | Result |
|-----------|----------------|-------------------|--------|
| Notifications denied for good | `pm revoke … POST_NOTIFICATIONS` + `pm set-permission-flags … user-set user-fixed` before launch | K-06 opens. No primer shows while reminders are off. Turning reminders on offers **Open Settings** and does not re-prompt. Days and time still save, and the screen says reminders wait for permission (J4). | **not proven on the device.** In the final run, K-06 was not reached after the export journey. In the earlier run, the primer showed once because Android still reported the permission as askable, and the save passed with the waiting copy. The manual alternative is covered by Jest only. |
| Photos denied | The app declares no photo permission that settings use; any declared media permission is revoked | No settings screen asks for photos, and every walk below runs with it denied (J5) | pass |
| 200% text | `settings put system font_scale 2.0`, app relaunched | Every settings screen opens from the hub and shows its own content, licences included. Rows below the fold are reached by scrolling (J6). Jest also renders K-01 at `fontScale: 2`. | pass for the hub, K-02, K-03, K-04, K-06, K-08 and K-07; K-10 and licences **not reached** (2 FAIL) |
| Reduce Motion | `window_animation_scale`, `transition_animation_scale` and `animator_duration_scale` set to 0 | The same walk of every settings screen (J7). Jest renders K-01 with `reduced: true`. | pass (all 10) |
| TalkBack | TalkBack (`com.google.android.marvin.talkback`, present on this image) enabled through `enabled_accessibility_services` | Each hub row is exposed to the screen reader as labelled, clickable text (J8; node dump in `talkback-hub-nodes.jsonl`) | pass (6 rows) |

**Notes from the code and tests (Jest, `src/features/settings/__tests__`):**
- **Switches and checkboxes.**
  - Switches carry `accessibilityRole="switch"` and their checked state, and show "On"/"Off" text and a check mark, so the state never depends on colour alone.
  - Day chips are checkboxes.
  - Per-device sign-out actions have their own labels naming the device and its sign-in date.
- **Live regions.** Status lines are polite live regions. The typed-word field auto-capitalises.
- **Limits, stated plainly.**
  - Under TalkBack the journey checks what the screen reader is given (labels, clickability). It does not drive each screen with swipe gestures.
  - A full gesture-driven TalkBack pass is left to the QA-3 journey suite.
