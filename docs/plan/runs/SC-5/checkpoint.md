# SC-5 checkpoint (attempt 1, resumed after the 300-turn stop)

Branch `plan/sc-5-auth-onboarding`; main merged (cd9546e). Emulator `emulator-5556` (AVD fitlog-ms2) only.

## Done
- Orientation, Figma extraction (`docs/evidence/SC-5/figma/`, Dark frames only).
- Product code and tests: `apps/mobile/src/features/auth/*`, `MemberProvider` wiring, `auth-copy.ts` (Hindi unreviewed, OW-13).
- Review findings fixed (sonnet reviewers ran once on the diff): offline admission only on a network failure and from the cache or marker, admission taken back on any non-home answer; unreadable or unforgettable device draft no longer blocks; stale notice versions reload; fixed load-error copy; recovery screen exit; narrower fake-URL allowlist; device-only keychain; target ids regenerated on edit.
- Device findings fixed: Build my own plan route (`/programme/new`) and push waits for the root navigator; A-10 a11y label template; provider-exists copy no longer promises a Security screen.
- Mutation checks: 37 guards in `docs/evidence/SC-5/mutations/` (`guards.md`, `mutate.py`).
- Replay: `scripts/backend/replay-auth.mjs` (project `fitlog_sc5_replay`, 569xx), `fake-oidc-mint.mjs`, tests (11 node tests).
- `pnpm check` green at the previous commit; lint warnings fixed since (two test files).

## Left (in this order)
1. Journeys on the final APK: `zsh docs/evidence/SC-5/tools/journeys.sh` (build: `tools/build-apk.sh`), captures in `captures/dark|light`.
2. Backend suites on the replay (identity, onboarding, auth-email) via `node scripts/backend/verify-*.mjs <dir> http://127.0.0.1:56921`.
3. `pnpm check`, native export; side-by-side sheets with the Figma PNGs; handoff; teardown (`replay-auth.mjs stop <dir>`; stop fake-oidc-mint).

## Known gaps to state in the handoff
- A-09 starter programmes: no clone RPC; Build my own plan + Later only.
- A-07 vs the server contract: setup steps are units/experience/schedule/goal/body.
- A-14 in Figma says under-18 keep the app; PRD 5.2 and the card say refused. Built per PRD.
- Native Google/Apple SDK sources are not built (owner credentials); journeys use the local fake issuer.
- Requests: SettingsScreen sign-out should use `signOutAndForget` (SC-6/S8); revoke or make strict legacy `complete_onboarding` (identity owner, MB-1 follow-up).
