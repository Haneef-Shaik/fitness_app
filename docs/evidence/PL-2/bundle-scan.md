# PL-2 box 3 (first half): the bundle scan finds no service-role key

Tool: `node scripts/staging/scan-staging-bundle.mjs <apk or export dir> --env-file <.env.ops>`. It fetches the staging
project's secret key and service-role key into memory (after the staging-target check) and looks for them by value, with
the access token and database password, besides the shape checks (an issued `sb_secret_` key, a JWT whose decoded role is
`service_role`, and their base64 forms, in latin1 and UTF-16). It prints file names and kinds only.

## Built staging APKs (20 Dec 2026, local release build of `plan/pl-2`)

| APK | sha256 | Result |
|---|---|---|
| `com.fitlog.app.staging`, arm64-v8a, no test event | `fa07b0eb755b400079fc6122f722299c7d00958aa2a8c5f8dd6844d3dfd9296a` | `privileged-key scan ok: 1271 file(s) ... none of 4 named operator value(s)`, exit 0 |
| same, with the monitoring test event | `30dff6892b0e39a09aa2fda77632c0740d597886ff9073fb4b3a9034370fceef` | the same line, 1271 files, exit 0 |

The plain APK was built from commit `3a07d056`, the test-event APK from `ef76e811` (before the scanner's key-shape fix; both were scanned with the fixed scanner).

After the review round the plain APK was rebuilt from commit `ec235b70` (sha256
`9fd0dde8e958e5efc354a042bbda7fc83f85c1718f0b0e454983b8e85429e151`): the same scan line (1271 files, exit 0), the
test-number scan passed, and a smoke launch on the phone opened straight to the signed-in Today screen (the session survived
the in-place update). The earlier APKs above carried the logged workout and meal.

`scripts/backend/scan-bundle.mjs` (the test-number and test-code scan) also passed on both. The package name read with
`aapt2` is `com.fitlog.app.staging`.

## Planted-key mutation on the real bundle

The plain APK was extracted and a fake value appended to `assets/index.android.bundle`. Output, verbatim:

```
== clean
privileged-key scan ok: 1271 file(s) in clean, no secret key, no service-role token, and none of 4 named operator value(s)
exit 0
== with-key         (fake sb_secret_ key in the issued shape)
privileged-key scan failed:
  assets/index.android.bundle holds a secret key
exit 1
== with-jwt         (fake JWT whose payload says role service_role)
privileged-key scan failed:
  assets/index.android.bundle holds a service-role token
exit 1
```

The scan reads the supabase-js string table (it holds the literal `sb_secret_`) and passes, so the check is not a bare
prefix match (see `mutations.md`, M4d and M4e).

## Hosted run

The same scan is step 9 of the staging-deploy workflow on the exported Android bundle (run in `hosted-run.md`).
