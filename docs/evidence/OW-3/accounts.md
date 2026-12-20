# OW-3 · Platform accounts: tracker

**Status: DONE (20 Dec 2026).** Supabase staging and production (both Mumbai, free plan), the Expo project and Sentry exist and every row of the first table is ticked. The domain, email sender, AI key and Google sign-in were deferred by the owner on
16 Dec 2026 (D25) and belong to OW-3.later (second table). This file is the evidence for both cards.
**Never write a secret here.** Secrets go in your password manager and in the git-ignored env files below.

Decision D1 (hosting region): Mumbai, `ap-south-1` (the staging project was created there on 12 Dec 2026; production goes in the same region).
Account owner for every row: the owner (no personal email in this public repository).

## How to place values as you collect them

| File (git-ignored copy)                                   | Template                          | What goes in it                                                                                                                                                  |
| --------------------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/mobile/.env.staging`, `apps/mobile/.env.production` | `apps/mobile/.env.example`        | Public values the app bundle carries (Supabase URL and publishable key, Sentry DSN, EAS project id). Mirror them as EAS environment variables for hosted builds. |
| `apps/mobile/.env.local`                                  | `apps/mobile/.env.example`        | The local 55321 stack only, written by `pnpm backend:env`. Never hosted values: Expo reads this file in every local build.                                       |
| `supabase/functions/.env`                                 | `supabase/functions/.env.example` | Server secrets (AI key, SMTP, Google/Apple secrets, SMS/WhatsApp). Pushed with `pnpm exec supabase secrets set --env-file ... --project-ref <ref>`.              |
| `.env.ops`                                                | `.env.ops.example`                | Operator credentials (Supabase token, project refs, EAS and Sentry tokens, key-file paths). GitHub Actions secrets for CI.                                       |

Check progress any time: `node scripts/env/status.mjs` (prints names only, never values).

## OW-3 accounts

Mark each row when done. "Alert" = a spend alert is set; note the cap, no card numbers.

| #   | Account                                                                                                                                                                        | Owner                 | Region                | Created (date) | Spend alert (cap)         | Env names it fills                                                                                                                                          | Done |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- | --------------------- | -------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 1   | Supabase organisation: **staging** project `fitness_log_staging`                                                                                                               | Owner                 | ap-south-1 (Mumbai)   | 2026-12-12     | Free plan, no billing yet | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_ACCESS_TOKEN`, `SUPABASE_STAGING_PROJECT_REF`, `SUPABASE_STAGING_DB_PASSWORD` | [x]  |
| 1b  | Supabase: **production** project, separate from staging (own ref and password). App env values deferred by the owner until launch (16 Dec 2026)                                | Owner                 | ap-south-1 (Mumbai), confirmed 2026-12-20 | 2026-12-16     | Free plan, no billing yet | `SUPABASE_PRODUCTION_PROJECT_REF`, `SUPABASE_PRODUCTION_DB_PASSWORD` (production `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` later, PL-4)                        | [x]  |
| 4   | Sentry organisation `fitlog-m6`: projects `fitlog-app` (React Native) and `fitlog-server` (Deno, for the Supabase functions). The SDK is wired in by PL-2 (owner, 16 Dec 2026) | Owner                 | data region: US (D11) | 2026-12-16     | Free plan, no billing yet | `EXPO_PUBLIC_SENTRY_DSN`, `SENTRY_DSN_SERVER`, `SENTRY_ORG` (set); `SENTRY_AUTH_TOKEN` (for PL-2's source-map upload, still to create)                      | [x]  |
| 7   | Expo / EAS account and project `@itsmehaneef/fitlog` (id in `apps/mobile/app.config.ts`; `EXPO_TOKEN` is a robot on this account)                                              | Owner (`itsmehaneef`) | n/a                   | 2026-12-16     | Free plan, no billing yet | `EXPO_PUBLIC_EAS_PROJECT_ID`, `EXPO_TOKEN`                                                                                                                  | [x]  |

## OW-3.later accounts (deferred until the app is built, D25)

| #   | Account                                                                     | Owner | Region | Created (date) | Spend alert (cap) | Env names it fills                                                                                                                                        | Done |
| --- | --------------------------------------------------------------------------- | ----- | ------ | -------------- | ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| 2   | Domain and DNS                                                              |       | n/a    |                |                   | (none: used for email sending and links)                                                                                                                  | [ ]  |
| 3   | Transactional email (SMTP), verified sending domain (D12: Resend)           |       |        |                |                   | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM_ADDRESS`                                                                               | [ ]  |
| 5   | AI provider key (low staging cap)                                           |       |        |                |                   | `AI_PROVIDER_API_KEY`                                                                                                                                     | [ ]  |
| 6   | Google sign-in clients: web, Android, iOS (Google Cloud / Firebase project) |       |        |                |                   | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_CLIENT_ID`, `SUPABASE_AUTH_EXTERNAL_GOOGLE_SECRET` | [ ]  |

Also deferred by the owner on 16 Dec 2026 (D25), in their own cards, now On hold: store accounts and signing keys (OW-4) and the SMS and WhatsApp registrations (OW-5).

## Notes that will trip you up

- Two Expo accounts exist. FitLog uses `itsmehaneef`. A stray project `@its.haneef.shaik/its-haneef-shaik` was made by running `eas init` at the repo root; it is unused and can be deleted on expo.dev, with the root `app.json` it left behind.
- The Supabase access token in `.env.ops` reaches the staging project only, so tools cannot read production settings or keys with it. Paste the production publishable key into `apps/mobile/.env.production` yourself.
- Until OW-3.later, sign-in is Supabase only (D24): email or phone, by password or code. Supabase's built-in email sender delivers only to the organisation's own members' addresses, a few an hour. Phone codes work only for fixed test numbers (G13.test).
- The **Android** Google client is registered by package name (`com.fitlog.app`, provisional until D10) and the **SHA-1 of the signing key**. That key comes from OW-4, so finish the Android client after OW-4.
- Staging and production use separate keys everywhere. Never reuse a staging value in production.
- Sentry's data region (US or EU) cannot be changed after creation.
- The free Supabase plan allows two active projects and pauses a project after about a week without use; production will probably need a paid plan before launch (R-2).

## Done when (from the cards)

- OW-3: the first table lists every account with its owner and region and contains no secret, and each has a spend alert or is recorded as a free plan. Then `node scripts/plan/status.mjs set OW-3 done --who You`.
- OW-3.later: the second table is complete the same way. Then `node scripts/plan/status.mjs set OW-3.later done --who You`.
