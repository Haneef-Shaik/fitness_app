# PL-2 checkpoint (attempt 1, branch plan/pl-2)

Updated 20 Dec 2026. Resume from "Next".

## Done and committed

1. `.env.example` lists every `EXPO_PUBLIC_*` name the app reads (`scripts/ci/env-example.test.mjs`).
2. Privileged-key bundle scan: `scripts/staging/scan-privileged.mjs` (+ `scan-staging-bundle.mjs`, which also looks for the staging project's own keys by value). Mutation notes: `docs/evidence/PL-2/mutations.md`.
3. Staging deploy script `scripts/staging/deploy.mjs` (ref guard + project-name guard). RUN against staging from the Mac: 49 of 49 migrations applied, function `personal-image-url-v1` deployed. The private bucket `personal-images` (public=false) comes from migrations; RLS is on for all 49 public tables.
4. Staging auth settings `scripts/staging/auth-settings.mjs`, applied: site_url and redirect list (app scheme only), password length 12, email code length 6. Email TEMPLATES cannot be set on a free-plan project with the built-in sender (API 400), so they wait for custom SMTP (PL-3 / OW-3.later).
5. Workflow `.github/workflows/staging-deploy.yml` and its guard `scripts/ci/staging-workflow.mjs` (wired into `workflow-guard.mjs`); the GitHub `staging` environment exists with 4 secrets and 3 public variables (`scripts/staging/ci-secrets.mjs`).

6. Sentry in app and server. Server event sent from staging (delivered true, event id in `docs/evidence/PL-2/monitoring.md` once written). The Sentry token in .env.ops is org:ci only: events cannot be read back through the API (recorded). App event: from the staging APK built with `--test-event`.
7. Staging APK built locally (`scripts/staging/build-apk.mjs`, id com.fitlog.app.staging); bundle scan clean (APK scan: 1271 files). Test account created on staging (`scripts/staging/test-user.mjs`, credentials in ~/.fitlog/staging-test-account.env outside the repo).
8. Hosted proof branch `plan/pl-2-proof` (throwaway; plan/pl-2 + a branch trigger) pushed; first run deployed to staging in CI; scan step then fixed (bare `sb_secret_` is in supabase-js).

## Next (rewritten)

- Phone run (take /private/tmp/fitlog-phone.lock first): install the test-event APK, launch once (app event), then build and install the plain APK, sign in as the test account, log a workout and a meal, run `node scripts/staging/test-user.mjs rows --env-file <main>/.env.ops`.
- Record the green hosted run, write evidence files, reviews, `pnpm check`, native export, handoff. Delete the proof branch at the end.

## Old next list

- Sentry in the app (`@sentry/react-native`) and in the server function (`npm:@sentry/deno`), test events, confirm through the Sentry API.
- Staging APK (own app id, local gradle), scan it, then the phone (take the lock first): sign in, log a workout and a meal, verify rows.
- Hosted run for box 1: push a throwaway branch `plan/pl-2-proof` (= plan/pl-2 + a branch trigger) and link its run; delete the branch afterwards.
- Reviews, `pnpm check`, native export, handoff.

## Surprises

- `supabase migration list` prints a table or JSON depending on the environment; `deploy.mjs` reads both.
- Staging project is Postgres 17.12; all migrations replayed cleanly.

## Final (20 Dec 2026)

All three boxes met; reviews done and fixed (see handoff.md). Nothing left to resume. The remote proof branch is deleted; the phone lock is released and `stayon` restored.
