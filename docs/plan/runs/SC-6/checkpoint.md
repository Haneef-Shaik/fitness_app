# SC-6 checkpoint · attempt 1 · plan/sc-6-settings-privacy-account

Base: `main` 68b9fbeb (fast-forwarded from the stale worktree base 9dcabc0e before any work).

## Scope decisions (made before any screen code)

- **K-08 AI permission has no write path.** No public RPC appends a `consent_events` row from settings, and
  `notice_versions` has no `ai_processing` notice. AI-3 and G15.api (S6) are Blocked. So K-08 reads the latest
  `ai_processing` event (RLS lets the member select it), shows Off by default (PRD 5.2) and states that manual food
  entry needs no AI. No toggle that does nothing, no allowance numbers (G15.api's quota). K-08a (withdraw) is not built:
  nothing can be withdrawn while nothing can be granted. Requests in the handoff: an RPC plus an AI notice version.
- **K-06 keeps only rows the backend persists:** `notifications.workoutReminders`, `restTimer`, `gymUpdates`,
  `reminderDays`, `reminderTime`. Meal reminders, weigh-in, new records and quiet hours have no backend and PRD 19.3
  forbids fake reminders: dropped, listed as Figma differences.
- **K-03 / K-04:** "Week starts on", warm-ups in volume, weight rounding and keep-screen-on have no preference key:
  dropped, listed as differences. K-04 keeps RPE/RIR (loggerFields), default rest (restSeconds), rest timer
  notification, sound and haptics.
- **K-10 support rows:** no support channel exists (MB-7 left it to PL-9/owner). No WhatsApp number, email or store
  link is invented. K-10 shows version, terms, privacy (notice versions) and licences.
- **Inbox (B-04)** belongs to the Today family (S4): request. The export routes (`/account-exports`,
  `/account-export/[id]`) are built here because box 2 needs them.
- **Copy** goes in `lib/i18n/settings-copy.ts` (en + hi), spread into `en.ts`/`hi.ts` (one line each, S4 shared).
- **Routes:** personal routes added to `shell/routes.ts` (S3 file; precedent SC-4, MB-6).
- **Notifier adapter** in `features/settings/`, lists only `workout_reminder` items (MB-7 L9).

## Steps

1. [x] Scope checks and checkpoint (this file)
2. [x] Copy file
3. [x] Settings API wrappers (parse with domain schemas)
4. [x] Screens test-first: K-01 hub, K-02, K-03, K-04, K-06, K-07 + exports, K-07b, K-08, K-10 + licences
5. [x] expo-notifications adapter, permission primer, reminder sync call sites
6. [x] Licences data + test against package.json fonts and CT-1 sources
7. [ ] pnpm check, expo export
8. [ ] Replay (fitlog_sc6_replay, 593xx), APK, own AVD, journeys (export, deletion, a11y conditions)
9. [ ] P1–P5/P3b, reviewers
10. [ ] Handoff

## Next step

Step 7: `pnpm check` and the native export, then the replay, APK and journeys.

## Surprises

- Adding expo-notifications (and its expo-application dependency) drifts architecture record 004's generated native table; regenerated with `node apps/mobile/scripts/native-versions.cjs` (no floor change).
- The logger does not read `restSeconds`, `loggerFields`, `sound` or `haptics` yet: K-04 saves them for real, but their effect in the logger is SC-1/S4's (request).
- No expo-notifications config plugin: its library manifest already declares POST_NOTIFICATIONS, and the plugin's iOS side adds a push entitlement, which local reminders do not need.
