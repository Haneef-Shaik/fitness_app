# MB-1.offline box 3: the device journey, run log

Run on the shared reference phone, 19 Dec 2026, by `docs/evidence/MB-1.offline/tools/journey.sh` (`journey.sh <replay dir> <apk>`).

- Phone: OnePlus CPH2381, Android 14, adb serial f24d6dbc. Release build (APK below, own application id com.fitlog.app.mb1o).
- APK: fitlog-mb1o-journey.apk, 55180343 bytes, sha256 1fe699bf1477b4021a6d4dbb5e161b1b50d8fbbe61e4bf143a48855c97a8bbb1, built from commit 7995ec3d (every later commit changed only tests, tools, docs and one comment).
- Backend: the disposable replay `fitlog_mb1o_replay` at 127.0.0.1:62121, reached from the phone through `adb reverse`. It is a copy of `supabase/` whose `config.toml` sets `jwt_expiry = 120` (`replay.mjs` writes it). The shared stack at 55321 was never touched.
- "Network off" is removing the `adb reverse` tunnel; "on" is putting it back. Every request then fails at once, as airplane mode does.
- "More than one hour after the last refresh": the phone's clock cannot be moved (shared, no root), so the access token life is 120 s and the journey waits 135 s offline with the phone lock given back. The stored access token has then been expired for 15 s; auth-js's own margin is 90 s, so the client treats it as expired the same way it would after an hour with a 3600 s life.
- Timing: the phone itself polls `uiautomator dump` against `date +%s%N` from the `am start` command to the first screen read that shows Today, so each figure is an upper bound (a read takes about a second). Sample size 5, host load 1.4 to 3.3.
- Sections: A sign in online; B five cold starts offline after the token ran out; C the account is disabled on the server while the phone is offline, then the network returns; D a session revoked on the server while offline, then the network returns; E an account this device never admitted (signed in, setup not finished) started offline.

## Result: 0 failures

    == run record ==
    date:   2026-12-18T21:38:48Z
    commit: fb0b5694727bb70e02f798bd375d8aa5e804d795
    apk:    fitlog-mb1o-journey.apk, 55180343 bytes, sha256 1fe699bf1477b4021a6d4dbb5e161b1b50d8fbbe61e4bf143a48855c97a8bbb1
    device: OnePlus CPH2381, Android 14, serial f24d6dbc, application id com.fitlog.app.mb1o, host load { 1.42 2.39 3.33 }
    Success
    == A sign in online ==
    PASS  log in opens
    PASS  the email is typed
    PASS  the password is typed
    PASS  A: online sign-in reaches Today
    network (adb reverse to the replay) cut
    == B the token has run out, no network: cold starts ==
    -- lock given back; waiting 135 s for the token to run out
    PASS  B1: Today shown 1512 ms after launch (limit 3000)
    PASS  B1: the offline notice is on Today
    captured B1-offline-today-after-token-ran-out (no network, access token out of date, cold start: Today with the offline notice)
    PASS  B1: no load-failed panel
    PASS  B2: Today shown 1101 ms after launch (limit 3000)
    PASS  B2: the offline notice is on Today
    PASS  B2: no load-failed panel
    PASS  B3: Today shown 1049 ms after launch (limit 3000)
    PASS  B3: the offline notice is on Today
    PASS  B3: no load-failed panel
    PASS  B4: Today shown 1077 ms after launch (limit 3000)
    PASS  B4: the offline notice is on Today
    PASS  B4: no load-failed panel
    PASS  B5: Today shown 1103 ms after launch (limit 3000)
    PASS  B5: the offline notice is on Today
    PASS  B5: no load-failed panel
    timings_ms: 1512 1101 1049 1077 1103
    == C disabled on the server while offline, network returns ==
    PASS  C: Today open offline
    C t+5s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+10s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+15s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+20s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+25s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+30s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+35s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+40s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+45s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+50s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+55s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    C t+60s: This account is no longer available|Your sign-in on this phone has ended and the data kept here for this account was removed. Sign in again, or contact support if you think this is a mistake.|Go to sign in|
    PASS  C: after the network returns the app says the account is no longer available
    PASS  C: Today is gone
    captured C1-disabled-refused (the account was disabled while offline; the network returned)
    PASS  C: a later offline start does not open the disabled account
    PASS  C: the welcome screen
    == D revoked on the server while offline ==
    PASS  log in opens
    PASS  the email is typed
    PASS  the password is typed
    PASS  D: online sign-in reaches Today
    -- lock given back; waiting 135 s for the token to run out
    PASS  D: Today open offline
    PASS  D: after the network returns the revoked session is refused
    captured D1-revoked-refused (the session was revoked on the server while offline)
    == E an account this device never admitted ==
    PASS  log in opens
    PASS  the email is typed
    PASS  the password is typed
    PASS  E: online, the new account meets the notices (not admitted)
    -- lock given back; waiting 135 s for the token to run out
    PASS  E: not opened from a cache
    PASS  E: load-failed state with Try again
    captured E1-never-admitted-offline (a signed-in account this device never admitted, offline)
    == done: 0 failure(s) ==
    == script ended, status 0 ==
