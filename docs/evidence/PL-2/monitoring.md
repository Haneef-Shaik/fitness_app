# PL-2 box 3 (second half): error monitoring got one app and one server test event

Sentry org `fitlog-m6`, projects `fitlog-app` and `fitlog-server` (free plan).

The operator token (`SENTRY_AUTH_TOKEN`) has the `org:ci` scope only, so every event-read endpoint answers 403
(`monitoring-check.mjs find` says so). The events cannot be read back through the API from here; the evidence is the
sender-side acknowledgement. The owner can confirm both in the two Sentry projects (issue titles below).

## Server (Edge Function `monitoring-check-v1`, deployed to staging, environment `staging`)

`node scripts/staging/monitoring-check.mjs server --env-file <.env.ops>` invokes the deployed function with the service
role bearer (the function refuses anything else). It sends the message `FitLog staging monitoring check (server)`,
flushes, and returns the event id and whether the flush delivered:

| Call | event id | delivered |
|---|---|---|
| 1 | `2c2f7f9d9f20417889156134e0f8665a` | true |
| 2 | `43a854a4ea1c482db30f155ec236bd61` | true |
| 3 | `957057e267ae45c0a0f9b7f5224b4ff0` | true (after the review round: redeployed with the SDK pinned to `@sentry/deno@8.55.2`) |

## App (staging APK built with `--test-event`, run on the Android phone, `com.fitlog.app.staging`)

The test-event build sets `debug: true` in the SDK, so logcat shows the send. Excerpt (DSN and device id removed),
2026-12-20 23:13, release `com.fitlog.app.staging@0.1.0+1`, environment `staging`:

```
12-20 23:13:27.977 I/ReactNativeJS( 2685): 'Sentry Logger [log]:', 'Captured error event `FitLog staging monitoring check (app)`'
12-20 23:13:27.998 I/RNSentry( 2685): Starting with DSN: '<DSN>'
12-20 23:13:28.002 I/Sentry  ( 2685): Initializing SDK with DSN: '<DSN>'
12-20 23:13:28.020 D/Sentry  ( 2685): 		"release": "com.fitlog.app.staging@0.1.0+1",
12-20 23:13:28.026 D/Sentry  ( 2685): 		"release": "com.fitlog.app.staging@0.1.0+1",
12-20 23:13:28.248 D/Sentry  ( 2685): Envelope sent successfully.
12-20 23:13:28.250 D/Sentry  ( 2685): 		"release": "com.fitlog.app.staging@0.1.0+1",
12-20 23:13:28.423 D/Sentry  ( 2685): Envelope sent successfully.
12-20 23:13:28.581 D/Sentry  ( 2685): Envelope sent successfully.
12-20 23:13:28.583 D/Sentry  ( 2685): 		"release": "com.fitlog.app.staging@0.1.0+1",
12-20 23:13:28.815 D/Sentry  ( 2685): Envelope sent successfully.
```

Events carry no user, request, extra or device name (`scrubEvent`, 11 unit tests, 100% lines); `sendDefaultPii` is
false and tracing is off.
