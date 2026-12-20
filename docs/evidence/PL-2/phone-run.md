# PL-2 box 2: a staging Android build signs in, logs a workout and a meal, and the rows appear in staging

Build: `node scripts/staging/build-apk.mjs` (local release build, application id `com.fitlog.app.staging`, pointed at the
staging project, sha256 `fa07b0eb...296a` in `bundle-scan.md`). Phone: the Android test phone over USB, 20 Dec 2026.

1. Signed in with the staging test account `STAGING TEST ACCOUNT (PL-2)` (address on the reserved `.invalid` domain,
   password in `~/.fitlog/staging-test-account.env`, outside the repository): `phone-today.png`.
2. Train, Start a workout, Start from scratch, Add exercise, Custom exercise ("PL2 test press", Barbell, Chest), Log set
   5 kg x 3 (`phone-set-logged.png`), Finish workout (`phone-workout-finished.png`, listed under Recent workouts).
3. Food, Add food, Quick add, Breakfast 400 kcal (`phone-meal-logged.png`).
4. Rows in staging, `node scripts/staging/test-user.mjs rows --env-file <.env.ops>` (read-only count through the
   Management API):

```
staging rows for test user 479c8167-d255-4888-8aed-2901112ea6bb: {"completed_sessions":1,"sets":1,"meal_items":1}
```

Notes: the exercise library is empty on staging, so the workout used a custom exercise. The quick add kept calories only
(the protein value I typed did not take; Food shows "Known for 0 of 1" for the macros). That is the phone typing, not a
finding about the app.
