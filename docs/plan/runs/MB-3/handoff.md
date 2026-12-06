# Handoff — MB-3 · Live logging and the durable offline outbox        attempt 2 · plan/mb-3-durable-outbox · see HEAD in the summary

**Outcome claimed.** All three boxes are met and proved by tests, a replay on a disposable database and mutation checks. The owner approved split (b) on 6 Dec 2026: the phone p95 (old box 4) is now the separate goal **MB-3.perf** (lane You) and is **not claimed here**. Its harness, procedure and the indicative emulator figures stay in `docs/evidence/MB-3/` for that goal; the emulator figures never count as a pass or a fail.

Main was merged into the branch (no rebase, no history rewrite): main at 02c94c8, contract 0.6.0 (G17.api). MB-3 changes no contract, migration or schema.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| 1. Fault tests pass (AC14, AC29 member part): a double tap makes one set; a kill right after local feedback leaves the set there on relaunch; a replay returns the original outcome; changed replay input or a stale revision goes to conflict review | yes | Client: `apps/mobile/src/data/__tests__/outbox-faults.test.ts` and `outbox-hardening.test.ts` (double tap incl. a late second tap, an edit or delete ends the tap, kill and relaunch over a disk that outlives the store, lost response and replay, stale base to conflict review, backoff, auth pause). Server, real database: `scripts/backend/verify-logging.mjs`, `logging passed, 15 checks` on the fresh replay (56721) and on 55321 (inside `pnpm backend:test`): "a set commit sent twice returns the original outcome and makes one set", "changed input under a used operation id is refused and writes nothing", "a stale base revision is refused, writes nothing and leaves the session as it was". Note: the store-level "changed replay input" test (`outbox-faults.test.ts`) injects the server's refusal and proves the routing to review; that the real server produces it is proved by `verify-logging.mjs` and the server mutants, not by jest. Red first: `red-store-faults.txt` (16 of 32 failed) then `green-store-faults.txt`; `red-send-then-cache-failure.txt`; `red-review-fixes.txt` for the attempt-2 review fixes. |
| 2. Logging out or switching user with queued work never sends it under another account (test) | yes | `owner-guard.test.ts`; `member-session.test.ts` "queued work is not sent once another account is signed in" (through `openMemberStore`, the wiring `MemberProvider` uses); `outbox-hardening.test.ts` "a queue that asks who is signed in" (a transport that cannot say who is signed in is refused: fails closed) and "the account changes while the server copy loads" (pauses, keeps the queue, not offline); `gym-outbox.test.ts` for the gym queue; server second line in `verify-logging.mjs` "AC29: A's queued operation sent under B's session is refused and changes nothing for either member". |
| 3. The rest timer, plate calculator and superset rules have domain fixtures, and logging works with the backend down (AC32 member part) | yes | `packages/domain/fixtures/live-logging.v1.json` driven by `packages/domain/src/logging.test.ts` (domain mutants 24 of 24). Store: `outbox-hardening.test.ts` (rest +15/-15/skip, exact deadline, survives relaunch and a sync); `outbox-faults.test.ts` "logging works with the backend down" (start, log, finish locally, offline, survives relaunch); `member-session.test.ts` and `profile-resolution.test.ts` (the workspace opens from the saved profile and does not wait for a hung network). |

**Old box 4 (phone p95 under 100 ms, 200 commits in 20 sessions, release build, reference device) belongs to MB-3.perf.** Steps for the owner are in `docs/evidence/MB-3/commit-p95-procedure.md`; the script `scripts/perf/commit-p95.mjs` and its lib are unchanged. Indicative only (emulator-5558, not the reference device): before the row cache p95 105.6 ms (`commit-p95-emulator-before-row-cache.md`), after p95 20.6 ms (`commit-p95-emulator.md`). Neither is a result for any box.

## Attempt 2 merge of main at 7bf89be (SC-5 merged)
Merge commit 84b8b78. One conflict, in `apps/mobile/src/data/MemberProvider.tsx`, in the body of the workspace-open effect. Git merged everything else, including the SC-5 header (AuthFlow, recovery state, OnboardingGate around MemberWorkspace, FirstRunOffers).
- **Kept from SC-5:** AuthFlow when signed out; the PASSWORD_RECOVERY state with NewPasswordScreen; OnboardingGate around MemberWorkspace; FirstRunOffers around children; no needsOnboarding; fixed `t('loadFailed')` copy in the catch (a server message is never shown).
- **Kept from MB-3:** `openMemberStore` (profile resolution with the saved profile and the 3 s wait, the owner-bound transport, offline open without waiting for the first sync, the profile-id check), the benchmark screen switch, the timer with `respectBackoff`. `member-session.ts` is unchanged, so its contract (`{ kind: 'onboarding' }` when no profile) and test stay.
- **The interaction:** SC-5 says no profile is a load failure, MB-3 says a saved profile opens offline. In `MemberWorkspace`, `opened.kind === 'onboarding'` now throws, and the shared catch shows `t('loadFailed')` with Retry. A saved profile never reaches that branch (it is resolved first), so offline open is unchanged; a first open with no cache and no network (`loadProfile` rejects) and a server that returns no profile both show the load-failed state, never onboarding. `openMemberStore` has already closed the cache in that case.
- **New test, red first:** `apps/mobile/src/data/__tests__/member-provider.test.tsx` (6 cases, the real `MemberProvider`, gate faked): opens offline from the saved profile; first-ever open with no cache and no network shows load-failed; server returns no profile shows load-failed; a saved profile of another account is not used; a server message is never shown; Retry opens the workspace. With a deliberately wrong resolution (no profile returned silently) the "server knows no profile" case failed, showing only the spinner: `docs/evidence/MB-3/red-merge-sc5-member-provider.txt`. This also closes the tdd-guide note that `MemberProvider` had no component test.
- **Behaviour versus either side before the merge:** versus SC-5 alone, nothing changed except that the workspace now opens from the saved profile when the backend is down or slow, and syncs are owner-bound (that is MB-3). Versus MB-3 alone, an account with no profile no longer goes to the onboarding screen from the provider (the gate owns onboarding), and the error text is always the fixed copy. SC-5's `root-language.test.tsx` mocks `@/data/api` without `currentUserId`; it still passes because its server is offline throughout, and I did not edit that file (S4's). A later change that lets it reach a send would need `currentUserId` in that mock.
- **Gates on the merged head 84b8b78 (base main@7bf89be):** `pnpm check` exit 0, `Test Suites: 126 passed, 126 total`, `Tests: 2502 passed, 2502 total`, `Formatting verified: the 35 touched JavaScript and TypeScript files`, `plan.json and board.html match GOALS.md`. Native export exit 0 (`Exported: .expo/export-native`). `pnpm backend:test` exit 0 on the shared 55321 stack (non-mutating): `# pass 113`, `# fail 0`, contract 0.6.0, `logging passed, 15 checks on http://127.0.0.1:55321`. `pnpm backend:test:replay:logging` exit 0: `logging passed, 15 checks on http://127.0.0.1:56721`, the replay was stopped, 0 containers and 0 volumes named mb3 afterwards. Store mutants 56 of 56 and domain mutants 24 of 24 re-run (`mutations-store-logging.txt`, `mutations-domain-logging.txt`); the server mutants (12 of 12) were not re-run: no backend file changed in this merge. `apps/mobile/package.json` has no diff versus main.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC01, AC14, AC29, AC32, NF-01, NF-07 | local stack and disposable replay, jest, 5 to 6 Dec 2026 | member-part evidence only; NF-01 and NF-07 not proved here (phone p95 is MB-3.perf) | as above | **No.** MS-5 is the last prover of every row, so `docs/plan/ACCEPTANCE.md` is untouched. |

## Gates (fresh, on the final head)
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | exit 0. `Formatting verified: the 34 touched JavaScript and TypeScript files ... Base: main@02c94c8717ba`; mobile `Test Suites: 111 passed, 111 total`, `Tests: 2327 passed, 2327 total`; `plan.json and board.html match GOALS.md`. Thresholds unchanged. |
| Backend | `pnpm backend:test` (shared 55321, non-mutating) | exit 0 on the merged head before the review fixes (`# pass 102`, contract 0.6.0, `logging passed, 15 checks on http://127.0.0.1:55321`). The review fixes touch only `apps/mobile/src/data` and a mutation script, not the backend. |
| Backend replay | `pnpm backend:test:replay:logging` | exit 0 on the merged head: `15 checks` on a fresh `fitlog_mb3_replay` (http://127.0.0.1:56721), stopped; 0 containers and 0 volumes named mb3 afterwards. |
| Native export | `expo export --platform ios --platform android` | exit 0 on the merged head. |
| Domain mutants | `scripts/quality/mutate-logging-domain.mjs` | 24 of 24 killed, `mutations-domain-logging.txt`. |
| Store mutants | `scripts/quality/mutate-logging-store.mjs` | 56 of 56 killed (47 earlier plus 9 for the review fixes), restored byte for byte, suites green, `mutations-store-logging.txt`. |
| Server mutants | `scripts/backend/mutate-logging.mjs` on the 567xx replay only | 12 of 12 caught, `mutate-logging-output.txt`; replay removed. |
| Unchanged versus main | `apps/mobile/package.json`, `contracts/`, `supabase/` | no diff. |

## Fixed in this attempt
- Merge of main (02c94c8): `member-store.ts`, `api.ts` (main removed `saveTargets`), `MemberProvider.tsx`, `package.json` (`backend:test` is main's line plus `verify-logging.mjs`). `MemberData` gained recipes and favourites, so the row cache now derives its lists from `emptyMemberData()` and stores them.
- 2a: a cache failure after a successful send is a storage problem, not a send failure (no attempt counted, not offline, `error` set, not sent again, pass stops). `red-send-then-cache-failure.txt`.
- 2b: `assertSignedIn` fails closed at runtime when the transport cannot say who is signed in. The type keeps `assertOwner?` optional so other lanes' tests (food drafts, offline relaunch, set-commit feedback) are untouched; only the two gym-outbox test transports gained `assertOwner`.
- `docs/evidence/MB-3/review-api.md`: the review API of the store for SC-1, with quoted signatures and one example per state.
- Review fixes (all three reviewers ran again on `git diff main...HEAD`, `model: sonnet`, QA-2 text first on the security reviewer), test first, `red-review-fixes.txt`:
  - high: the row cache keyed exercises by id only, but the server keys them by id and version, so a second version overwrote the first. Rows now key by id and version (also recipes), favourites by kind and id, and two entities on one row throw instead of being folded.
  - high: a cache saved before recipes and favourites existed made the migration throw on every open. A missing list reads as empty.
  - medium: a workout saved again now keeps its place in the list, so a commit no longer renumbers (and rewrites) the rows behind it.
  - low: a storage failure while recording a send failure, or while saving the server copy after a good load, is a storage error and not "offline"; an edited set ends the double-tap window as a delete does.
  - tests added for: the sync catch on an account change during the reload, and a legacy value found beside rows (never overwrites them).

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-5 | `apply_operation_v1` router, idempotent outcomes with `request_hash`, owner check | Yes, proved on the replay. |
| MB-2 | set commit, session lifecycle RPCs and unique `performed_sets.mutation_id` | Yes. |
| DS-1 | one keyed SQLCipher connection; `withExclusiveTransactionAsync` opens an unkeyed one | Held: the row cache runs `BEGIN`/`COMMIT` on the same connection; test "stays on the one keyed connection". |

## Review findings left open
No critical finding. No staff or gym-staff path to member health data in the diff (the security reviewer confirmed: no migration, RLS, RPC or contract change; AC09 is not touched).
- **high for the product, not for this goal's boxes · no screen calls `reviewItems`, `discardLocal`, `retryOperation` or `authPaused`.** A rejected or conflicted set blocks the later commands of that workout (including finish's sync) until the member decides. SC-1 owns the screen; `docs/evidence/MB-3/review-api.md` is its spec.
- **medium · `retryOperation` is not a real Keep mine** for a stale base or a reused id with different input (the operation carries its old base and id; it fails again with the same class). Documented in `review-api.md` section 4: the screen should offer Keep server only for those, or the store needs a `keepMine(id)` that rebases the chain. Decide with the owner.
- medium · `gym-outbox.ts` · the account check and the gym request are separate steps, and `gym_command_v1` carries no owner, so the server cannot refuse a switch inside that window (both the security reviewer and the code reviewer raised it). Narrow, pre-existing. Fix needs an owner id on `gym_command_v1` (gym lane, contract change). A device-only mitigation (send with the token read at the check, or re-check after the send and keep the command pending) is possible; not done because it is the gym lane's file and flow.
- medium · the cache rewrites rows behind a session when a sync inserts a server session mid-list (server order is by id, local unsynced ones are appended). Rare; a commit in a stable list writes one row. A deterministic order by id on both sides would remove it.
- low · `cache.native.ts` `transaction`: if COMMIT fails and ROLLBACK also fails, later `BEGIN`s fail until the app restarts. Fix: retry after a `ROLLBACK`, or reopen the connection. Not tested on real SQLite (the fake refuses nested transactions as SQLite does).
- low · a corrupt legacy value or a corrupt row makes the cache unopenable (`JSON.parse` throws on open). Nothing is deleted. Quarantine instead of failing is a later hardening.
- low · `initialize()` checks the owner on sessions and operations only; the per-owner file and key already isolate accounts.
- low · `scripts/perf/commit-p95-lib.mjs` prints the adb serial; for a physical phone it is the hardware serial and would be committed with the evidence. Redact it for non-emulator devices when MB-3.perf runs it.
- low · the mutation scripts rewrite real sources and restore them in a `finally`; a kill skips it. Check `git status` after an interrupted run.
- low · `MemberProvider.tsx` imports the benchmark screen and seed unconditionally (dead code unless `EXPO_PUBLIC_COMMIT_BENCHMARK=1` is set at build time); no runtime switch.
- tdd-guide notes · `CommitBenchmarkScreen.tsx` and `api.ts` have no component tests (the logic is in `member-session.ts` and the runner, both tested; `MemberProvider.tsx` got one in the SC-5 merge); the cache tests use an in-memory fake, so the real SQLite upsert, a failed COMMIT and `close()` behind a held write are not exercised; `classifyOperationFailure` has no fixtures at the 399/400/499/500 boundaries; storage-failure-then-kill-then-relaunch is not tested (it relies on the server replaying the original outcome, which `verify-logging.mjs` proves).
- tdd-guide note on order: the row cache, `member-session` and `profile-resolution` were written with their tests in one commit, not red first; each has its mutants killed.

## Left undone, and why
- The phone p95 on the reference device: now MB-3.perf (lane You).
- The web cache (IndexedDB) still writes one value; the p95 target is Android.
- Backoff state is memory-only; a relaunch retries at once.

## Found for other goals
- Gym outbox: add an owner id to `gym_command_v1` (gym backend lane); see above.
- `mutation_outcomes.id` is a global key: another member can squat an operation id (they get a refusal, never data). Consider a per-owner key.
- The server answers 42501 for "not found" (`Workout not found`), indistinguishable from "not allowed"; the client treats it as rejected.
- `docs/evidence/devices.md` (reference device) does not exist yet; MB-3.perf names the device with `--reference-device`.
- Plan wording: SC-1 measures tap to durable through the UI on the same device; MB-3 measured the data layer.

## Requests for other lanes' files
- S3 (`WorkoutScreen.tsx`, SC-1): disable or cool down the Log button for the double-tap window (the data layer already guards); show `nextInstance(sessionId, instanceId)` for supersets; show rest from `restDeadline` with `adjustRest`.
- S3/S5 (`SyncScreen` or a review screen, SC-1): list `store.reviewItems()` with Keep server (`discardLocal`) and Keep mine (`retryOperation`, see the medium finding), show `authPaused`; copy through `t()`. Spec: `docs/evidence/MB-3/review-api.md`.
- S4: i18n keys for those messages. `SettingsScreen` sign-out already blocks while work is pending.
- QA-9 owners: the quality test list in `gate-wiring.test.mjs` is pinned, so the perf script test lives in `scripts/backend/commit-p95.test.mjs`.

## Decisions forced (for the tracker decision log)
- Failure classes: auth (pause, keep queue), conflict (40001, 23505, reused operation id), rejected (other 22xxx, 23xxx, 42501, P0001, other 4xx except 408/429), retry (the rest, dependency pending). Backoff 2 s doubling to 300 s, 50 to 100 percent jitter, memory-only.
- Double-tap window 1 s in the data layer, from the acknowledgement; ended by a delete or an edit; the screen should add its own cooldown.
- `OPERATION_REUSED_MESSAGE` is a prefix match ('Operation ID reused'), so both server wordings classify the same.
- The member cache is rows, not one value (whole-member rewrite measured 105.6 ms p95 on the emulator, `commit-p95-decision.md`); rows key by id and version where the server does.
- `assertSignedIn` fails closed at runtime; `assertOwner` stays optional in the type to keep other lanes' tests untouched.
- No contract bump: 0.6.0 stays; nothing persisted or on the wire changed.
- The benchmark build flag is build-time only; a phone benchmark build uses its own application id.

## Traps hit
- Layered guards (client and server both check): a mutant must break both layers or it survives.
- A mutant that creates an infinite loop hangs the harness: the harness has a timeout and kills the process group.
- A shell `&` job is killed when the tool call ends; use run_in_background. Two mutation runs at once corrupt each other's originals.
- Prettier reflow breaks mutation target strings; the harness throws "target not found" and a dry check of all targets is cheap.
- A row cache keyed on `id` alone looks right until a table has a composite key (exercises: id and version). Check the schema's primary key for every list that is stored.
- `pnpm check` pins the root test script and the quality test list, and its touched-format check formats whole touched files.
- expo-sqlite `withExclusiveTransactionAsync` opens an unkeyed connection (DS-1); transactions here use `BEGIN`/`COMMIT` on the one connection.
