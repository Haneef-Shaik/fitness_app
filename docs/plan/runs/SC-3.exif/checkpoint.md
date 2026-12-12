# Checkpoint · SC-3.exif · attempt 1 · branch plan/sc-3-exif

Done (committed):
- Box 1: `expo-image-manipulator` 57.0.23 pinned exact (.npmrc save-exact), lockfile frozen-clean, docs/architecture/004 regenerated, native-floors test green.
- Box 2: red test on main's picker (`docs/evidence/SC-3.exif/red/red-photo-picker.txt`), fix (`data/jpeg-orientation.ts`, picker `upright` step, `features/progress/native-upright.ts`), 11 mutations all killed (`mutations.txt`).
- Device tooling copied to `docs/evidence/SC-3.exif/tools/` for replay fitlog_sc3exif_replay (601xx), emulator-5660.

Next:
1. `pnpm check` green (running; was red once on a tsc error in the new test, fixed).
2. Box 3: device check (release APK, replay 601xx, fixtures pushed to /sdcard/Download, picker, `server.mjs photos`).
3. Box 4: licence analysis (expo MIT; Glide new via expo-image-loader?).
4. P1-P5/P3b from SESSION-PROMPT, then code-reviewer, security-reviewer, tdd-guide; expo export gate; handoff.
