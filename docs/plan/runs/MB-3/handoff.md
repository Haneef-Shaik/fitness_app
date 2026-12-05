# Handoff — MB-3 · Live logging and the durable offline outbox        attempt 1 · plan/mb-3-durable-outbox · see HEAD in the summary

**Outcome claimed.** Boxes 1 to 3 are met and proved by tests, a replay on a disposable database and mutation checks. Box 4 is **not met**: the measurement harness is built and was run only on an emulator, labelled "Indicative, emulator, not the reference device"; the owner must run it on the reference phone.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Fault tests pass (AC14, AC29 member part): a double tap makes one set; a kill right after local feedback leaves the set there on relaunch; a replay returns the original outcome; changed replay input or a stale revision goes to conflict review | yes | Client: `apps/mobile/src/data/__tests__/outbox-faults.test.ts` and `outbox-hardening.test.ts` (double tap incl. a late second tap, kill and relaunch over a disk that outlives the store, lost response and replay, changed input and stale base to conflict review, backoff, auth pause). `pnpm check` mobile: `Test Suites: 74 passed, 74 total`, `Tests: 1862 passed, 1862 total`. Server, real database: `scripts/backend/verify-logging.mjs`, `logging passed, 15 checks on http://127.0.0.1:56721` (fresh replay) and `...:55321` (in `pnpm backend:test`). Checks include "a set commit sent twice returns the original outcome and makes one set", "changed input under a used operation id is refused and writes nothing", "a stale base revision is refused, writes nothing and leaves the session as it was". Red-first: `docs/evidence/MB-3/red-store-faults.txt` (16 of 32 failed) then `green-store-faults.txt`. |
| Logging out or switching user with queued work never sends it under another account (test) | yes | `owner-guard.test.ts`; `member-session.test.ts` "queued work is not sent once another account is signed in" (through `openMemberStore`, the wiring `MemberProvider` uses); `gym-outbox.test.ts` for the gym queue; server second line in `verify-logging.mjs` "AC29: A's queued operation sent under B's session is refused and changes nothing for either member". Mutants for each layer killed (below). |
| The rest timer, plate calculator and superset rules have domain fixtures, and logging works with the backend down (AC32 member part) | yes | `packages/domain/fixtures/live-logging.v1.json` driven by `packages/domain/src/logging.test.ts`; domain `pnpm --filter @fitlog/domain test`: `ℹ pass 175`, `ℹ fail 0`. Store: `outbox-hardening.test.ts` (rest +15/-15/skip, exact deadline, survives relaunch and a sync); `outbox-faults.test.ts` "logging works with the backend down" (start, log, finish locally, offline, survives relaunch); `member-session.test.ts` and `profile-resolution.test.ts` (workspace opens from the saved profile and does not wait for a hung network). |
| Durable commit p95 is under 100 ms over at least 200 commits in 20 sessions, on a release build on the reference Android device, recorded in `docs/evidence/MB-3/` | **no** | No reference device attached. Harness and procedure: `docs/evidence/MB-3/commit-p95-procedure.md`. **Indicative, emulator, not the reference device** (own AVD `fitlog-mb3`, emulator-5558, Android 14 arm64, Hermes release build, 200 commits in 20 workouts, heavy seeded member about 2.2 MiB): before the row cache p95 105.6 ms (`commit-p95-emulator-before-row-cache.md`), after p95 20.6 ms, p50 14.1 ms, max 53.4 ms (`commit-p95-emulator.md`). Decision note `commit-p95-decision.md`. An emulator number is neither a pass nor a fail for this box. |

**Owner steps for box 4** (full text in `commit-p95-procedure.md`): build the benchmark release APK with its own application id (`EXPO_PUBLIC_COMMIT_BENCHMARK=1`, `expo prebuild`, `sed` the applicationId to `com.fitlog.app.bench`, `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a`), `adb -s <serial> install` it, then `node scripts/perf/commit-p95.mjs --serial <serial> --package com.fitlog.app.bench --apk <apk> --reference-device "<model>" --out docs/evidence/MB-3/commit-p95-reference-device.md`, three runs, keep the worst. The box is met only if the file says "Meets the bar on the reference device". The script refuses a debuggable build, a partial log, and treats any `emulator-` serial or qemu device as an emulator whatever `--reference-device` says.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC01, AC14, AC29, AC32, NF-01, NF-07 | local stack and disposable replay, jest, 5 to 6 Dec 2026 | member-part evidence only | as in the boxes above; NF-01 has only the indicative emulator figure | **No.** `status.mjs show MB-3` lists MS-5 as the last prover of every row, so `docs/plan/ACCEPTANCE.md` is untouched. |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | exit 0. `Formatting verified: the 34 touched JavaScript and TypeScript files match Prettier 3.6.2`; `Coverage ratchet verified`; `Design rules verified`; quality `# pass 99 / # fail 0`; mobile `Test Suites: 74 passed`, `Tests: 1862 passed`, statements 60.42%; `plan.json and board.html match GOALS.md`. Thresholds unchanged. |
| Backend | `pnpm backend:test` (shared 55321 stack, non-mutating suites) | exit 0. `# pass 76 / # fail 0`; `private.contracts matches the persisted section of contract 0.4.0`; `logging passed, 15 checks on http://127.0.0.1:55321`. |
| Backend replay | `pnpm backend:test:replay:logging` | exit 0. `MB-3 replay: all 1 suites passed on a fresh fitlog_mb3_replay (http://127.0.0.1:56721); the replay was stopped`. Afterwards 0 containers and 0 volumes named mb3. |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0, `Exported: .expo/export-native`. |
| Release build | `expo prebuild` then `./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a` with `EXPO_PUBLIC_COMMIT_BENCHMARK=1`, twice (commits 4726d58 and 6d5b024) | `BUILD SUCCESSFUL`; APK SHA-256 in the evidence files. `apps/mobile/android/` is gitignored; `package.json` change by prebuild reverted. |
| Contract | `verify-contracts` inside `backend:test` | unchanged, 0.4.0. No schema, persisted object or migration changed (pure domain functions only). |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-5 | `apply_operation_v1` router, idempotent outcomes with `request_hash`, owner check | Yes, proved on the replay; two real messages differed from my first fixture ('Operation ID reused', 'Active account required') and the drift guard in `verify-logging.mjs` caught it. |
| MB-2 | set commit, session lifecycle RPCs and unique `performed_sets.mutation_id` | Yes (checks above). |
| DS-1 | one keyed SQLCipher connection; `withExclusiveTransactionAsync` opens an unkeyed one | Held and kept: the row cache runs `BEGIN`/`COMMIT` on the same connection; test "stays on the one keyed connection". |

## Mutation checks
Evidence files in `docs/evidence/MB-3/`.
- Domain `mutations-domain-logging.txt`: 24 of 24 killed, restored byte for byte, suite green.
- Store, owner binding, gym guard, profile resolution, session wiring, rows cache `mutations-store-logging.txt`: 42 of 42 killed (41 in the run; the survivor "two writes run at the same time" was closed with a new test and shown killed by hand, recorded at the end of the file).
- Server on the replay `mutate-logging-output.txt`: 12 of 12 caught by the named check, restored exactly, suite green again. Mutated: input hash (both layers), outcome owner (both layers), envelope owner (both layers), outcome insert, stale base, finished workout, one active workout (check and index), dependency check, reps check, three RLS policies. Run only on the 567xx replay.
- Each harness restores its files in a `finally`; `git status` was clean of mutated sources afterwards.

## Review findings left open
Reviews ran once on `git diff main...HEAD` (code-reviewer, security-reviewer with the QA-2 privacy text first, tdd-guide; all `model: sonnet`). No critical findings. No staff or gym-staff path to member health data in the diff.
- **high (reviewer) · `member-store.ts` `reviewItems`/`discardLocal`/`retryOperation`/`nextInstance`, `authPaused` · no screen calls them.** A rejected or conflicted set blocks the later commands of that workout (including finish) until the member decides; today no UI offers the decision. Not fixed: the screens (`WorkoutScreen`, `SyncScreen`) belong to S3/other lanes. The data API and its tests are done; see requests below. The verifier should treat the UI half as open work for SC-1/SC-3.
- medium · `gym-outbox.ts` · the account check and the gym request are separate steps and the gym command carries no owner, so the server cannot refuse a switch inside that window. Narrow, pre-existing; needs a server-side owner on `gym_command_v1` (gym lane). Listed under "Found for other goals".
- medium · `member-store.ts` `sendPending` · a cache write failure after a successful send is treated as a send failure (attempt counted, state "offline"). Left: rare, no data loss (the server replay returns the original outcome).
- low · `member-store.ts` `assertSignedIn` succeeds when a transport has no `assertOwner` (fail-open for a future transport). Left: only `ownerBoundTransport` is used in the app; making it required touches older tests.
- low · `MemberProvider.tsx` imports the benchmark screen and seed unconditionally, so about 10 KB ships in every build; the branch is dead unless the build flag is set. Left: a lazy `require` is a lint exception.
- low · `docs/evidence/MB-3/commit-p95-emulator.md` was run under `com.fitlog.app` on a clean emulator; the procedure now uses `com.fitlog.app.bench` for phones. 
- tdd-guide note · `MemberProvider.tsx`, `CommitBenchmarkScreen.tsx`, `api.ts` have no component tests; the logic was moved into `member-session.ts` (tested) and the benchmark runner/report (tested).
Fixed after review: failure classes (every 23xxx except 23505, P0001 now `rejected`), owner-mismatch error classified `rejected`, sync-now overrides backoff while the timer respects it, discard restores the workout revision, double-tap window runs from the acknowledgement and is reset by a delete, `close()` idempotent, offline open (3 s profile wait, first sync not awaited), profile id must equal the account, PGRST302/303 and 403 fixtures, rest-timer store tests, `--serial`/`--package` validation in the perf script.

## Left undone, and why
- Box 4 on the reference device: needs the owner's phone (steps above).
- The web cache (IndexedDB) still writes one value; box 4 is Android.
- Backoff state is memory-only; a relaunch retries at once (acceptable, documented in the code).
- Some tests were written after the code, said plainly: `profile-resolution`, `member-session`, the benchmark, the perf script and the mutation-survivor tests (each has its mutants killed).

## Found for other goals
- Gym outbox (`gym-outbox.ts`) had no owner binding before this goal: a payment queued by staff A could be applied by staff B at the same gym. Now guarded client side; the server should also take an owner id on `gym_command_v1` (gym backend lane).
- `mutation_outcomes.id` is a global key: another member can squat an operation id (they get a refusal, never data). Consider a per-owner key.
- The server answers 42501 for "not found" (`Workout not found`), indistinguishable from "not allowed"; the client now treats it as rejected.
- `docs/evidence/devices.md` (reference device) does not exist yet; the box-4 owner step names the device by `--reference-device`.
- Plan wording: SC-1 measures tap to durable through the UI on the same device; MB-3 measures the data layer.

## Requests for other lanes' files
- S3 (`WorkoutScreen.tsx`, SC-1): after a committed set disable or cool down the Log button for the double-tap window (the data layer already guards); show `nextInstance(sessionId, instanceId)` for supersets; show rest from `restDeadline` with `adjustRest`.
- S3/S5 (`SyncScreen` or a review screen): list `store.reviewItems()` with Keep mine (`retryOperation`), Keep server (`discardLocal`) and show `authPaused`; copy through `t()`.
- S4: i18n keys for those messages. `SettingsScreen` sign-out already blocks while work is pending.
- QA-9 owners: the quality test list in `gate-wiring.test.mjs` is pinned, so the perf script test lives in `scripts/backend/commit-p95.test.mjs`.

## Decisions forced (for the tracker decision log)
- Failure classes: auth (pause, keep queue), conflict (40001, 23505, reused operation id), rejected (other 22xxx, 23xxx, 42501, P0001, other 4xx except 408/429), retry (the rest, dependency pending). Backoff 2 s doubling to 300 s, 50 to 100 percent jitter, memory-only.
- Double-tap window 1 s in the data layer, from the acknowledgement; the screen should add its own cooldown.
- `OPERATION_REUSED_MESSAGE` is a prefix match ('Operation ID reused'), so both server wordings classify the same.
- The member cache is rows, not one value, because the whole-member rewrite measured 105.6 ms p95 on the emulator (`commit-p95-decision.md`).
- No contract bump (0.4.0): nothing persisted or on the wire changed.
- The benchmark build flag is build-time only; a phone benchmark build uses its own application id.

## Traps hit
- Layered guards (client and server both check): a mutant must break both layers or it survives.
- A mutant that creates an infinite loop hangs the harness: the harness has a timeout and kills the process group.
- A shell `&` job is killed when the tool call ends; use run_in_background. Two mutation runs at once corrupt each other's originals.
- Prettier reflow breaks mutation target strings; the harness throws "target not found" and a dry check of all targets is cheap.
- The fixture drift guard against the real database found message differences my fixture had wrong.
- `pnpm check` pins the root test script and the quality test list, and its touched-format check formats whole touched files (`api.ts`).
- `monkey` exits non-zero on some images; the perf script launches with `cmd package resolve-activity` and `am start -n`.
- expo-sqlite `withExclusiveTransactionAsync` opens an unkeyed connection (DS-1); transactions here use `BEGIN`/`COMMIT` on the one connection, and the test fake refuses nested transactions as SQLite does.
