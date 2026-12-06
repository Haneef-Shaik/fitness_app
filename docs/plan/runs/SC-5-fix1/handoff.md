# Handoff: SC-5-fix1, offline cold start of an admitted account attempt 1 · plan/sc-5-fix1-offline-cold-start · HEAD_PLACEHOLDER

A follow-up fix with no board card (like G17.api-fix1). I did not touch `docs/plan/GOALS.md`, `status.json`, `activity.json` or `docs/plan/ACCEPTANCE.md`, and I did not run `status.mjs set`.

**Outcome claimed.** On the release Android build, an account that was signed in and admitted on the device opens Today from its saved profile on a cold start with the server unreachable (airplane mode, backend stopped); a set logged in that state survives a kill and syncs once when the network returns; an account never admitted on the device, a not-onboarded account, a deleted account, and a signed-out user are all refused the cache. Proven on the device within the access token's lifetime only (see "Left undone").

## The defect and its real cause

Found by a verifier: a release Android build, signed in and admitted, cold start with the network off showed OnboardingGate's error panel ("Couldn't load this / Check your connection / Try again") instead of Today.

I captured the real error on the device (a temporary `console.warn` in the gate's failure handler, read with logcat; `docs/evidence/SC-5-fix1/capture-patch.diff`, never committed; full text in `docs/evidence/SC-5-fix1/captured-real-errors.md`). Backend stopped, and airplane mode, gave the same object:

```
{"message":"Error: fetch failed: java.net.ConnectException: Failed to connect to /10.0.2.2:56921",
 "details":"Error: java.net.ConnectException: ... at CodedError (...)","hint":"","code":""}   isNetworkFailure: false
SC5FIX1 admits {"deviceAdmitsResult":true,"markerRaw":true}
```

- The admitted marker and `deviceAdmits` were fine (both true). The gate's classifier `isNetworkFailure` did not recognise the message: its pattern had `network request failed|failed to fetch|timed out|network error`, and this app's fetch on Android is Expo's native fetch (`CodedError`), whose text is `fetch failed: java.net.ConnectException`, not React Native's `Network request failed`.
- SC-5's tests used `new Error('Network request failed')` and `{ message: 'TypeError: Network request failed', code: '' }`, shapes this app never throws on a device. That is why SC-5's tests were green.
- A second defect found on the way: with the backend accepting connections but never answering (`docker pause` of kong), the gate stayed on "Checking your account" for more than 170 s. Nothing bounded the request.

## What changed

- `apps/mobile/src/features/auth/auth-rules.ts`: `isNetworkFailure` now decides by HTTP status: a non-empty `code` is a server answer (false); otherwise a numeric `status` is network down only when it is 0; only an error with neither falls back to the text pattern (widened with `fetch failed`, `aborterror`, `timeouterror`).
- `onboarding-api.ts`: supabase-js keeps the HTTP status on the response, not the error, so `withStatus` copies it onto a copy of the error (prototype and non-enumerable `message` kept, the original never changed). `loadAccountSnapshot`, `loadCurrentNotices`, `activateMember` and `saveSetupStep` use it. A reply the app cannot parse is wrapped by `parsed()` with status 200 and fixed text, so server text can never be read as "no network". The profiles read has `.retry(false)`: the gate's own wait is the only waiting policy.
- `deadline.ts` (new): `withDeadline(promise, 10_000)`. The gate gives up after 10 s with a failure that has status 0, so a hanging network reaches the same decision as a refused one. The 10 s is a design decision of mine (see Decisions).
- `OnboardingGate.tsx`: wraps the load in `withDeadline`; a superseded attempt (unmount, Retry, another account) decides nothing, before and after the device check; the offline rule is unchanged: `isNetworkFailure(failure) && await deviceAdmits(userId)`.
- Two other lanes' test files had to follow the new `.retry(false)` call in the mock chain of the gate's profile read: `apps/mobile/src/lib/i18n/__tests__/profile-language.test.tsx` and `root-language.test.tsx` (mock shape only, no assertion changed; commit `6cb4637`). The first `pnpm check` after the review fixes had caught them (2 suites, 7 tests failing); the earlier gate runs predated `.retry(false)`.
- Not widened: SC-5's rule still holds. Admission is the per-user marker (written only when the server said `home`, removed on any other answer) or a cached member profile for pre-gate accounts; an under-18 or not-onboarded account has neither.

## Red to green

- Red commit `63b424e` (tests only, no source change under `apps/mobile/src`) then fix commit `8d7af85`. `docs/evidence/SC-5-fix1/red-run.txt`: 3 suites failed, 16 tests failed, 57 passed, with the real device error shape, the node shape, the aborted shape, a failing profile read, and a never-answering backend.
- Fixtures are in `apps/mobile/src/features/auth/__tests__/real-failures.ts`, each labelled in the file and in the test names as captured on the device, captured in node, hybrid, constructed, or not observed. The status 0 on the PostgREST response was not captured on the device (the patch logged only the error object); it is read from the library source and from node.
- Green: auth suites 18 suites, 236 tests (`green-auth-suites.txt`); the new unit tests include the marker write/read test (`first-run.test.ts`: absent, written, removed, one account only, exact value only, relaunch, cleared on sign-out, invalid id).
- Review-fix commit `19f93d3` added its tests in the same commit as its code (not red-first); the mutation run is the "tests can fail" evidence for it.

## Done-when (the brief's requirements)

| Requirement                                                                                                                                             | Met                            | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REQ1 admitted account opens Today offline from a cold start; logging works; a set survives kill and relaunch offline; syncs exactly once, row read back | yes, within the token lifetime | `journeys-offline-run.txt` sections A and B: cold start in airplane mode and with the backend stopped both open Today (A1, A2); set 5 x 60 kg logged offline, still listed after a kill and relaunch offline (B1, B2), server has 0 rows while offline, then exactly 1 row after the network is back and after 45 s more, row read back `5 x 60 kg, deleted=false`, still 1 after a kill and relaunch, nothing left "waiting to sync" |
| REQ2 never-admitted account offline: load-failed with Retry, never onboarding, Today or data; Retry works                                               | yes                            | section C (C1, C2): data service hung, the gate gives up after its wait; then backend stopped and airplane mode on, kill and relaunch: load-failed; backend back, "Try again" opens Today                                                                                                                                                                                                                                             |
| REQ2 not-onboarded account never admitted offline; another account's cache never opens for a different account                                          | yes                            | section D (D1): the account is verified, not onboarded; offline cold start shows load-failed, never the notices, never Today, while another admitted account's cache exists on the device                                                                                                                                                                                                                                             |
| REQ2 signed out and offline: AuthFlow; offline sign-in fails with a clear message and no database text                                                  | yes                            | D2 (welcome screen), D3 ("No connection. Check your internet and try again."), 8 negative checks for `fetch failed`, `java.net`, `ConnectException`, `AuthRetryable`, `PostgREST`, `supabase`, `10.0.2.2`, `56921`                                                                                                                                                                                                                    |
| A real server refusal is never read as "network down"                                                                                                   | yes                            | tests: 401, 403, 500 with a body, 502 with an empty code, each on an admitted device with a cached profile, show the error panel and open nothing; device section E: a deleted account, online, the server answers with an error, load-failed, not Today (E1)                                                                                                                                                                         |
| REQ2 under-18 account never admitted offline                                                                                                            | tests only                     | an under-18 account has no profile row and no marker (`complete_onboarding_v1` refuses it, SC-5 J3 proves that on the device); the gate-level offline test uses the server's `none` answer, there is no separate under-18 gate test (tdd-guide finding 1)                                                                                                                                                                             |
| REQ3 tests first, real shapes, marker unit test, mutation checks                                                                                        | yes                            | above; mutation section below                                                                                                                                                                                                                                                                                                                                                                                                         |
| REQ4 device proof on a release build, emulator-5556                                                                                                     | yes                            | `docs/evidence/SC-5-fix1/journeys-offline-run.txt` (62 PASS, 0 FAIL, run record at the top: date, commit, APK sha256 `0f74ff93878292d1be4cc162d33c715c87c76e43214ea25cd51fb6af3efd1bb2`, device); captures in `docs/evidence/SC-5-fix1/captures/`                                                                                                                                                                                     |
| REQ4 SC-5 J1 to J5 re-run on the new build                                                                                                              | yes                            | `docs/evidence/SC-5-fix1/sc5-journeys-j1-j5-rerun.txt`: 74 PASS, 0 FAIL (J1 25, J2 13, J3 20, J4 4, J5 12), same as main                                                                                                                                                                                                                                                                                                              |
| `apps/mobile/package.json` unchanged                                                                                                                    | yes                            | `git diff --stat main -- apps/mobile/package.json` prints nothing                                                                                                                                                                                                                                                                                                                                                                     |

## What the captures show (I looked at each)

| Capture                                | What it shows                                                                                                                                               |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `A1-airplane-cold-start-today`         | Airplane icon in the status bar; Today for "Offline Tester" with "Offline — workout logging is available. Food and body records need a connection to save." |
| `A2-backend-stopped-cold-start-today`  | Same Today, network on, backend refusing connections                                                                                                        |
| `B1`, `B2`                             | The workout screen with the chip "1 · 5 × 60 kg" under "First session with this exercise", airplane mode on; B2 after a kill and relaunch offline           |
| `C1-never-admitted-load-failed`        | Wi-Fi on, backend hanging: "Couldn't load this / Check your connection and try again." with "Try again"                                                     |
| `C2-retry-opens-today`                 | Today after "Try again" with the backend back                                                                                                               |
| `D1-not-onboarded-offline-load-failed` | The same load-failed panel, offline                                                                                                                         |
| `D2-signed-out-offline-authflow`       | Welcome screen (Get started, Continue with Google/Apple, I already have an account), airplane mode                                                          |
| `D3-offline-sign-in-message`           | Log-in form with the red line "No connection. Check your internet and try again." and no technical text                                                     |
| `E1-deleted-account-online-not-opened` | Online, a deleted account: the load-failed panel, not Today. The server's answer was an error and was not read as no network                                |

These are emulator captures of the Android release APK (Android 14, 100% text size, night mode), not a physical phone.

## Gates

| Gate                      | Command                                                                                                            | Result                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, types, unit tests   | `pnpm check`                                                                                                       | exit 0: 129 suites passed, 2559 tests passed, plan check "plan.json and board.html match GOALS.md" (run at `6cb4637`; docs-only commits after) |
| Native export             | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0: "Exported: .expo/export-native"                                                                                                        |
| SC-5 and MB-3 unit suites | included in `pnpm check`; auth suites alone: 18 suites, 236 tests                                                  | pass                                                                                                                                           |
| Backend suites            | not run: no backend code changed, and they mutate the shared 55321/55322 stack                                     | not run                                                                                                                                        |

## Inherited and used

SC-5's gate, marker (`first-run.ts`, `session-actions.ts`), `drive.mjs`, `journeys.sh`, `build-apk.sh`, `replay-auth.mjs`, `fake-oidc-mint.mjs`; MB-3's offline workout logging and outbox (the offline set, its sync and its idempotent row). Held, except that SC-5's offline test shapes were not the shapes the device throws.

## Mutation checks

`docs/evidence/SC-5-fix1/mutations/mutate.mjs` and `output.txt`: 19 mutants, 19 killed, 0 survived, every file restored byte for byte (sha256 compared). They include the three required classes:

- an unadmitted account admitted offline: M1 (9 tests fail), M2b "marker read as always set" (17 fail);
- the marker ignored: M2a (`deviceAdmits` no longer reads it), M2c (one key for everyone), M2d (never written), M2e (kept after a non-home answer);
- a real server refusal read as network down: M3a (any status counts as no answer, 14 fail), M3b (non-empty code no longer an answer), M3c and M3g (status not copied), M3d (every error is network), M3f (status 0 treated as an answer), M3h (an unreadable reply judged by its text);
- plus M3e (the original defect: `fetch failed` not recognised), M3i (hidden retries), M4 (no deadline), M5 (deadline without status 0), M6 and M7 (a superseded attempt decides).

## Review findings left open

Sonnet `code-reviewer`, `security-reviewer` (with the QA-2 privacy text pasted first) and `tdd-guide` ran once on `git diff main...HEAD` at `19f93d3`. No critical findings. Two items rated high or medium by more than one reviewer are not fixed here, with reasons:

1. **High (code-reviewer), known and out of scope: the fix holds only within the access token's lifetime.** An expired access token plus offline makes `getSession` return null, so AuthFlow shows (node reproduction only, `expired.mjs`; not seen on the device). The journeys do an online open first on purpose. The fix is in `MemberProvider.tsx` (data lane): keep the stored session when the refresh fails with a retryable network error. Request below. I do not claim the user-visible defect fixed beyond the token's lifetime.
2. **Medium (code-reviewer, security-reviewer, tdd-guide): the cached-profile fallback outranks the taken-back marker.** `deviceAdmits` returns true for any account whose member cache holds `__profile`, even after the gate removed the marker because the server later answered "not home" (disabled, deletion pending). Offline, that account opens from its cache. This is SC-5's documented rule (marker or cached profile for pre-gate accounts) and the code is unchanged by this fix; closing it needs a rule change (a tombstone value that outranks the cache, or dropping `__profile` on unmark), which would change what SC-5 documented, so I did not widen or narrow it. No test pins it: `offline-cold-start.test.tsx` seeds no cache for the taken-back case. Decision for the identity owner.
3. **Low:** a late answer after the 10 s deadline is dropped and `offline_admitted` is not re-checked when the network returns (a mid-session suspension is noticed only on the next gate mount); `withDeadline` does not abort the request or clear its timer on unmount; `OnboardingGate` has no `key` on `userId` (not reachable today because a sign-out unmounts it); `parsed()` keeps no `cause`, so the next unreadable reply needs a device patch to diagnose; the `.retry(false)` comment says "no hidden retries" but it covers only the profiles read, and the tests' fake `retry()` ignores its argument (mutant M3i kills a flip to `true`); one auth-rules test pins a string `status: '0'` falling to the text pattern, a quirk.
4. **tdd-guide gaps, low:** the exact 10 000 ms is pinned only in `deadline.test.ts`, not at gate level; no mutant removes the cached-profile fallback in `deviceAdmits`; a Retry that supersedes a pending attempt is not tested; the gate-level offline tests have no under-18 account.

## Left undone, and why

- The expired-token case on a device (above).
- A physical phone, iOS, and text sizes above 100%: emulator-5556 only.
- A late answer re-check and the unmark/cache decision (above).
- Not run: backend suites (no backend change; they mutate the shared stack).

## Found for other goals

- `MemberProvider.tsx` (data lane): offline cold start with an expired access token shows AuthFlow (see finding 1).
- `SettingsScreen` and `NewPasswordScreen` sign out without `signOutAndForget`, so the marker and the member cache of the signed-out account stay on the device (already listed by SC-5 for SettingsScreen). With finding 2 this matters.
- Cached-profile fallback after a non-home answer (finding 2).

## Requests for other lanes' files

- Data lane, `apps/mobile/src/data/MemberProvider.tsx`: keep the stored session when the token refresh fails with a network error; mount `<OnboardingGate key={session.user.id}>`.
- S8 / SC-6: `SettingsScreen` sign-out through `signOutAndForget`.

## Decisions forced

- The gate waits 10 s (`SERVER_WAIT_MS`) before treating "no answer" as network down. Without it a hanging backend gave no error on Android at all. 10 s is mine; lower means admitted accounts on slow links open from the cache sooner (and a late "suspended" answer is then dropped), higher means a longer spinner.
- Status 0 is the only status read as "no answer"; any other status, and any non-empty `code`, is a server answer, even when its text says "fetch failed".

## Traps hit

- The Bash tool here refuses compound commands and shell functions: device sequences live in script files.
- `ps` shows few processes, so background journey runs were invisible to me and overlapped (run1, run2, run4 interfered); I waited for them to end, deleted their junk captures and ran one clean run. Never edit a running zsh script (I did once; that run was thrown away and re-run whole).
- The first journey run lost its output through `| tail`; output goes to a file.
- The emulator's System UI wedged once (null root node): rebooted it, and the script now sets `svc power stayon true`.
- Docker Desktop crashed once during the work and I restarted it (`open -a Docker`), then rebuilt my replay containers.
- `drive.mjs scroll down` swipes up (reveals content below); the set list sits above the form, so the script scrolls up first.
- `prebuild` rewrites `apps/mobile/package.json`: restored, and the diff against main is empty.
- The SC-5 journeys overwrite `docs/evidence/SC-5/captures`: restored with `git checkout`.
- The commit message of `f0fc6cc` says 61 PASS; the run has 62 (the file counts are exact: 62 PASS, 0 FAIL).

## Teardown

- `node scripts/backend/replay-auth.mjs stop <scratchpad>/sc5fix1-replay` ran; `docker ps -a` and `docker volume ls` filtered for `sc5` show 0 containers and 0 volumes (and 0 networks); nothing listens on 56921, 56930 or 56931; the mint server was stopped by pid.
- `emulator-5556` is left running: it was already running when I started (I did not start it), so I did not `emu kill` it. I never touched 5554 or 5558. If the coordinator wants it stopped, `adb -s emulator-5556 emu kill`; airplane mode is off and the screen-stay-on setting was reset by the script's exit trap.
- `apps/mobile/package.json` is identical to main; `git status` is clean after this handoff is committed.
