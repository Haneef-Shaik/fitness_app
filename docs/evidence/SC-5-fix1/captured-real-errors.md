# SC-5-fix1: the real errors captured on the device

Captured on 6 Dec 2026 on `emulator-5556` (AVD fitlog-ms2, Android 14) with a **release** APK built from main `98ffcc8`
(SC-5 and MB-3 merged) plus one temporary diagnostic: `capture-patch.diff` (a `console.warn` in `OnboardingGate`'s failure
handler, read with `adb -s emulator-5556 logcat`). That patch was never committed; the APK is not the fix build. The
account was signed in and admitted on this device (an online open to Today first), then the backend was made unreachable and
the app was force-stopped and relaunched. Backend: the disposable replay `fitlog_sc5_replay` (kong at 10.0.2.2:56921).

## Cold start, backend stopped (`docker stop` of the replay's kong: connection refused)

```
SC5FIX1 failure {"type":"object","ctor":"Object","own":["message","details","hint","code"],"dump":{"message":"Error: fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:56921","details":"Error: java.net.ConnectException: Failed to connect to /10.0.2.2:56921\n    at CodedError (address at index.android.bundle:1:929959)","hint":"","code":""},"isNetworkFailure":false}
SC5FIX1 admits {"deviceAdmitsResult":true,"markerRaw":true}
```

## Cold start, airplane mode on (`cmd connectivity airplane-mode enable`, backend running)

```
SC5FIX1 failure {"type":"object","ctor":"Object","own":["message","details","hint","code"],"dump":{"message":"Error: fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:56921","details":"Error: java.net.ConnectException: Failed to connect to /10.0.2.2:56921\n    at CodedError (address at index.android.bundle:1:929959)","hint":"","code":""},"isNetworkFailure":false}
SC5FIX1 admits {"deviceAdmitsResult":true,"markerRaw":true}
```

## What this shows

- The failure is a PostgREST-shaped object (supabase-js wraps a failed fetch) with `code: ""` and the message
  `Error: fetch failed: java.net.ConnectException: ...`. The app's fetch on this build is Expo's native fetch (`CodedError`
  in the stack), not React Native's XHR fetch, so the message is **not** `TypeError: Network request failed`; that string was
  never seen on this build.
- `isNetworkFailure` returned **false** for it: its pattern `/network request failed|failed to fetch|timed out|network
  error/` does not match `fetch failed`. The admitted marker and `deviceAdmits` were both **true**, so the marker write and
  read were fine; the gate's classification alone sent an admitted account to the error panel.
- SC-5's tests used `new Error('Network request failed')` and `{ message: 'TypeError: Network request failed', code: '' }`:
  shapes this app never throws on a device.
- The response of that PostgREST call carries `status: 0` (no HTTP answer); the error object itself carries no status.

## Cold start with the backend accepting connections but never answering (`docker pause` of kong)

The gate stayed on "Checking your account" with no error and no timeout for more than 170 s: nothing bounds the gate's
request, so a hanging network never reaches the error panel or the offline path either. See the handoff for the fix.

## Shapes from node (supabase-js 2.118.0) against a refused port, for the unit-test fixtures

```
rpc error: {"message":"TypeError: fetch failed","details":"TypeError: fetch failed\n\nCaused by: Error: connect ECONNREFUSED 127.0.0.1:59999 ","hint":"","code":""}  (response.status 0)
auth sign-in error: AuthRetryableFetchError {"message":"fetch failed","status":0,"code":undefined,"__isAuthError":true}
```

These were read in node, not on the device. The device-side auth-error text was not captured; sign-in offline is checked on
the device by the copy it shows (see `journeys-offline.sh`).
