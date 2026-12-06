# G17.app evidence: owner, manager and front-desk screens on an Android emulator

Status of this file: written early and updated as device evidence is made. Everything under "Done" is true now; "Device run" lists what the emulator run has produced so far.

## Done (no device needed)
- **Timed setup (AC06), box 1: owner-gated, procedure ready.** `timed-setup-procedure.md` holds the steps, a blank timing sheet and the pass condition; `sample-150-members.csv` is 150 synthetic rows. No timing has been recorded and none is claimed. The sample was previewed and committed through the real import commands on a disposable replay: 150 rows, 150 valid, 0 errors, 0 duplicates, 150 saved.
- **Figma comparison:** `figma/findings.md` plus three Dark frames fetched read-only (`O-01-Create-gym.png`, `O-01b-Workspace-switcher-sheet.png`, `O-02-Gym-today.png`). **There is no Light frame** for O-01, O-01b or O-02 (only "O-08a Light" exists in the file), so Light captures are compared against the Dark frame and the token table. In the Figma file, O-01 is "Create gym" and the staff Today is O-02.
- **Cold link to a deeper gym screen:** decision, not a fix. On a device the router first reports only `/gym/<id>`, so a cold link to `/gym/<id>/members` lands on the gym's Today. Navigator tests cover owner, manager and front desk opening members, dues, import and staff, denial as a missing route, and mid-session revocation (front desk revoked, role downgraded, linked member losing the link).

## Where this was run
- Emulator: AVD `fitlog-mb3` on `emulator-5558` (Android 14, 1080x2400). Only this serial was driven.
- Backend: my own disposable replay, project `fitlog_g17app_replay`, ports 590xx (`replay-app.mjs create|start|stop`), at the committed migrations; never the shared stack. It is stopped and its containers and volumes removed at the end.
- App: release APK from `build-apk.sh` (cleartext http to `10.0.2.2:59021`, local publishable key baked in; for this emulator only, not committed). `apps/mobile/package.json` was restored after each build.
- Seed: `seed-gym.mjs` (owner English, owner Hindi, manager, front desk; three plans; the 150-member sample imported; one payment and one prepared request by front desk).

## Device run
(see the sections below, added as captured)

## What a person still has to do
A print check on a **physical phone** (a real printer or a PDF viewer on a real device) is **owner-side**. The emulator check below shows the share sheet and the generated receipt only.
