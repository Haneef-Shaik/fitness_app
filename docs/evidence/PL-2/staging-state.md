# PL-2: what the staging project holds (read-only queries, 20 Dec 2026)

- Migrations: 49 applied, newest `20261221090000` (= the newest file in `supabase/migrations`).
- Storage: bucket `personal-images` private (`public=false`), 5 MB limit, image/jpeg, image/png, image/heic.
- RLS: on for 49 of 49 public tables.
- Edge Functions deployed: `personal-image-url-v1`, `monitoring-check-v1`. Secrets set: `SENTRY_DSN_SERVER`, `SENTRY_ENVIRONMENT`.
- Auth settings (applied by `scripts/staging/auth-settings.mjs`, re-read as "already as reviewed"): site URL and redirect list
  are the app scheme, password minimum 12, email OTP 6 digits with expiry, auto-confirm off, anonymous sign-in off, refresh
  token rotation on. Not set: SMS or test numbers (G13.test), SMTP, and the email templates (the free plan with the
  built-in sender answers 400 to a template change; they wait for custom SMTP).
- The exercise library and food catalogue are empty on staging (the app says "No exercises yet"); seed data is another goal.
