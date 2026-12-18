# Handoff — MB-1.offline · Open offline beyond one hour, and refuse a removed account        attempt 1 · plan/mb-1-offline

**Outcome claimed.** An admitted account opens its cached screens on a cold start with no network however long ago the token was last
refreshed, a session the server has refused is refused and its cache cleared, and an account never admitted on the device is never
opened from a cache. Boxes 1 and 2 are met by tests and mutation checks; box 3 (the phone journey) is met on the reference phone, 0 failures in sections A to E.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| 1. A cold start with no network, more than one hour after the last refresh, opens the admitted account's cached screens and keeps the stored session. A refresh that fails because of the network never discards it. Tests cover the refresh failing by network, by server refusal and by timeout. | yes | `apps/mobile/src/data/__tests__/auth-refresh-mechanism.test.ts` pins the real auth-js 2.118.0 behaviour (about 25 s of retries, session kept, 4xx removes it). `cold-start.test.ts`, `renewal.test.ts`, `member-provider-offline.test.tsx` (network, refusal and timeout cases, the 1.2 s wait `COLD_START_WAIT_MS`). `pnpm exec jest src/data src/lib src/features/auth src/shell`: 92 suites, all pass. |
| 2. D17: a session the server has refused is refused on the next start and clears the cache. The cache never outranks a server refusal. An account never admitted on this device is not opened from a cache. Tests, mutation-checked. | yes | `session-outcome.test.ts`, `profile-resolution.test.ts`, `session-actions.test.ts`, `offline-cold-start.test.tsx`, `onboarding-gate.test.tsx`, `member-provider-offline.test.tsx`, `refusal-evidence.test.ts`, `store-closing.test.ts`. Mutation runs in `docs/evidence/MB-1.offline/mutations-run1.txt`, `-run2.txt`, `-run3.txt` (every mutant killed except one recorded as equivalent). |
| 3. On the reference phone with a release build: sign in, go offline, wait out the token life and cold-start. Today opens in under 3 s with the offline notice, and a disabled test account is refused after the network returns. Journey recorded in `docs/evidence/MB-1.offline/`. | yes | `docs/evidence/MB-1.offline/run-log.md` (OnePlus CPH2381, Android 14, f24d6dbc; release APK sha256 1fe699bf...; method and sample size in it). Section B: five cold starts offline with the access token expired, Today shown after 1512, 1101, 1049, 1077 and 1103 ms (upper bounds, limit 3000), offline notice on every one, no load-failed panel. Section C: account disabled while offline, network returns, the screen shows 'This account is no longer available' within 5 s and stays; Today is gone; a later offline start does not open it (welcome screen). Section D (revoked session) and E (never-admitted account: not opened from a cache, 'Try again') pass too. Captures: `captures/B1-offline-today-after-token-ran-out.png`, `C1-disabled-refused.png`, `D1-revoked-refused.png`, `E1-never-admitted-offline.png`. Token life: 120 s on the replay's own config copy, wait 135 s offline (the phone clock cannot move). |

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
- **medium · product conflict, `features/auth/session-actions.ts` `forgetAccount` and the card's D17 text:** a refused session clears the member cache, which also drops sets logged on this phone and not yet synced. That conflicts with the durable-acknowledgement invariant (a set shown as logged must not be lost). Built as the card says (option A); the owner or the S3 lane should decide whether unsynced sets are exported or parked before the wipe.
- low · test environment only: with a token life of 60 s (inside auth-js's 90 s margin) the client refreshes on every call and rotates tokens in bursts; one run then ended on the welcome screen instead of the refusal notice after a stale refresh token (`refresh_token_not_found`) was sent. It does not happen with a realistic life (the final run used 120 s) and was not chased further.
- low · `data/MemberProvider.tsx` workspace effect: the wipe waits for the whole opening, which with no saved profile waits on `load()` without a deadline, so a refused member on a black-holed network sees the wipe delayed by the client's retries (about 25 s or more). The tombstone is written first, so nothing opens meanwhile. Left: bounding it changes behaviour after the journey build.
- low · `session_not_found` returned by `auth.getUser()` becomes a code-less AuthSessionMissingError and is not read as a refusal (documented in `session-outcome.ts`); it is caught on the refresh body by the refusal evidence instead.
- low · tests that fake `{status:403, code:'session_not_found'}` use a shape the real client does not emit on that path; the real shape is covered by `auth-refresh-mechanism.test.ts`.
- low · `store-closing.ts` queues behind a close that never settles (acceptable).
- test-first order is not recorded in git for every file (core and tests landed in the same commit).

## Left undone, and why
- Nothing from the three boxes. The replay is stopped, the journey app is uninstalled and the phone lock was released.
- The cache is emptied, not destroyed: the SQLCipher file and keychain key remain.

## Found for other goals
- `NewPasswordScreen` calls `signOut` directly; it is now covered centrally by `markSignOutsDeliberate` in `lib/supabase.ts`.
- On Android the soft keyboard covers the lower sign-in inputs (no resize), so the Password input cannot be reached without closing the keyboard (a screen-keyboard avoidance fix for S3/S4).

## Requests for other lanes' files
Small edits landed in `features/auth/*` (S3), `lib/i18n/auth-copy.ts` (S4), `lib/supabase.ts` (storage key, refusal evidence, deliberate sign-out marker). The owners should review them at integration.

## Decisions forced (for the tracker decision log)
- The card says a revoked session clears the cache. That drops sets logged on this phone and not yet synced, which conflicts with the durable-acknowledgement invariant. Implemented as the card says (D17 option A); a durable export of unsynced sets before the wipe is the safer follow-up.
- Refusal is recognised only by `refresh_token_not_found`, `session_not_found`, `user_not_found`, `user_banned` and 403 with `42501`; a bare 4xx, a bad token or a wrong clock never wipes.
- Replay ports are 621xx (620xx was taken by another goal's running replay). The replay lives in its own directory `/private/tmp/fitlog-mb1o-replay`: the shared scratchpad directory `replay` was overwritten by another agent's replay.
- The shared phone's clock cannot move, so the replay's own copy of `config.toml` sets `jwt_expiry = 120` (above auth-js's 90 s margin) and the journey waits 135 s offline (the access token has then been expired for 15 s).

## Traps hit
- The shared scratchpad and a rotating phone lock; another agent removed the lock; the journey now uses an owner file and removes only its own.
- `pm clear` is denied on the phone; the journey uninstalls and reinstalls its own application id.
- Two Google Password Manager sheets (use a saved password; save or update) take over the typing and the focus: answered with "Later" and "Not now".
- The Android soft keyboard covers the Password input; one BACK after each fill.
- `supabase status` inspects every local Supabase container and fails whenever a neighbour's replay is torn down: the keys are read from `status.json` in the replay directory.
- rtk compresses some command output; `rtk proxy` gives the raw output.
