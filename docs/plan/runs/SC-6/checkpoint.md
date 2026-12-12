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
7. [x] pnpm check (exit 0), expo export (exit 0)
8. [x] Replay, APK, own AVD, journeys: final run 81 PASS / 0 FAIL (earlier 73/6 run in earlier-runs/)
9. [x] P1–P5/P3b (all pass), reviewers; criticals/highs fixed
10. [x] Handoff (box 3 closed on the device in the resumed run; 4 of 4 boxes met)

## Attempt 2 (verdict on main: docs/plan/runs/SC-6/verdict-attempt1.md)

11. [x] Support references on every action failure, the unauthorized state (announced), and the K-01 row copy, all test-first (RED in red/attempt2-support-references.txt). Mutations: 54/54.
12. [x] Journeys: main actions at 200%, the TalkBack walk of K-02, K-06, K-07 and K-07b, and the near miss tapping the disabled button. Final run 117/0 on the APK from 98a41c13.
13. [x] pnpm check, expo export, handoff and audit notes updated. Replay and emulator stopped.

## Next step

None. All boxes met; handed back for verification. Done in the resumed run: J4 starts from a fresh launch and asserts Open Settings on the device; the driver scrolls deeper for the 200% hub; the Light check takes the card role from each screen's Card tone; mutations 31/31; journeys 81/0 with a fresh member. A late code-review of the two device fixes found one HIGH (export data rewritten) and two MEDIUMs. All three are fixed test-first, and mutations are 36/36. The APK was rebuilt from b7fc8960 and the journeys rerun: 81/0.

## Resources (torn down: replay stopped, 0 containers and volumes; emulator killed; AVD fitlog-sc6 kept on disk)

- Replay `fitlog_sc6_replay` on 593xx, project dir `/private/tmp/claude-502/s/966233228089/scratchpad/sc6-replay`
  (stop: `node docs/evidence/SC-6/tools/replay.mjs stop <dir>`).
- AVD `fitlog-sc6` (own, created for SC-6) on `emulator-5640`, pid in `<scratchpad>/emu.pid` (stop: `adb -s emulator-5640 emu kill`).
- Synthetic member credentials in `<scratchpad>/member1.json` (never in docs/evidence).

## Surprises

- Adding expo-notifications (and its expo-application dependency) drifts architecture record 004's generated native table; regenerated with `node apps/mobile/scripts/native-versions.cjs` (no floor change).
- The logger does not read `restSeconds`, `loggerFields`, `sound` or `haptics` yet: K-04 saves them for real, but their effect in the logger is SC-1/S4's (request).
- Moving language to K-03 broke G14.app's `src/lib/i18n/__tests__/profile-language.test.tsx` (3 tests drove ProfileScreen).
  Re-pointed at UnitsLanguageScreen with equally strong asserts (RPC call carries locale, no direct write, offline copy);
  mutations in `docs/evidence/SC-6/mutations/language-tests.txt`. Declare as a shared-file touch.
- react-hooks lint (purity, set-state-in-effect, refs) rejected the draft effects and `useRemote`'s ref write: drafts are
  now derived (`edited ?? draftFrom(prefs)`), `useRemote` sets loading in `reload`, ExportList judges expiry at `lastUpdated`.
- No expo-notifications config plugin: its library manifest already declares POST_NOTIFICATIONS, and the plugin's iOS side adds a push entitlement, which local reminders do not need.
