# PL-2 mutation checks

Each guard was broken on purpose, the named test failed, and the file was restored (the last line of each run is green).
Method: `sed` on the guard in `scripts/staging/scan-privileged.mjs`, then `node --test scripts/staging/scan-privileged.test.mjs`, then the file restored from a copy.

## Privileged-key bundle scan (`scripts/staging/scan-privileged.mjs`)

| # | Mutation | Failing test(s) |
|---|----------|-----------------|
| M1 | the base64 claim-fragment search replaced by `false` | `not ok 8 - positive control: the service-role claim is caught even when the token is cut up (payload fragment, all three base64 alignments)` |
| M2 | the decoded `role === 'service_role'` comparison replaced by `false` | `not ok 8 - positive control: a service-role token whose payload is spaced differently is caught by decoding it` (first run survived: the claim search also caught a compact token, so the spaced-payload test was added) |
| M3 | UTF-16 views removed | `not ok 4 - ... a service-role token as UTF-16 (Hermes strings) is caught`, `not ok 6 - ... a secret key as UTF-16 is caught`, `not ok 10 - ... a known operator value is caught by value` |
| M4 | the `sb_secret_` prefix check replaced by `false` | `not ok 5`, `6`, `7` (secret key positive controls) and `not ok 13 - main: clean exports exit 0, a planted key exits 1 ...` |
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
