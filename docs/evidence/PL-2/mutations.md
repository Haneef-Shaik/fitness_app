# PL-2 mutation checks

Each guard was broken on purpose, the named test failed, and the file was restored (the last line of each run is green).
Method: `sed` on the guard in `scripts/staging/scan-privileged.mjs`, then `node --test scripts/staging/scan-privileged.test.mjs`, then the file restored from a copy.

## Privileged-key bundle scan (`scripts/staging/scan-privileged.mjs`)

| # | Mutation | Failing test(s) |
|---|----------|-----------------|
| M1 | the base64 claim-fragment search replaced by `false` | `not ok 8 - positive control: the service-role claim is caught even when the token is cut up (payload fragment, all three base64 alignments)` |
| M2 | the decoded `role === 'service_role'` comparison replaced by `false` | `not ok 8 - positive control: a service-role token whose payload is spaced differently is caught by decoding it` (first run survived: the claim search also caught a compact token, so the spaced-payload test was added) |
| M3 | UTF-16 views removed | `not ok 4 - ... a service-role token as UTF-16 (Hermes strings) is caught`, `not ok 6 - ... a secret key as UTF-16 is caught`, `not ok 10 - ... a known operator value is caught by value` |
| M4 | the secret-key check replaced by `false` (second version, after the hosted run, below) | `not ok 6`, `7` (secret key positive controls), `not ok 14 - main: clean exports exit 0, a planted key exits 1 ...` and `not ok 1 - the bare sb_secret_ prefix passes ...` |
| M4c | the secret-key pattern loosened to the bare prefix | `not ok 1 - the bare sb_secret_ prefix passes: supabase-js holds it in its own refusal of a secret key, so it is in every bundle` |

The first hosted run (50655569412) failed its scan step with `index...hbc holds a secret key`: supabase-js keeps the literal `sb_secret_` in the code that refuses a secret key, so a bare-prefix check flags every bundle. A 16-character tail was still not enough: on the real staging APK the Hermes string table ran `sb_secret_` into the next identifier (`sb_secret__unsafe_action__...`). The scan now needs the issued shape (22 letters or digits, an underscore, 8 more; read off the staging project's own key), and both the bare prefix and that adjacent string are test cases that must pass. The project's real key is also looked for by value (`scan-staging-bundle.mjs`), whatever shape later keys take. M4d (the pattern replaced by `false`) fails `not ok 1`, `6`, `7`, `14`; M4e (the pattern loosened to 16 or more of `[A-Za-z0-9_-]`) fails `not ok 1 - the bare sb_secret_ prefix passes ...`.
| M5 | any token flagged, whatever its role | `not ok 2 - a clean bundle passes: a publishable key, an anon token and ordinary text are allowed` |
| M6 | the known-operator-value check disabled | `not ok 10 - ... a known operator value is caught by value`, `not ok 14 - main: --known-env ...` |

## Staging deploy script (`scripts/staging/deploy.mjs`)

Method as above, with `node --test scripts/staging/deploy.test.mjs`.

| # | Mutation | Failing test(s) |
|---|----------|-----------------|
| D1 | the project-name check (`fitness_log_staging`) disabled | `not ok 7 - GUARD: a target that is not the staging project runs nothing` |
| D2 | the production-ref comparison replaced by `false` | `not ok 2 - targetProblems: ...`, `not ok 7 - GUARD: a target that is not the staging project runs nothing` |
| D3 | the "newest migration is applied" check disabled | `not ok 9 - GUARD: the deploy fails when the newest migration is not applied afterwards` |
| D4 | the access token added to a command line | `not ok 4 - no secret is ever in a command line, a record or the output ...` |
| D5 | the `db push --dry-run` step removed | `not ok 3 - a deploy runs the steps in order ...`, `not ok 8 - a failing dry run stops before the real push` |
| D6 | `--include-seed` added to the push | `not ok 11 - the seed is never pushed and function JWT checks are never turned off` |
| D7 | the error scrubber replaced by an identity function | `not ok 10 - a command that fails is named, with its stderr and without any secret` |

## Staging auth settings (`scripts/staging/auth-settings.mjs`)

Method as above, with `node --test scripts/staging/auth-settings.test.mjs`.

| # | Mutation | Failing test(s) |
|---|----------|-----------------|
| A1 | the forbidden-key refusal disabled | `not ok 9 - GUARD: a body holding a forbidden key is refused before any request` |
| A2 | the staging-target check replaced by the bare ref | `not ok 6 - apply sends one PATCH ...`, `not ok 8 - GUARD: a project that is not the staging project gets no request but the name lookup` |
| A3 | `http://localhost:8081/auth/callback` added to the redirect list | `not ok 1 - the body holds the reviewed keys with the repo values ...`, `not ok 4 - the body never carries a test number, a provider secret or an SMTP value` |
| A4 | the dry-run return removed | `not ok 7 - dry run sends no PATCH` |
| A5 | the password length hard-coded to 6 instead of config.toml's | `not ok 1`, `not ok 2 - the password rule follows config.toml, so the two cannot drift`, `not ok 5` |
| A6 | the template-must-carry-the-code check disabled | `not ok 3 - a template without the code placeholder is refused ...` |

## Staging key lookup for the bundle scan (`scripts/staging/scan-staging-bundle.mjs`)

Method as above, with `node --test scripts/staging/staging-keys.test.mjs`.

| # | Mutation | Failing test(s) |
|---|----------|-----------------|
| S1 | only `service_role` kept (the secret key dropped from the fetched keys) | `not ok 1 - privilegedKeys returns the secret and service-role keys ...`, `not ok 6 - a clean bundle passes, and the operator access token ...` |
| S2 | only the secret key kept (the legacy service-role key dropped) | `not ok 1`, `not ok 5 - positive control: the legacy service-role key is caught by value ...`, `not ok 6` |
| S3 | the operator access token and database password not looked for | `not ok 6 - a clean bundle passes, and the operator access token and database password are looked for too` |
| S4 | "no privileged key reported" refusal removed | `not ok 3 - a project with no secret key at all is refused ...` |
| S5 | the staging-target check replaced by the bare ref | `not ok 1`, `not ok 2 - GUARD: keys are not fetched for a project that is not the staging project` |

## Staging deploy workflow guard (`scripts/ci/staging-workflow.mjs`, wired into `scripts/ci/workflow-guard.mjs`)

`node --test scripts/ci/staging-workflow.test.mjs` holds 37 mutants of the reviewed workflow (a pull_request trigger, write permissions, a secret at job level, a secret handed to the install step or to an action, an unreviewed secret, `toJSON(secrets)`, a production name, an unpinned action, and so on), each refused with a named message. The guard itself was broken on purpose:

| # | Mutation of the guard | Failing test(s) |
|---|-----------------------|-----------------|
| W1 | the "a step with a secret runs only a reviewed script" check disabled | `not ok 24 - mutant: a secret in the install step is refused`, `not ok 25 - ... a secret step running another command ...`, `not ok 26 - ... a secret step running inline script ...` |
| W2 | the production-name ban disabled | `not ok 30 - mutant: production named in a step is refused`, `not ok 31 - mutant: a production secret is refused` |
| W3 | the `environment: staging` check disabled | `not ok 15 - mutant: another environment is refused` |
| W4 | the job-level `env` exactness check disabled | `not ok 20 - mutant: a secret at job level is refused` |

## CI value copy (`scripts/staging/ci-secrets.mjs`)

| # | Mutation | Failing test(s) |
|---|----------|-----------------|
| C1 | `--env staging` dropped (values would go to repository level) | `not ok 2 - each value goes to the staging environment on stdin, and no value is on a command line` |
| C2 | a value added to the command line (`--body`) | `not ok 2 - each value goes to the staging environment on stdin, ...` |
| C3 | a production secret added to the sources | `not ok 1 - the sources cover exactly the names the workflow guard allows ...`, `not ok 2` |

## App monitoring (`apps/mobile/src/lib/monitoring.ts`)

Method: `sed` on the guard, `pnpm exec jest src/lib/__tests__/monitoring.test.ts` in `apps/mobile`, file restored.

| # | Mutation | Failing test |
|---|----------|--------------|
| N1 | `user` no longer dropped | `drops the member, the request, extras and the device name, and keeps the error` |
| N2 | `sendDefaultPii: true` | `starts the SDK with no default PII, no tracing, the scrubber and the environment` |
| N3 | any https address accepted as a DSN | `refuses a DSN that is not an https Sentry address, so a typo cannot send events elsewhere` |
| N4 | the test event always sent | `starts the SDK with no default PII, ...` (messages must stay empty) |
| N5 | `xhr` and `fetch` breadcrumbs kept | `keeps only the kind and the time of breadcrumbs, drops network and console ones, and strips their data` |
| N6 | messages not truncated | `truncates a long message so a server error cannot carry rows of data` |
| N7 | the device name kept | `drops the member, the request, extras and the device name, and keeps the error` |
| N8 | (metro.config.js) `sentry:` removed from the cache key | `the Metro cache key and EXPO_PUBLIC_SENTRY_DSN differs between a benchmark build and a normal one` |

## Server monitoring (`supabase/functions/_shared/monitoring.ts`)

Method: `sed` on the guard, `node --test scripts/backend/server-monitoring.test.mjs`, file restored.

| # | Mutation | Failing test |
|---|----------|--------------|
| V1 | the request no longer dropped from an event | `scrubServerEvent drops the request, the user, headers, extras and the server name, ...` |
| V2 | the service-role check replaced by `true` | `isServiceRoleBearer accepts only a token whose payload names the service role` |
| V3 | `sendDefaultPii: true` | `the SDK starts once with no default PII and no tracing, and the scrubber` |
| V4 | any DSN accepted | `without a DSN, or with one that is not an https Sentry address, nothing is loaded or sent` |
| V5 | no flush before answering | `check sends one test message and waits for it to leave before answering` |
| V6 | a failure while sending allowed to escape (catch removed) | `a monitoring failure never reaches the function that reported` (first run survived: only a failing SDK load was tested, so a throwing flush was added) |

## Staging APK builder (`scripts/staging/build-apk.mjs`)

Method: `sed` on the guard, `node --test scripts/staging/build-apk.test.mjs`, file restored.

| # | Mutation | Failing test |
|---|----------|--------------|
| B1 | the caller's `EXPO_PUBLIC_` values kept | `stagingBuildEnv keeps no EXPO_PUBLIC value of the caller, ...` |
| B2 | operator credentials kept in the build environment | `stagingBuildEnv keeps no EXPO_PUBLIC value of the caller, ...` |
| B3 | the https check removed | `GUARD: a local, plain-http, secret-key or malformed value is refused` |
| B4 | the publishable-key check removed | `GUARD: a local, plain-http, secret-key or malformed value is refused` |
| B5 | the real application id left in place | `patchGradle sets the staging id and a cold Metro cache, once, ...` |

## Staging test account (`scripts/staging/test-user.mjs`)

Method: `sed` on the guard, `node --test scripts/staging/test-user.test.mjs`, file restored.

| # | Mutation | Failing test |
|---|----------|--------------|
| T1 | `email_confirm: false` | `createTestUser confirms the account through the admin API, ...` |
| T2 | credentials file mode 0644 | `createTestUser confirms the account ... keeps the password in a 0600 file` |
| T3 | the uuid check on the row query removed | `rowCountsSql counts only the one owner, by a validated uuid, and only reads` |
| T4 | the staging-target check replaced by the bare ref | `GUARD: nothing is sent to a project that is not the staging project` |
| T5 | the password printed in the result line | `createTestUser confirms the account ...` (the password must not appear in the output) |

## Review round (code, security and test reviews of the diff)

Tests were added for what the three reviewers found, each shown red first or killed by a mutant:

| # | Change | Test | Mutant | Result |
|---|---|---|---|---|
| R1 | the workflow job runs only on `refs/heads/main` (a dispatch from another branch would get the staging secrets); the `staging` environment also allows only `main` | `staging-workflow.test.mjs` two mutants (job `if` removed, `!=` main) | red before the guard and workflow edit | killed |
| R2 | app `beforeBreadcrumb` (the scrub that reaches the native crash report) | `monitoring.test.ts`: request and console crumbs dropped, others keep kind and time; `init` receives the scrubber | red before the edit | killed |
| R3 | messages lose URLs, emails, ids and tokens before the cut (app and server) | `monitoring.test.ts`, `server-monitoring.test.mjs` | red before the edit | killed |
| R4 | `spawnExec` hands the CLI only PATH/HOME/TMPDIR/LANG and what the caller names | `deploy.test.mjs` | spread of `process.env` put back | killed |
| R5 | `monitoring-check.mjs` guards: staging-target refusal before any key read, no service-role key, failed key read, no event id, `delivered` only when true, 403 message | `monitoring-check.test.mjs` | tests only (the code was already correct) | pass; guard test refuses a production-named project |
| R6 | build environment drops SENTRY_AUTH, EXPO_TOKEN, AI_ and SMTP_ values | `build-apk.test.mjs` | tests only | pass |
| R7 | extra workflow-guard mutants: `github.token`, an expression in an env value, a macOS runner, a zero timeout | `staging-workflow.test.mjs` | tests only | killed |
