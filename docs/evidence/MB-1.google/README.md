# MB-1.google evidence: real Google sign-in on the phone

Run on 20 Dec 2026 on the reference phone (CPH2381, Android 14), with a release build of the
branch `plan/mb-1-google` at commit `ee3690cb` (later commits change only the welcome screen's failure copy and the build script's hardening), signed with the owner's dev keystore (the three `ANDROID_DEV_*` names in the
git-ignored `.env.ops`), application id `com.fitlog.app`, pointed at hosted staging. The record of that build is in
`dev-apk-record.json` (size, sha256, signer certificate SHA-1; the staging host is left out of the public repo).

The owner's Google account name, email and photo were on screen in the account picker and the consent sheet. Those two
captures were **not** kept. Every file here was checked for the name and the email.

## How to repeat it

```bash
# once: add the three lines to .env.ops (names in .env.ops.example), the keystore stays outside the repo
node scripts/journeys/build-dev-apk.mjs --out <dir>          # staging public values, dev keystore, ~3 minutes
adb install <dir>/fitlog-dev-arm64-v8a.apk       # only after removing any com.fitlog.app signed by another key
```

The journey suite refuses `com.fitlog.app` on purpose (it must never touch a member's real app), so this APK is installed
by hand and removed by hand (`adb uninstall com.fitlog.app`).

## Results against the Done-when box

| Step | Result | Evidence |
|------|--------|----------|
| The Google button is drawn, Apple is not | pass | `01-welcome-google-only.png` |
| Tap Continue with Google: the real Credential Manager account picker opens for the phone's Google account | pass | seen on the phone; the capture holds the owner's identity, so it is not kept |
| Cancel the picker (Back): the member stays signed out on the welcome screen, no error text, button not stuck | pass | `02-after-cancel-signed-out.png`, `ui-after-cancel.txt` |
| Pick the account and agree: Google returns an ID token and the app sends it to hosted staging Auth; the app has a session and runs its account gate | pass (inferred from the gate running) | `03-first-sign-in-gate-error.png`, `ui-after-first-sign-in.txt` |
| Reach Today | **blocked** | hosted staging has no member schema: see below |
| Sign out, sign in again | **partly**: sign-in a second time works (after `adb uninstall` and reinstall, since the gate error has no sign-out and `pm clear` is refused on this phone); the in-app sign-out cannot be reached | `04-second-sign-in-gate-error.png` |
| Link Google to an email account | **blocked** | no member schema and manual linking is off on hosted staging: see below |

## What blocks the rest (owner or platform lane, nothing for this goal to change)

`staging-schema-probe.txt` is a read-only probe of hosted staging's data API with the public publishable key. It finds none
of the app's database: `account_status_v1`, `complete_onboarding_v1`, `save_setup_step_v1`, `begin_identity_link_v1` and the
table `notice_versions` all answer 404 (`PGRST202` and `PGRST205`). So after Google signs the member in, the app's
onboarding gate cannot ask the server who the member is and shows "Couldn't load this". Google sign-in itself reached
Auth; the app cannot get past the gate until the migrations are applied to hosted staging.

Also read-only (Management API, 20 Dec): on hosted staging `external_google_enabled` is true and
`external_google_skip_nonce_check` is false, but `security_manual_linking_enabled` is **false**. Linking a Google account
to a signed-in account (`linkIdentity`) needs it on.

To finish the last two rows the owner has to: (1) apply the repository's migrations to hosted staging (OW-3's database
step, `supabase db push` against the staging project); (2) turn manual linking on for the staging project; (3) have an
email-and-password member account on staging to link Google to (made through the app, so the password never enters a
prompt or a log). Then repeat the journey above with this build.
