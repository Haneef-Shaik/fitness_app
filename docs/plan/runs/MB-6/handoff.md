# Handoff — MB-6 · Body records, private photos, goals and Today        attempt 1 · plan/mb-6-body-photos-goals-today · see HEAD in the final message

**Outcome claimed.** Body trends and goal progress (AC19, AC42) are computed the same way in TypeScript (`packages/domain/src/progress.ts`) and SQL (`20261214090000_mb6_body_goals.sql`) from one shared fixture. Body entries and goals are written only through revisioned server commands. Progress photos live in the private `personal-images` bucket and are reached only through Edge-issued signed URLs. The 1 GiB / 2,000-image cap reserves atomically under a per-member lock and counts every stored object. Today's cards (`packages/domain/src/today.ts`) are derived on read from the source records and follow edits and deletes. Everything was proved on the disposable replay `fitlog_mb6_replay` (584xx). **Nothing was applied to the shared 55321 stack**: that is the integrator's step (see "Shared stack").

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC19 and AC42 fixtures pass: the latest daily value, means of measured days with the sample count, no interpolation, and the strength-goal rules for load basis, window and baseline. | yes | **One file:** `packages/domain/fixtures/body-goals.v1.json` (sha256 `884a91eb…fb45e884`). It holds 5 daily, 5 seven-day, 3 weekly, 11 goal and 13 strength vectors; both runners require every vector id. **TypeScript:** `packages/domain/src/progress.test.ts` (8 tests), run by `pnpm --filter @fitlog/domain test` inside `pnpm check`. **SQL:** `scripts/backend/sql/body-goals-fixtures.sql` through `verify-body-fixtures.mjs` reads the same bytes in a rolled-back transaction: "body-goals.v1: 5 daily, 5 seven-day, 3 weekly, 11 goal and 13 strength vectors passed in SQL", sha256 received unchanged (fresh replay, [replay-verify.txt](../../../evidence/MB-6/replay-verify.txt)). Key vectors: `ac19-seven-day-mean-full-week` gives 79.1 with count 4; the gaps vector gives 78.25 over 4 (no interpolation); `ac19-loss-80-to-75-at-78` gives 0.4. AC42 covers: max-load 50 % with the 1 November IST set outside the window at 100; e1RM 0.375; reps at a fixed load; a wrong load basis gives `baseline_only`; per-hand; a strict cutoff; a deleted or corrected baseline set gives `baseline_needs_review`. **Server:** `verify-body.mjs` (9 checks) proves the same rules through `body_trend_v1` and `goal_progress_v1`, including two weights on one day, edit and delete recompute, and AC42 window and baseline review. Red runs: [red-domain-progress.txt](../../../evidence/MB-6/red-domain-progress.txt), [red-sql-fixtures.txt](../../../evidence/MB-6/red-sql-fixtures.txt). Mutations: T1–T12 and M21–M24, all caught. |
| Photos are in private storage behind signed URLs, and the 1 GiB / 2,000-image cap reserves atomically under concurrent uploads (AC44 storage part). | yes | `20261214090200_mb6_private_photos.sql` plus the Edge Function `supabase/functions/personal-image-url-v1/` (`index.ts`, `image-check.ts`). The member storage policies are dropped, so the bucket is reached only through the function. The function asks the database with the member's own session first, then signs with the service role. Downloads last 300 s (the test reads the token's `exp − iat` = 300). **`verify-photos.mjs`, 13 checks** on the fresh replay ([replay-verify.txt](../../../evidence/MB-6/replay-verify.txt)). They cover: <br>• the round trip;<br>• no public, direct, self-signed or unreserved path;<br>• a linked gym owner gets 404 on every action and sees no rows;<br>• **the deterministic two-session races for the last free bytes and for the last of 2,000 slots**: the second session waits ≥ 1.5 s for the first and is refused;<br>• the parallel bursts (10 for the last slot gives exactly one; 8 × 1 MiB into 4 MiB free gives exactly four);<br>• the 10-intent limit, expiry, replay and 413;<br>• finalize rejecting over-cap, oversize, wrong-type and expired uploads;<br>• **finalize reading the file itself**: a JPEG with Exif (where GPS lives) and non-image bytes are rejected and deleted, and a member can neither finalize unchecked bytes nor record the verdict;<br>• **an object counts whatever its row says** (never finalized, cancelled, re-sent after rejection) until purged;<br>• at the limit, view and delete still work, and space returns only once the object is confirmed gone;<br>• photo.save validation.<br>The image check is unit-tested in `scripts/backend/image-check.test.mjs`. Mutations M0–M20 are all caught, among them removing the quota lock (M0). M14 first survived; the test it prompted exposed a real constraint bug, fixed in 38946a9 ([mutation-sql-guards.txt](../../../evidence/MB-6/mutation-sql-guards.txt)). |
| Today's aggregates equal the source records after edits and deletes (AC05 Today part, test). | yes (domain and store; the screen wiring is SC-3/S4) | `packages/domain/src/today.ts` `todaySummary`: workout (Resume, then Start scheduled, then Choose), nutrition via `summariseDiary`, latest weight and seven-day mean with its count, active goals with their states, and the week's completed sessions. Tests: `today.test.ts` (5 tests, including edits and deletes and an empty member giving "nothing measured", not zeros). `apps/mobile/src/data/__tests__/today-sources.test.ts` "recomputes every card from the records at each step": it logs, edits and deletes a meal, body entries, a set, a workout and a goal through the member store and the outbox with a server fake. After each step it compares every Today figure with a hand recomputation from the server's records. Red: [red-domain-today.txt](../../../evidence/MB-6/red-domain-today.txt). Mutations: [mutation-today.txt](../../../evidence/MB-6/mutation-today.txt), all 7 caught, including a store that keeps stale body, meals and goals. **Not claimed:** `TodayScreen.tsx` (S4) still computes inline with `latestDailyWeights`, which compares timestamps as strings; switching it to `todaySummary` is SC-3/S4's (see "Requests"). |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC19 | replay `fitlog_mb6_replay` and TypeScript, 2026-12-12 | pass for MB-6's part | box 1 | no, not the last prover |
| AC42 | replay and TypeScript, 2026-12-12 | pass for MB-6's part | box 1 | no, not the last prover |
| AC44 | replay, 2026-12-12 | pass for the storage part | box 2 | no, not the last prover |
| AC05 | TypeScript and the Jest store test, 2026-12-12 | pass for the Today domain part | box 3 | no, SC-3 and others prove the rest |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` | exit 0: all workspace tests, typecheck, lint, format, content and plan checks pass; mobile Jest coverage lines 85.17 %, branches 77.2 % ([pnpm-check.txt](../../../evidence/MB-6/pnpm-check.txt)) |
| MB-6 suites and regression, fresh replay | `node scripts/backend/replay-body.mjs verify` | exit 0: "MB-6 replay: all 12 suites, the contract check and both SQL fixture checks passed on a fresh fitlog_mb6_replay"; body 9, photos 13, history 11, logging 15, plans 36, schedule 26, snapshots 6, food 39, diary 11, identity 37, plus the plans and food SQL guards; the replay stopped itself, and no mb6 container or volume remains ([replay-verify.txt](../../../evidence/MB-6/replay-verify.txt)) |
| `backend:test` pieces needing no stack | `node --test scripts/backend/*.test.mjs`; `node scripts/backend/check-sql-sources.mjs` | 131 of 131 pass; "SQL sources verified: 39 migrations (35 unchanged since main@3983d1624d26, 4 new)" |
| Types | `supabase gen types typescript --local --schema public --workdir <replay>` | `database.types.ts` regenerated from the replay; additive only (new tables and RPCs). The mobile typecheck passes |
| Contract | `pnpm --filter @fitlog/domain contract:snapshot` | 0.8.0 (sha256 `896514b5…`); `private.contracts` matches it on the replay (migration 20261214090300) |
| Shared stack | none | 55321 was never started or written; every database step ran on `fitlog_mb6_replay` |

`pnpm backend:test` was **not run against 55321**: it needs the four MB-6 migrations and the Edge Function there first. Its chain now ends with `verify-body-fixtures.mjs`, `verify-body.mjs` and `verify-photos.mjs`. `verify.mjs`, `verify-gym.mjs`, `verify-gym-tenancy.mjs` and `verify-gym-lifecycle.mjs` now seed body entries and goals through commands. They hard-code the shared stack, so the integrator's run will be their first run with this change. `verify-identity.mjs` ran on the replay.

The native bundle builds: `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` exits 0 ("Exported: .expo/export-native"). `apps/mobile` changed only under `src/data/` (no screen, no native module).

### Shared stack
**Integrator:** apply `20261214090000`, `20261214090100`, `20261214090200` and `20261214090300` with `supabase migration up --local`. Then restart the Edge runtime so it serves `personal-image-url-v1` (a copied function was not hot-reloaded on the replay; `docker restart supabase_edge_runtime_<project>`). Then run `pnpm backend:test`. `20261214090100` recreates `private.apply_member_operation` from MB-4's version with one added branch for the six body, goal and photo kinds. The code reviewer diffed every earlier route and found them byte-identical. It revokes insert and update on `body_entries` and `goals` from `authenticated`, and `20261214090200` drops the member storage policies on `personal-images`.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-4 | The latest `apply_member_operation` router; `training_set_eligible_v1`, `epley_e1rm_v1`, `training_decimal_v1` | yes; the router is recreated with one more branch, and the pure helpers are reused by the strength rules |
| MB-5 | The command entry-point pattern (lock, fingerprint, replay), `summariseDiary` and `targetInEffect` | yes |
| MB-2 | `member_today()`, `plans-harness` | yes |
| member core | `body_entries`, `goals` and the private `personal-images` bucket | yes, extended (revisions, baseline set, soft delete) |

## Mutation checks
- **TypeScript rules** ([mutation-domain-progress.txt](../../../evidence/MB-6/mutation-domain-progress.txt)): T1–T12 are all caught by `progress.test.ts`. They break: the earliest weight of a day wins; deleted entries count; an eight-day mean; equal target not met; no clamp; a set at the cutoff counts; sets after the deadline count; another load basis counts; a corrected baseline not flagged; the UTC date instead of the local date; another exercise version counts; the wrong e1RM formula.
- **SQL guards** ([mutation-sql-guards.txt](../../../evidence/MB-6/mutation-sql-guards.txt)): M0–M24 are all caught. They break:
  - the owner filters in `body_entries_v1` and `strength_facts_v1`;
  - the 500 kg range and the stale base;
  - the `body_delete` owner check;
  - the loss direction, the baseline-set match, assistance exercises and another member's exercise;
  - the owner check in `image_access`, downloads of unfinalized images, uploads after expiry;
  - purge before the object is gone;
  - the finalize size, type and cap checks;
  - the 2,000-image cap, the open-intent limit, and expired reservations holding space;
  - another member's image in `photo.save`;
  - the SQL daily pick, cutoff, window and clamp.
- **Today** ([mutation-today.txt](../../../evidence/MB-6/mutation-today.txt)): 7 of 7 caught.
- The checks added after the review (object-based usage, the content verdict, the asset-slot race) were run green on the fresh replay. They have no separate mutation run in this attempt; see "Review findings left open".

## Review findings left open
- **High, not fully fixed.** security F2 / code 8: EXIF and location. The server now refuses any JPEG, PNG or HEIC that embeds Exif or XMP, and any file whose signature does not match its type (Edge `image-check.ts`, plus a service-role verdict that finalize requires). The server does **not** strip or re-encode. PRD 9.2/11.1 put "strip EXIF/location, normalize, resize" on the phone before upload; the server "validates media signature". A phone that sends camera JPEGs unstripped will see them rejected until S4 strips them (request below). HEIC detection is a byte search of the `meta` box, which is conservative and may reject a clean file whose meta box happens to contain those bytes.
- **Medium.** code 4: `goal_save` re-validates `baselineSetId` on every edit, so a goal whose baseline set was deleted cannot be paused or renamed without clearing the set. Left for a follow-up; the goal correctly shows `baseline_needs_review`.
- **Medium.** code 5: `member_instant` accepts a time with no offset. Clients send ISO with Z.
- **Medium.** security F3 / code 1(d): a deleted photo's images stay `deleting`, holding quota, until the client purges them. A server-side reconcile job belongs to MB-7/PL-2.
- **Medium.** security F5: export and erasure must cover `assets`, `progress_photos`, the two revision tables and the bucket objects (MB-7).
- **Medium.** TDD: no red runs of `verify-body` and `verify-photos` against a pre-MB-6 replay. The mutation runs stand in.
- **Medium.** TDD: fixture vectors for a set before the start date, an in-progress session, the maintenance lower bound, and drop and failure sets are not added. The rules are implemented in both TS and SQL, but no vector pins them.
- **Medium.** TDD: the body-entry local date near midnight and the `loadMemberData` goal mapping have no dedicated test.
- **Low.** security F6: another member's id gives 403 (42501), not 404; the pattern is copied from MB-5.
- **Low.** security F7: no rate limit on reservations.
- **Low.** code 6: Epley is written out inline in TS.
- **Low.** code 7: the `daily` comment says "week" where the code returns D−6..D.
- **Low.** code 9: photo edits keep no revisions.
- **Low.** code 10: `verify-body.mjs` is 932 lines; `goal_save` is long.
- **Low.** TDD 10, 12, 13.

## Left undone, and why
- **Scheduled expiry and sweeping of upload intents and unattached uploads.** 003 §3.6 assigns this to MB-7 for retention and PL-2 to deploy. It is not needed for the cap any more, because usage counts every stored object and the owner can purge any orphan. The objects stay in the bucket until purged or swept.
- **Thumbnail generation.** A thumbnail is an optional second asset that the phone uploads.
- **Custom measurement definitions.** Measurement keys must match `^[a-z][a-z0-9_]{0,39}$`, at most 20 per entry, each above 0 and at most 500.
- **The screens.** The Today, Progress, body, goal and photo screens are S4/SC-3 files. `saveBody(entry)` and `saveGoal(goal, ownerId)` keep their signatures and now send commands, so the screens keep working.
- **Body goals follow weight only.** `goal_save` refuses another metric for loss, gain or maintenance.

## Found for other goals
- **MB-7 / PL-2:** a reconcile job that purges `deleting` rows and objects under non-active rows, and the 24 h expiry (003 §3.6). Erasure must delete `personal-images/<uid>/*` through the Storage API before the rows. Export must include `body_entry_revisions`, `goal_revisions`, `progress_photos` and the images.
- **S6 (food photos):** `upload_intent_v1` already accepts `purpose = 'food_photo'`, under the same function, check and quota.

## Requests for other lanes' files
- **S4 / SC-3 (Today, Progress screens):**
  - Use `todaySummary`, `bodyLatest`, `bodyMovingAverage`, `bodyWeekMean`, `numericGoalStatus` and `strengthGoalStatus`, or the reads `body_trend_v1` and `goal_progress_v1`. Retire `latestDailyWeights`, `movingWeight`, `goalProgress` and `strengthGoalValue` in `calculations.ts` once no screen imports them. They are older rules: string time comparison, no baseline review, no load basis or version.
  - Keep `operationId` with the draft for `saveBody` and `saveGoal`, so a retry after a lost reply is replayed, not refused as "already exists".
  - Send `baseRevision` on edits. Use `deleteBody` and `deleteGoal`. Map 40001 and 22023 to translated text.
  - Photos: strip EXIF and location and normalize on the phone before upload (PRD 9.2/11.1); the server refuses files that still carry it. Reserve with `upload_intent_v1`, then POST `{action, assetId}` to `personal-image-url-v1` (`upload`, then `finalize`), then `photo.save`. Deleting is `photo.delete`, then `purge` for each returned asset.
- **S2 (`verify-gym.mjs`, `verify-gym-tenancy.mjs`, `verify-gym-lifecycle.mjs`):** this goal changed only their positive body and goal seeds, to go through commands (`scripts/backend/member-writes.mjs`). That is the minimum after the revoke, and MB-5 set the precedent with targets. Please also add the four new tables to `PERSONAL` in `verify-gym-tenancy.mjs`, and add manager and front-desk cases for the new reads and the Edge actions.
- **S7 (`docs/evidence/QA-9/rpc-test-inventory.md`):** add rows for:
  - `body_trend_v1`, `goal_progress_v1`;
  - `upload_intent_v1`, `image_access_v1`, `finalize_upload_v1`, `image_content_checked_v1` (service role only);
  - `asset_purge_target_v1`, `asset_purged_v1`, `image_usage_v1`;
  - the six command kinds.
- **Shared files changed:**
  - `package.json`: three suites at the end of `backend:test`, plus `backend:test:replay:body`.
  - `packages/domain/src/index.ts`: two `export *` lines.
  - `apps/mobile/src/data/database.types.ts`: regenerated.

## Decisions forced (for the tracker decision log)
- **Sizes.** 5 MiB is binary (5,242,880 bytes) and 1 GiB is 1,073,741,824 bytes. The bucket stays at 10 MiB, so finalize is the 5 MiB check that counts.
- **Upload token.** The Storage API fixes a signed upload token at 7,200 s (measured; it takes no lifetime). The 10-minute intent is enforced by finalize and by `image_access`, and usage counts any object that arrives late.
- **Usage.** Usage counts what is stored: active and deleting assets by their size, open reservations by the larger of reserved and stored, and any other row by its stored object. Space returns only when `asset_purged` sees the object gone.
- **Content check.** The server refuses rather than strips metadata. Finalize requires a service-role verdict on the file's head (256 KiB): a signature matching the type, and no Exif or XMP.
- **Writes.** Body entries and goals are written only by commands (direct insert and update revoked). Edits and deletes need the base revision and keep a revision row. Deleted goals are not loaded on the phone.
- **Measurement keys** are restricted, as above. Body goals follow weight only.

## Traps hit
- MB-4's replay excludes storage and the Edge runtime; MB-6 needs both. `replay-body.mjs` keeps them.
- `upload/sign` needs a JSON body (`{}`); otherwise it answers 400.
- The Edge runtime did not pick up a function copied into a running replay; it needed a container restart.
- The asset check constraints first refused an oversize rejection and a cancelled reservation. Mutation M14 surfaced this; fixed in 38946a9.
- The worktree harness refuses `git -C <main checkout>`. P-check P5 was done by comparing the main checkout's file with `git show main:` (`cmp`). All P-checks passed: P1 exit 1, P2 0, P3 1, P3b 0, P4 QA-2 Done, P5 identical, for both paths.
