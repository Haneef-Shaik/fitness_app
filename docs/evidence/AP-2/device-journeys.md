# AP-2 device journey: what was run on the phone

**Device and build.** The owner's OnePlus CPH2381 (Android 14, adb f24d6dbc), release APK `fitlog-ap2-journey.apk` built by `tools/build-journey-apk.sh`
(application id `com.fitlog.app.ap2journey`, the owner's `com.fitlog.app` untouched), sha256 `c6b93fdb8981bbb960153546dd4c0bdc904c7cfefdf0e53502d5b9bc1c42fe16`,
built from branch commit b0f4b753 (app code identical to 357a7413 plus test-only commits). No emulator was started. The phone lock was taken with
the owner file `ap-2-implementer-a5695e7783c3c2a88` and released afterwards (stay-awake off, reverse removed, night mode off, app force-stopped). Backend: the
disposable replay `fitlog_ap2_replay` (ports 624xx, reached through `adb reverse tcp:62421`), one synthetic `ap2-<8 hex>@example.invalid` member seeded by
`tools/server.mjs member` with a finished "Journey chest day" workout from three days earlier: bench 100 x 5, 90 x 10 (the strongest, e1RM 120) and 80 x 8,
30 minutes long. Load at the start: 4.4.

## The first run (exploratory, driven step by step; screenshots in `journeys/`)

Run in the order below with `tools/drive.mjs`, every outcome read from the server, not only the screen. The scripted version of the same journey is
`tools/journeys.sh ac17`; it was written from this run and is the one whose log is the evidence once it has run (see the end).

1. Setup: sign-in form, then Google's "Save password" prompt on the phone, answered "Not now" (the synthetic password was not saved), then the onboarding
   (units, experience, days, equipment, goal, body, targets, plan) to Today.
2. Train, Exercise library, Barbell bench press: "Your best: e1RM 120 kg" (`journeys/exercise-best-before.png`).
3. Train, Workout history, Journey chest day (`journeys/f03-before.png`): "3 working sets · 30 min", "Volume 2,040 kg·reps", Edit workout button.
4. Edit workout (`journeys/f04-first.png`): the recompute banner, one card for Barbell bench press with load and reps per set and a bin per set.
5. Bin on set 2 (90 x 10, the strongest): the row is struck through with "Removed when you save" and Put back; reps of set 3 typed as 6; "Changes not saved yet"
   (`journeys/f04-edited.png`).
6. Save. The result card (`journeys/f04-saved.png`): "Volume 2,040 kg·reps to 980 kg·reps", "Working sets 3 to 2", "Barbell bench press best e1RM 120 kg to 116.67 kg",
   "Kept: Tuesday, 15 December, 11:07 pm to 11:37 pm, 30 min".
7. Server after (read with `tools/server.mjs state`, 10 s after Save):
   `{"workout":{"status":"completed","started_at":"2026-12-15T17:37:25.393+00:00","ended_at":"2026-12-15T18:07:25.393+00:00","local_date":"2026-12-15","pauses":[],"revision":7,"deleted_at":null,"minutes":30},"sets":[{"reps":5,"loadKg":100,"deleted":false,"revision":1},{"reps":10,"loadKg":90,"deleted":true,"revision":2},{"reps":6,"loadKg":80,"deleted":false,"revision":2}],"bestE1rm":"116.666667"}`.
   Start, end, local date and pauses are what the seed rule writes (now minus 3 days and 1 hour, seeded at 18:37 UTC on 18 Dec, so started 15 Dec 17:37:25 UTC and ended
   30 minutes later; no pause), the duration is still 30 minutes, the workout is still completed and not deleted, the strongest set is removed, set 3 has 6 reps, and the
   server's own best e1RM moved from 120 to 116.666667. A state read taken before the edit and compared byte for byte was not saved in this run; the scripted run does that.
8. Done, then the workout page: "2 working sets · 30 min", "Volume 980 kg·reps". The exercise page for Barbell bench press: "Your best: e1RM 116.67 kg".

## Honest notes about the first run

- Its screens used an earlier layout in which the bin wrapped onto a second line under each set (visible in `f04-first.png`); the row was changed afterwards (commit 672f2515).
- `journeys/run.log` holds only the setup attempt of that run (the scripted setup did not know the Google prompt or the changed onboarding screens, so it reported FAIL and the
  rest was driven by hand). Nothing else was logged by script in that run.
- The "before" server state was not read in this run, so the unchanged-times claim rests on the seed rule above; the scripted run compares before and after exactly.
