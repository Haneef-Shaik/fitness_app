# Handoff — MB-1.offline · Open offline beyond one hour, and refuse a removed account        attempt 1 · plan/mb-1-offline · 0ce192d2 + handoff commit

**Outcome claimed.** An admitted account opens its cached screens on a cold start with no network however long ago the token was last
refreshed, a session the server has refused is refused and its cache cleared, and an account never admitted on the device is never
opened from a cache. Boxes 1 and 2 are met by tests and mutation checks; box 3 (the phone journey) is NOT met: it never ran to the end, because the shared phone's lock was held by another agent for more than an hour (see below).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| 1. A cold start with no network, more than one hour after the last refresh, opens the admitted account's cached screens and keeps the stored session. A refresh that fails because of the network never discards it. Tests cover the refresh failing by network, by server refusal and by timeout. | yes | `apps/mobile/src/data/__tests__/auth-refresh-mechanism.test.ts` pins the real auth-js 2.118.0 behaviour (about 25 s of retries, session kept, 4xx removes it). `cold-start.test.ts`, `renewal.test.ts`, `member-provider-offline.test.tsx` (network, refusal and timeout cases, the 1.2 s wait `COLD_START_WAIT_MS`). `pnpm exec jest src/data src/lib src/features/auth src/shell`: 92 suites, all pass. |
| 2. D17: a session the server has refused is refused on the next start and clears the cache. The cache never outranks a server refusal. An account never admitted on this device is not opened from a cache. Tests, mutation-checked. | yes | `session-outcome.test.ts`, `profile-resolution.test.ts`, `session-actions.test.ts`, `offline-cold-start.test.tsx`, `onboarding-gate.test.tsx`, `member-provider-offline.test.tsx`, `refusal-evidence.test.ts`, `store-closing.test.ts`. Mutation runs in `docs/evidence/MB-1.offline/mutations-run1.txt`, `-run2.txt`, `-run3.txt` (every mutant killed except one recorded as equivalent). |
| 3. On the reference phone with a release build: sign in, go offline, wait out the token life and cold-start. Today opens in under 3 s with the offline notice, and a disabled test account is refused after the network returns. Journey recorded in `docs/evidence/MB-1.offline/`. | NO | Not run to completion. The journey script (`docs/evidence/MB-1.offline/tools/journey.sh`) reached the sign-in screen of the release build on the reference phone (OnePlus CPH2381, Android 14, serial f24d6dbc, application id com.fitlog.app.mb1o, APK sha256 1fe699bf1477b4021a6d4dbb5e161b1b50d8fbbe61e4bf143a48855c97a8bbb1, built from 7995ec3d) in several runs, and each run exposed a harness problem that is now fixed (own owner-file lock, no `pm clear`, soft keyboard, two Google Password Manager sheets). The last run with the final script waited for the phone lock from 00:18 to 01:36 (held by `sc1perf-implementer-50665`, which was actively using the phone) and was stopped without touching the lock. No timing and no refusal-after-network-return result exists; the captures of the earlier, overlapped runs were removed because they are not evidence. |

## Acceptance evidence
None written here; this goal is not the last prover of a ledger row it was asked to write.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Unit and component tests | `pnpm exec jest src/data src/lib src/features/auth src/shell` (apps/mobile) | 92 suites, 1615 tests pass at 7995ec3d; the later commit adds tests, all pass |
| Full check | `pnpm check` | 244 suites, 4591 tests pass, exit 0 (at 0ce192d2) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| auth-js 2.118.0 | an expired stored session plus a dead network keeps the session, after about 25 s of retries; a 4xx refresh removes it | yes, pinned by a test against the real client |
| Device admission (S3) | `firstRun` marker and cached profile say an account was admitted | yes, extended with a `.refused` tombstone |

## Mutation checks
See `docs/evidence/MB-1.offline/mutations-run1.txt`, `mutations-run2.txt`, `mutations-run3.txt`: about 45 mutants (refusal classification, cold-start wait, admission, forgetting order, store-closing, evidence wrapper, sign-out marker, 42501 branch). Survivors of run 1 were killed by new tests in run 2. `gate-does-not-await-forget` is equivalent (the refusal path never reaches `deviceAdmits`, and the tombstone is written first).

## Review findings left open
- low · `data/MemberProvider.tsx` workspace effect: the wipe waits for the whole opening, which with no saved profile waits on `load()` without a deadline, so a refused member on a black-holed network sees the wipe delayed by the client's retries (about 25 s or more). The tombstone is written first, so nothing opens meanwhile. Left: bounding it changes behaviour after the journey build.
- low · `session_not_found` returned by `auth.getUser()` becomes a code-less AuthSessionMissingError and is not read as a refusal (documented in `session-outcome.ts`); it is caught on the refresh body by the refusal evidence instead.
- low · tests that fake `{status:403, code:'session_not_found'}` use a shape the real client does not emit on that path; the real shape is covered by `auth-refresh-mechanism.test.ts`.
- low · `store-closing.ts` queues behind a close that never settles (acceptable).
- test-first order is not recorded in git for every file (core and tests landed in the same commit).

## Left undone, and why
- **Box 3, the device journey.** Resume with the phone free: `node docs/evidence/MB-1.offline/tools/replay.mjs start <dir>` is already running (project fitlog_mb1o_replay, ports 62121/62122, dir `/private/tmp/claude-502/s/966233228089/scratchpad/replay`, `status.json` beside `supabase/`), the APK is `/private/tmp/claude-502/s/966233228089/scratchpad/apk2/fitlog-mb1o-journey.apk` (rebuild with `zsh docs/evidence/MB-1.offline/tools/build-journey-apk.sh <out> <replay dir>`, about 2 minutes), then `zsh docs/evidence/MB-1.offline/tools/journey.sh <replay dir> <apk>` (sections A to E, about 10 minutes holding the phone). It records PASS/FAIL lines, five timings and captures; copy its log to `docs/evidence/MB-1.offline/run-log.md`. The APK matches the final source: later commits changed only tests, a comment in `session-outcome.ts` and tools. When done, stop the replay: `node docs/evidence/MB-1.offline/tools/replay.mjs stop <replay dir>`. The replay was left running for this reason.
- The cache is emptied, not destroyed: the SQLCipher file and keychain key remain.

## Found for other goals
- `NewPasswordScreen` calls `signOut` directly; it is now covered centrally by `markSignOutsDeliberate` in `lib/supabase.ts`.
- On Android the soft keyboard covers the lower sign-in inputs (no resize), so the Password input cannot be reached without closing the keyboard (a screen-keyboard avoidance fix for S3/S4).

## Requests for other lanes' files
Small edits landed in `features/auth/*` (S3), `lib/i18n/auth-copy.ts` (S4), `lib/supabase.ts` (storage key, refusal evidence, deliberate sign-out marker). The owners should review them at integration.

## Decisions forced (for the tracker decision log)
- The card says a revoked session clears the cache. That drops sets logged on this phone and not yet synced, which conflicts with the durable-acknowledgement invariant. Implemented as the card says (D17 option A); a durable export of unsynced sets before the wipe is the safer follow-up.
- Refusal is recognised only by `refresh_token_not_found`, `session_not_found`, `user_not_found`, `user_banned` and 403 with `42501`; a bare 4xx, a bad token or a wrong clock never wipes.
- Replay ports are 621xx (620xx was taken by another goal's running replay).
- The shared phone's clock cannot move, so the replay's own copy of `config.toml` sets `jwt_expiry = 60` and the journey waits 75 s offline (the access token has then been expired for 15 s).

## Traps hit
- The shared scratchpad and a rotating phone lock; another agent removed the lock; the journey now uses an owner file and removes only its own.
- `pm clear` is denied on the phone; the journey uninstalls and reinstalls its own application id.
- Two Google Password Manager sheets (use a saved password; save or update) take over the typing and the focus: answered with "Later" and "Not now".
- The Android soft keyboard covers the Password input; one BACK after each fill.
- `supabase status` inspects every local Supabase container and fails whenever a neighbour's replay is torn down: the keys are read from `status.json` in the replay directory.
- rtk compresses some command output; `rtk proxy` gives the raw output.
