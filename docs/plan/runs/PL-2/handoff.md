# Handoff — PL-2 · Staging environment end to end        attempt 1 · plan/pl-2 · HEAD in the result block

**Outcome claimed.** A free-plan staging stack exists and is proven: a CI workflow applies the migrations and deploys the Edge Functions to the staging Supabase project and records the migration version; a staging Android build (own application id `com.fitlog.app.staging`) signed in, logged a workout and a meal, and the rows are in staging; a scan of the built bundle finds no service-role or secret key; and Sentry received an app test event and a server test event (acknowledged by the sender; see box 3 for what could not be read back).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A CI run deploys `main` to staging and records the migration version (run linked) | **yes, with one stated limit** | Run https://github.com/Haneef-Shaik/fitness_app/actions/runs/50656247919 (success). Recorded version `20261221090000`, 49 of 49 applied, artifact copied to `docs/evidence/PL-2/hosted-run-deploy-record.json`, narrative in `docs/evidence/PL-2/hosted-run.md`. **The limit:** that run was triggered by a push to a throwaway branch `plan/pl-2-proof` (= `plan/pl-2` plus a branch-trigger commit), because the workflow only triggers on `main` and by hand. It deployed `plan/pl-2` content, not `main`. The same workflow runs on `main` the first time `supabase/**`, `scripts/staging/**` or the workflow file changes there (so at the integration of this goal). The proof branch is deleted from the remote. Two earlier proof runs (50655569412, 50656070603) failed at the scan step on supabase-js false positives, fixed since. After the review round the workflow gained `if: github.ref == 'refs/heads/main'` and the `staging` environment only admits `main`, so it can no longer be re-run from a branch; the post-review workflow text is guard-tested, not re-run hosted. |
| A staging Android build signs in, logs a workout and a meal, and the rows appear in staging (evidence in `docs/evidence/PL-2/`) | yes | `phone-run.md` and four screenshots. Release APK `com.fitlog.app.staging` on the Android test phone, signed in as `STAGING TEST ACCOUNT (PL-2)` (`.invalid` address), custom exercise, set 5 kg x 3, workout finished, quick-add breakfast 400 kcal. `node scripts/staging/test-user.mjs rows` read from staging: `{"completed_sessions":1,"sets":1,"meal_items":1}`. |
| A scan of the built bundle finds no service-role key, and error monitoring received one app and one server test event | yes, with one stated limit | Scan: `bundle-scan.md`. Three staging APKs (1271 files each) and the hosted export pass; a fake `sb_secret_` key and a fake `service_role` JWT planted in the real `index.android.bundle` each make it fail (exit 1), the clean copy passes. Events: `monitoring.md`. Server: three deliveries with event ids, each `delivered: true` (`2c2f7f9d...`, `43a854a4...`, `957057e2...`). App: the test-event APK's logcat shows `Captured error event` and `Envelope sent successfully` (release `com.fitlog.app.staging@0.1.0+1`, environment `staging`). **The limit:** the only Sentry token in `.env.ops` (`SENTRY_AUTH_TOKEN`) is `org:ci` scope, so every event-read call returns 403; the events cannot be read back from here. The evidence is the sender's acknowledgement plus the server event ids; confirming the two issues in the `fitlog-app` and `fitlog-server` Sentry projects is a look at a web page. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| PD-01 (reproducible startup, builds, migrations, seeds and env examples; needs QA-1, PL-2, QA-12, QA-5) | staging deploy from CI and from the Mac, a local release build, 20 Dec 2026 | PL-2's part holds: migrations apply from empty to 49 of 49 on a fresh hosted project; `apps/mobile/.env.example` lists every `EXPO_PUBLIC_*` name the app reads (new test); a reproducible APK build script | `hosted-run.md`, `scripts/ci/env-example.test.mjs` | no, other needs are open |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Whole check | `pnpm check` (last run after the review-round commit `ec235b70`) | exit 0 (coverage ratchet, touched-format, typecheck, lint, jest 5,19x tests, node tests, `plan:build --check`) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | "Exported: .expo/export-native", exit 0, run again after the last app change |
| Backend, offline part | `node --test scripts/backend/*.test.mjs`, `check-sql-sources.mjs`, `check-auth-config.mjs`, `backend-ci.mjs lint` | 241 tests pass; 49 migrations unchanged, 0 new; auth config ok; db lint clean |
| Backend, database part | `verify*.mjs` against a stack | **not run**: they write to the shared 55321 stack and this goal changes no SQL (no migration, no policy). `verify-photos` needs the Edge runtime (Docker cannot run it on this Mac) and the only function change is a failure-reporting wrapper in `personal-image-url-v1`. |
| Own tests | `node --test scripts/staging/*.test.mjs scripts/ci/*.test.mjs scripts/backend/server-monitoring.test.mjs`; `jest src/lib/__tests__/monitoring.test.ts` | 68 + 131 + 8 pass; monitoring.ts 100% lines |
| Staging APK | `scripts/staging/build-apk.mjs`, then `scan-staging-bundle.mjs` and `scan-bundle.mjs` on the APK | plain APK rebuilt at `ec235b70` (sha256 `9fd0dde8...e151`): both scans pass; smoke launch on the phone opens signed in |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| OW-3 | Supabase staging project, Sentry org and projects, Expo account exist; env files hold the values | yes, used by name only; the `SENTRY_AUTH_TOKEN` is `org:ci` only (why events cannot be read back) |
| PL-1 | `workflow-guard.mjs` admits only reviewed workflows | yes; extended with one optional workflow (see requests) |
| QA-12 / G13.test | test phone numbers and fixed code live in `supabase/config.toml` only | held; none were set on staging (`check-auth-config.mjs` ok) |

## Mutation checks
`docs/evidence/PL-2/mutations.md`: scan, deploy, auth settings, staging keys, workflow guard, CI secrets, app and server monitoring, APK build, test user, plus the review round (R1 to R7). Mutants that first survived and got a test: M2 (spaced-payload JWT), V6 (throwing flush), M4d/M4e (the `sb_secret_` literal in supabase-js and the Hermes string table running it into the next string).

## Review findings left open
Code review: no critical or high. Fixed: workflow only for `main` and the environment restricted to `main` (M1), URLs, emails, ids and tokens redacted in messages on both sides (M2), a retry label for the test account (M3), a breadcrumb scrubber before the native sync (M4), server environment defaults to `unknown` (L1), monitor built once per isolate (L3), no hard-coded checkout path in `ci-secrets.mjs` (L4). Left: **L2** (an unreadable or incomplete `--env-file` ends in an unhandled-rejection stack instead of the one-line message in four CLI mains; the scripts still fail, nothing leaks the value).

Security review (privacy override text supplied; the diff touches no staff, member-data, consent or RLS path): **H1** fixed (`beforeBreadcrumb`). One part is unverified: whether a native crash event carries other native context (installation id) is not provable without a native test crash on the staging APK; no name or address is set by the app. **H2 left open, needs the owner's decision, see "Decisions forced"**: the operator's personal Supabase token works on every project of that account, so the only lock between the staging scripts and production is the project-name check (`fitness_log_staging`) plus the ref check. I narrowed what the token can reach inside the scripts (the CLI child now gets only the named values; test) but not what the token is. M3 fixed (Sentry SDK pinned to `@sentry/deno@8.55.2`; re-deployed and re-delivered an event). Left: L1 (`verify_jwt = true` is the default and nothing sets it false; a config entry with a test would pin it), L2 (the scan and auth-settings steps get `SUPABASE_STAGING_DB_PASSWORD` they do not need), L3 (public build values are not shape-checked in CI, only in the local build script), L4 (as H1).

TDD audit: test-first was **partly** followed. The tests landed in the same commits as the code, not before (only the env-example test went first); the evidence of failing first is the mutation tables. Fixed from it: `monitoring-check.mjs` guards (all branches), env filter of the build, four more workflow mutants, the exact 200-character cut. Left (low or medium, all untested branches, no bug found by probing): `main()` functions of deploy, auth-settings, test-user, scan-staging-bundle and `build()` in build-apk (coverage of those files 53% to 80%, the logic functions are covered); the Edge handler `monitoring-check-v1` (405/401/503) has no Deno-run test; `personal-image-url-v1`'s new catch wiring; the full body of the auth-settings PATCH is partly asserted; the `.apk` branch of `scan-privileged.mjs` (it fails closed) and the symlink skip; `test-user` error branches; empty-value copy in `ci-secrets`.

## Left undone, and why
- **Email templates on staging**: the free plan with the built-in sender answers 400 to a template change. `auth-settings.mjs --with-templates` is ready for when custom SMTP exists (PL-3 / OW-3.later). Redirect URLs, password rule, OTP length and expiry, auto-confirm off and anonymous off are applied and re-read.
- **Phone login and the fixed test code on staging**: not set (belongs to G13.test, and staging sign-in is by password).
- **Events read back from Sentry**: impossible with the token held (above).
- **A hosted run on `main`**: happens at integration (above).
- **Seeding**: the exercise library and food catalogue are empty on staging ("No exercises yet"); the workout used a custom exercise.
- **Rotating the staging test account's password**: an earlier debug print on my side showed part of it in my own session log; it is a `.invalid` staging account with no data of value. Re-run `test-user.mjs create` (new label per minute) for a fresh one.
- **The run-goal skill's "supabase start" step** was replaced by the task's rule (never start a stack from this worktree: it shares the 55321 project id).

## Found for other goals
- **Sentry source-map upload and a token with event-read scope** (OW-3 follow-up): the app builds with `SENTRY_DISABLE_AUTO_UPLOAD=true`; stack traces from release builds are not symbolicated yet.
- **Seed the staging exercise library and food catalogue** (G14 data) so the staging app is usable for a real demo.
- **Production monitoring**: `initMonitoring` is ready for a production DSN; the production deploy workflow and `SENTRY_ENVIRONMENT=production` are PL-3 work.
- The shipped Hindi strings for the staging screens were not touched (coordinator said Hindi waits until the app is ready).

## Requests for other lanes' files
- `scripts/ci/workflow-guard.mjs` and `scripts/ci/ci-guard.test.mjs` (PL-1 lane): small edits to admit the one optional staging workflow and to pin the new "DONE" line. Please keep them in the merge.
- `apps/mobile/src/features/training/logger/__tests__/metro-cache-key.test.ts` (SC lane): three new monitoring flags in the cache-key list, because `metro.config.js` now keys the cache on them.
- `docs/architecture/004-minimum-os-and-native-versions.md` (DS-5): the generated native-versions block gained one row (`@sentry/react-native` 7.11.0); iOS and Android floors unchanged. Regenerate with `node apps/mobile/scripts/native-versions.cjs`.
- `apps/mobile/package.json` and `pnpm-lock.yaml`: `@sentry/react-native@~7.11.0` (matches Expo SDK 57).
- `supabase/functions/personal-image-url-v1/index.ts` (G-photos lane): reports unexpected failures to the monitor; response unchanged.
- The QA lane's APK build script is not reused (it builds `com.fitlog.app`; this one builds `com.fitlog.app.staging` pointed at staging).

## Decisions forced (for the tracker decision log)
- **A dedicated Supabase token for staging (H2).** The operator token in `.env.ops` is a personal access token that sees production. Recommended default: create a second Supabase organisation or account that holds only staging and use its token for the CI secret; until then the name-and-ref check is the lock. Not done here (a new account is outside the owner's scope).
- Staging deploys are limited to `main` (workflow `if` plus the environment's branch policy), at the price of no hosted re-run from a branch.
- Staging builds carry the event scrubber that drops request/console breadcrumbs and redacts URLs, emails, ids and tokens; a debugging session may want more context and would have to change `scrubEvent` on purpose.
- Server monitoring environment defaults to `unknown`, not `staging`; the deploy sets `SENTRY_ENVIRONMENT=staging`.

## Traps hit
- `sb_secret_` appears as a literal in supabase-js; in a Hermes bundle the string table runs it into the next string, so a bare prefix or a short tail check is a false positive. The scan matches the issued shape (22 + `_` + 8 characters) and the real keys by value.
- `pnpm exec` swallows `--env-file`; call `node_modules/.bin/supabase`.
- `supabase migration list -o json` printed a table in this environment; the parser reads both.
- zsh treats `$VAR:refs` as a `:r` modifier; write `"${C}:refs/..."`.
- `unzip` stops on an Android APK with names that differ only by case (macOS); use `unzip -o` with stdin closed, or the scan's own extraction.
- Typing on the phone: tapping a field under the keyboard types into the wrong field; clear, type, Tab. A Gboard translate dialog can pop up under the keyboard; Back closes it.
- Hosted run rule: the workflow only triggers on `main`, so a hosted proof of a goal branch needs a throwaway branch with a trigger commit, deleted afterwards.
