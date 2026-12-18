# SC-5.staff evidence: gym staff skip the member setup (D19)

## What the goal turned out to be

The card says "a signed-in account whose only role is gym staff, with no member profile". On the database that account cannot exist:
`gym_roles.user_id` references `profiles(id)`, `private.gym_role_of` needs an active profile and `gym_staff_claim` needs `member_active()`
(`premise-no-role-without-profile.txt` shows the replay refusing the insert). Every staff account has therefore already passed the
notices, the date of birth and the under-18 refusal (the `eligibility` step). What it lacks is the member's own setup that follows
activation (`setup_step` units, experience, schedule, goal, body: the "six member onboarding steps" of the G17.app note). That is what
is skipped, and only that. App-only change: no SQL, no migration, nothing written to the server to skip (the server's `setup_step`
stays the true resume point, so an account that later becomes a linked member is still asked).

Rule (`apps/mobile/src/features/auth/staff-skip.ts`): at a personal setup step, an account with an active staff role in at least one
gym and no linked register row in any gym skips the setup; the app opens and starts in its gym workspace (one gym: its Today; several:
the workspace switcher). A roles read that fails or takes over 3 s shows the member setup, as before.

## Files

- `journey-run.txt`: the clean device run, 14 PASS, 0 FAIL, on the owner's phone (OnePlus CPH2381, Android 14), release APK, sha256
  `252c05086ff2c7dbd008092a57c733b0aa7ea42179421b758e32ac49270002b0`, built from `bd4ee080` (`tools/build-apk.sh`, own application id
  `com.fitlog.app.sc5s`, so the owner's builds were never touched; app code is unchanged since that commit). Backend: a disposable local
  replay (`fitlog_sc5s_replay`, ports 621xx) reached through `adb reverse`; torn down afterwards (0 containers, 0 volumes).
- `captures/`: `en-1` and `hi-1` the gym workspace on a normal start (front desk, English and Hindi), `en-2` and `hi-2` the cold-start
  link (lands on the gym workspace, no setup step; a cold link to a deeper gym screen landing on the gym's Today is the earlier G16.app finding, `docs/plan/runs/G16.app/handoff.md` line 44, and no control run of a finished-setup account was made here), `en-3` the same link to the running app opening Needs attention, `control-new-member-setup`
  a new member still shown "Units and time, step 2 of 6".
- `earlier-runs/`: two runs that did not count. Run 6 expected a cold-start link to a stack screen to open that screen; on a phone a cold
  link to any gym screen lands on the gym's Today (the G16.app entry rule, `gym-entry.ts`), the same for every staff account, so the
  expectation was changed to "opens the gym workspace" and a second check added for the running app. Run 7 lost typed characters in a
  password (the form is now retyped, up to three times).
- `mutation-checks*.txt`: each guard broken on purpose and the named test that failed.
- `tools/`: replay, seed, build, journey and phone-run scripts. `run-on-phone.sh` takes the shared phone lock, forwards the replay port,
  installs the journey build under its own id and puts everything back.

## Not shown, and why

- No screen was added or changed (the start waits on the existing "Checking access" panel), no new string: no light-token check and no
  Figma frame apply.
- The offline cold start of a skipped account is in the jest tests only: with the gym roles unreadable the start falls back to personal Today.
- An account that is both staff and member (linked) and the under-18 refusal are tested at the gate, not run on the phone; the phone
  control is a new member with no role.
