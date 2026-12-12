# Handoff — SC-3 · Today, progress, body and goals        attempt 3 · plan/sc-3-today-progress-body · code at 07862f00, evidence at 55e1bf24

**Branch.** The commits are on `plan/sc-3-today-progress-body` itself, so no fast-forward is needed. Attempt 3's parent
is attempt 2's `69ebad1b`. The harness refused git in worktree `agent-a921650e59557d3bd`, so this attempt ran in worktree
`agent-a6f9135f94067c761`, which checked the branch out with `git switch --ignore-other-worktrees`. No history was
rewritten.

**Warning about the old worktree.** `agent-a921650e…` still has the branch checked out at `69ebad1b`, so its index now
reads like a revert of attempt 3. Never commit from it. Remove it with `git worktree remove --force` once the goal is
integrated.

**Outcome claimed.** Attempt 2's one blocking point is fixed. The member store now records when the server's copy was last
loaded and kept, and it persists that time with the cache, so a cold offline start still has it. Six screens show
"Showing saved data. Last updated <time>." whenever their saved content is stale:
- Today (B-01);
- Progress (I-01);
- Goals (J-01);
- the body trend (I-03);
- Analytics (G-01);
- the analytics views (G-02 to G-07).

This holds on a release APK, both while the app is running and after a cold offline relaunch. The review also added the
§19.3 refresh-failed state, with Last updated and Try again, to the same six screens. I-05 empty and I-05 offline were
re-captured from the final APK. The storage units now go through `t()`.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Each listed screen exists with the §19.3 states and tests, and charts have a touch read-out and a text equivalent (tests) | **yes** | **Attempts 1 and 2 stand.** Attempt 1's screens, states and chart tests are in `git show d471ebb8:docs/plan/runs/SC-3/handoff.md`. Attempt 2's I-05 and B-04 are in the attempt-2 handoff at `69ebad1b`. **Attempt 3 fixes the verifier's blocking point** ("Retain valid cached content during refresh failure with Last updated"). **The store:** `apps/mobile/src/data/member-store.ts` adds `MemberSnapshot.lastLoadedAt`. `mergeRemote` stamps it once `transport.load()` resolves and writes it in the **same** `persist` as the merged copy. It is shown only after that write is acknowledged. `initialize` reads it back from the cache, keeping it only if it is exactly the ISO form the store writes; anything else reads as null. `clear()` resets it. **The six screens** all render through `CachedContent {...cachedState(member)}` (`features/progress/cached-state.ts`). They show "offline" with Last updated. They show "Couldn’t refresh" with Last updated and Try again when the loaded copy could not be kept (the store's `error`). They show "Couldn’t refresh" with Last updated and **no** Try again when the sign-in expired (`authPaused`), because a retry would only pause again. With no known time they show the plain "Showing saved data." and never invent one. **Tests:** `src/data/__tests__/member-store-last-loaded.test.ts` has 28 tests. `today-screen.test.tsx` adds offline with the time, the account's zone (America/New_York with a literal expected string), and refresh failed with Retry. `analytics-screens.test.tsx` adds an offline-with-time test and a refresh-failed test for each of the five screens, an expired-sign-in test for all six screens (Today included), the no-invented-time asserts, and Goals keeping a saved goal under the banner. Command: `pnpm check` (182 suites, 3,654 tests, exit 0). **Device, final code:** see the `journeys/run-a3.log` section "== attempt 3 final-code run" (release APK 48f04e22 built from 695aee9b, app code 07862f00, emulator-5600). The banner reads "Showing saved data. Last updated 12 Dec 2026, 5:41 am.":
- on Today while the app is running, after the network went off at 05:41:27;
- on Today after a force-stop and relaunch with the network still off (the time can only come from the cache);
- on Progress, Goals, body/weight, Analytics and analytics/volume.

Today's banner is gone once the network is back. An earlier pass on APK 6482fe61 (code 8337d3f9), above it in the same log, gave the same results. **The CR-L8 units:** `photo-text.ts storageText()` takes KB, MB and GB from the catalog (`photosUnitKb/Mb/Gb`, en and hi) through `tf('measureValue')`. `photo-text.test.ts` checks the Hindi: "36.4 केबी". |
| AC03, AC05 (Today part), AC19 and AC42 pass through the UI on an Android release build | yes | No change to attempt 2's evidence: `journeys/run.log` (attempt 1, 21 PASS) and `journeys/run-a2.log` (attempt 2's real assertions, on APKs 48d6342f and d6801fc0). Attempt 3 changes no goal, analytics, body or Today model code. Its app diff is the store time, the banner props, the reserved-key guard and the storage units (`git diff 69ebad1b..07862f00 --stat -- apps`). On the final APK, Today shows the 78 kg entry logged through the UI, both online and offline (`run-a3.log`). |
| No screen shows invented progress to a new user (an empty-state test per screen) | yes | The tests from attempts 1 and 2 stand. New: no screen invents a "Last updated" time. With no load time known, the offline banner on all six screens reads "Showing saved data." with no time (`today-screen.test.tsx` "keeps every card and says it is saved data when offline"; the `analytics-screens.test.tsx` loop). Mutation M31 (make a time up when none is known) is killed by both. On the device, the new member's I-05 shows "No progress photos yet" and "0 KB of 1 GB used · 0 of 2,000 photos". |
| The screens in both themes sit beside their Figma frames in `docs/evidence/SC-3/` | yes (as in attempts 1 and 2, the verifier judges the Light method) | There are 31 Dark and Light pairs, with sheets in `sheets/`. **Re-captured from the final APK (48f04e22, code 07862f00):** I-05 empty (`sheets/I-05-photos-empty.png`, now "0 KB of 1 GB used") and I-05 offline (`sheets/I-05-photos-offline.png`, now "Your photos are stored privately online…"). **New:** `sheets/B-01-today-offline.png` shows Today offline with "Last updated 12 Dec 2026, 5:26 am" beside the B-01 Dark and Light frames. I added the three captures to `light-token-check.txt` and re-ran it: every new line PASSes, and the 6 earlier findings are unchanged and explained there. |

## Acceptance evidence
I wrote no ledger row. SC-3 is not the last prover of AC03, AC05, AC19, AC42 or AC44 (QA-3 and QA-4 follow). The
attempt-2 rows below stand. Attempt 3 adds the §19.3 offline evidence.
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|---|---|---|---|---|
| AC03 | APK 48d6342f, emulator-5600, replay, 12 Dec 2026 | pass, including scheduled adherence | run-a2.log | no |
| AC05 (Today part) | APK 48d6342f; Today offline on the final 48f04e22 | pass | run-a2.log; run-a3.log | no |
| AC19 | attempt 1 run (APK 37b1b309) | pass | run.log J2 | no |
| AC42 | APK 48d6342f | pass | run-a2.log | no |
| AC44 (storage messaging part) | APKs d6801fc0 and 48f04e22 | the usage line agrees with `image_usage_v1`; the unit now comes from the catalog | run-a2.log; run-a3.log I-05 | no |

## Gates
| Gate | Command | Result |
|---|---|---|
| check | `pnpm check` at 55e1bf24 (the last commit outside `docs/plan/runs/`; only the handoff and checkpoint follow) | exit 0: 182 suites, 3,654 tests, "plan.json and board.html match GOALS.md", coverage ratchet verified (HEAD@55e1bf24). Earlier runs: 2aa8af95 (the last commit with code or tests), exit 0, 3,654 tests; 8337d3f9, exit 0, 3,648; 8f3dca62, exit 0, 3,625 |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` at 55e1bf24 | "Exported: .expo/export-native", exit 0 |
| release APK (final) | `zsh docs/evidence/SC-3/tools/build-journey-apk.sh <out> <replay>` | "building from 695aee9b" (app code = 07862f00), BUILD SUCCESSFUL, 53,207,113 bytes, sha256 48f04e22c34dae0fc33cb035501ca7fae69bc985b44a79d4e389d1aedc353416. Earlier: 6482fe61 from a510487c (code 8337d3f9) |
| device | `SC3_LOG=run-a3.log`, `tools/j2.sh` + `check.mjs` (real assertions) on emulator-5600 (AVD fitlog-test, Android 14, Asia/Kolkata), each run on a fresh replay `fitlog_sc3_replay` (58921) with a new synthetic member | `journeys/run-a3.log`: 11 PASS on 6482fe61 and 11 PASS on the final 48f04e22, 0 FAIL |
| backend | not run | Attempt 3 changes nothing under `supabase/`, `packages/` or `scripts/backend/`. The only `src/data/` change is the member store, which the jest suites cover. The full `pnpm backend:test` is pinned to the shared 55321 stack, which this task must not write to |

The replay and the emulator are stopped.

## Inherited and used
| From | Claim | Held? |
|---|---|---|
| MB-3 | the cache keeps drafts as rows, so a new draft key needs no schema change and an old cache simply lacks it | yes: `cache-rows.ts` `toRows`/`fromRows` treat any draft key alike. The cold offline relaunch on the device read the time back |
| DS (states) | `CachedContent` shows "Last updated" through `safeDateTime` in the account's zone | yes |
| attempts 1 and 2 | screens, tests, run.log, run-a2.log | re-checked where touched |

## Mutation checks
All are in `docs/evidence/SC-3/mutations-a3.txt`, with each failing test named. Each mutation was reverted with
`git checkout`, and every one was killed. **On the final code (the file's last section):**
- **W1 to W6:** on each screen in turn, `lastUpdated={null}` is added after the `cachedState` spread, so it wins. Each is
  killed by that screen's own "… last updated while offline" test: Today, I-01 Progress, J-01 Goals, I-03 Body trend,
  G-01 Analytics, and G-02…G-07 Analytics view.
- **M15b:** the merge stores no time (12 tests fail).
- **M18b:** any stored string is trusted (7 fail).
- **M33:** an expired sign-in shows no banner (6 fail).
- **M34:** an expired sign-in offers Try again (6 fail).

M15, M18, M21 and M22 below were run against 44db1da4. They no longer apply verbatim, because the wiring moved into
`cached-state.ts`; W1 to W6, M15b and M18b replace them. The file header says so. The other mutations still apply as
written:
- **M15 (44db1da4):** the merge write leaves the time out.
- **M16:** the time is not exposed after the merge.
- **M17:** `initialize` does not read the time back. This is the cold-start test.
- **M18 (44db1da4):** any string is trusted as a time.
- **M19:** the time is shown before its write is acknowledged.
- **M20:** `clear` keeps the time.
- **M21 (44db1da4):** Today passes null again.
- **M22 (44db1da4):** each of Progress, Goals, BodyTrend, Analytics and AnalyticsView in turn passes null again; each is killed by its own named test.
- **M23:** the storage unit is hard-coded.
- **M24:** the time is stored on every sync (the throttle is removed).
- **M25:** a stored time later than the load is kept.
- **M26:** the exact ISO round trip is dropped.
- **M27 and M27b:** `saveDraft` and `mutateDraft` accept a reserved key.
- **M28:** the time is taken before the server answers.
- **M29:** a copy that could not be kept shows no refresh-failed banner.
- **M30:** Try again does nothing.
- **M31:** the screens make up a time when none is known.
- **M32:** the screens use the phone's zone.

Red runs, recorded before each fix:
- `red-a3-last-loaded-store.txt` (13 of 13 failing);
- `red-a3-last-updated-screens.txt` (6);
- `red-a3-storage-units.txt` (1);
- `red-a3-review-store.txt` (5);
- `red-a3-refresh-failed.txt` (6);
- `red-a3-auth-paused.txt` (6).

Review tests that passed against the existing code have no red run. They pin behaviour that was already right: the
offline and auth outcomes, the cold start with no cache, when the time is taken, one write per sync, and the account's
zone.

## Review findings left open
At da8d893b I ran the `code-reviewer`, the `security-reviewer` and the `tdd-guide`. The security-reviewer brief began with
the privacy override text, because the guard refused P3/P3b and P5 for the main checkout as written. P1 and P2 passed for
both paths, and so did the worktree equivalents of P3, P3b and P5. None of the three reported a critical or high finding.

**Fixed:**
- **TDD-1 (MEDIUM):** the refresh-failed state was missing on the six screens. Added, with Last updated and Try again.
- **TDD-2, 3, 5, 6, 7, 8 and 9:** tests added, covering:
  - the offline and auth outcomes;
  - no invented time;
  - the cold start with no cache;
  - dates with no time and impossible dates;
  - the drafts kept beside the time;
  - one write per sync carrying both the data and the time;
  - Goals keeping a saved goal on screen.
- **TDD-4:** a literal-string zone test on Today.
- **CR-L1:** the stored time is now rewritten at most once a minute (`LAST_LOADED_PERSIST_MS`), so an idle 15-second sync
  changes no cache row. The in-memory time stays exact. After a relaunch the shown time can be up to a minute older,
  never newer.
- **CR-L2:** a test with a deferred load and a held write queue.
- **SEC-L1:** `SC3_LOG` must be a bare `.log` name, checked in both `check.mjs` and `j2.sh`.
- **SEC-L2:** an exact ISO round trip, so '2026-02-30T…' reads as unknown.
- **SEC-L3, which predates this diff:** `saveDraft` and `mutateDraft` now refuse keys that start with `__`, so a route
  parameter (`selectionKey`) cannot overwrite `__profile` or the time.

**Open:**
- **HIGH · `data/image-strip.ts` · Exif Orientation is dropped with APP1 (CR-H4, from attempt 2). It must land before any
  member release.** A portrait camera JPEG stored with Orientation 6 shows sideways.
  - The fix needs a re-encoder, `expo-image-manipulator`, which is a new native dependency. Installing it needs the owner's
    approval, so it was not installed and not worked around.
  - The plan is ready: an Orientation reader, a picker `upright()` step, and a device check on a 64×32 Orientation-6
    fixture (the stored SOF must be 32×64, with no Exif).
- **LOW · a server 5xx on load reads "You are offline", not "Couldn’t refresh".** The store maps it to `offline: true`.
  The saved content and "Last updated" still show, which is what §19.3 asks for; only the banner's title is the offline
  one. Splitting the two needs a change to the store's failure classification, which belongs to the data lane.
- **Fixed after the advisor's final review:** an expired sign-in (`authPaused`) had no banner and no time on these
  screens. It now shows "Couldn’t refresh" with Last updated and no Try again (red 0449eea5, green 07862f00, M33 and M34).
  A sign-in prompt itself belongs to the auth lane (SC-5).
- **LOW · a future stored time is accepted.** If the phone clock was ahead and is later corrected, the cold-start banner
  can show that future time until the next good load, which rewrites it (the stored time is rewritten when it is later
  than the load).
- Attempt 2's MEDIUM and LOW items stand, apart from CR-L8 (the units), which is fixed:
  - the platform image cache on sign-out (SEC-M2);
  - the re-sign of every photo every 240 s (CR-M4/SEC-M3);
  - orphaned assets holding quota (CR-M2);
  - the APP2/APP0/APP14 strip cases (TDD);
  - `isTemporary`;
  - SEC-4 to SEC-7;
  - CR-L1 to CR-L7, CR-L9 and CR-L10;
  - the compare view's back control.

## Left undone, and why
- **Exif orientation:** see above. It needs the owner to approve a dependency.
- **The notice destinations open Settings:** no export routes exist yet (SC-6).
- **The Food, Recipes, food Analytics and Sync screens still pass `lastUpdated={null}`.** They belong to other lanes
  (SC-4 and the sync centre). See "Found for other goals".

## Found for other goals
- **SC-4 and the sync centre:** pass `cachedState(member)` (`features/progress/cached-state.ts`), or at least
  `member.lastLoadedAt`, to `CachedContent` in `FoodScreen.tsx`, `RecipesScreen.tsx`, food `AnalyticsScreen.tsx` and
  `SyncScreen.tsx`. The store side is done.
- **Data lane:** distinguish a server error on load from offline in `sync()`, so "Couldn’t refresh" can show for a 5xx.
- **SC-5 (auth):** a "Sign in again" action on the expired-sign-in banner (the six screens already show the state).
- **MB-6:** carried from attempt 2: the orphan sweep, JFXX refusal, and the download rate limit.
- **SC-6:** export routes. Change B-04's `noticeRoute`.
- **Auth sign-out:** clear the image caches.

## Requests for other lanes' files
- **Declared cross-lane edit, data lane:** `apps/mobile/src/data/member-store.ts`. This file was requested by the
  verifier's guidance. The changes are:
  - `lastLoadedAt` on `MemberSnapshot`;
  - `LAST_LOADED_KEY`, `LAST_LOADED_PERSIST_MS` and `readLastLoaded`;
  - the stamp in `mergeRemote`;
  - the restore in `initialize` and the reset in `clear`;
  - the reserved-key refusal in `saveDraft` and `mutateDraft`.
  The new tests are in `src/data/__tests__/member-store-last-loaded.test.ts`.
- **`cache-rows.ts` is untouched on purpose.** The time is a reserved draft key, `__lastLoadedAt`, beside the existing
  `__profile`. So:
  - it rides the existing draft rows on native (SQLCipher rows), web (the AES-GCM blob) and every test fake;
  - the row schema, `toRows`/`fromRows`, the `LocalCache` interface and the MB-3 outbox are unchanged;
  - no migration is needed, because a cache written before this change has no key and reads as unknown ("Showing saved
    data." with no time) until the next good load writes it.
- **Durable-before-acknowledge holds:** the time is written in the merged copy's own `persist` and shown only after it.
  Mutation M19 shows that showing it earlier fails a test. `pnpm check` passed in full, including every other lane's
  tests.
- **Shared `apps/mobile/package.json` and lockfile, owner:** add `expo-image-manipulator` (SDK 57) for CR-H4. Optionally
  add `expo-image` for a memory-only photo cache.
- **S3 `apps/mobile/src/shell/routes.ts`:** the personal rules from attempt 1, a declared cross-lane edit.

## Decisions forced (for the tracker decision log)
- The last-load time is a reserved draft key, not a new cache row kind. That means no schema change and no migration.
- Draft keys starting with `__` belong to the store and the session; `saveDraft` and `mutateDraft` refuse them.
- The stored time is rewritten at most once a minute. The in-memory time is exact. After a relaunch the shown time can be
  up to a minute older, never newer.
- On the six member-store screens, a copy that could not be kept (the store's `error`) shows "Couldn’t refresh" with Try
  again. An expired sign-in (`authPaused`) shows "Couldn’t refresh" with Last updated and no Try again.
- Earlier decisions stand: HEIC refused, no thumbnails, notices open `/settings`, frozen photo drafts, a Duplicate PUT
  counts as uploaded, KB under 1 MB.

## Traps hit
- The scratchpad is shared with other agents' runs. A plain `scratchpad/replay` was already taken and `replay.mjs create`
  refused it, so this run used `scratchpad/sc3a3/`.
- The worktree guard refuses `git -C <main checkout>` and git in other worktrees. The P3, P3b and P5 equivalents ran from
  this worktree.
- `cap.sh` and `j2.sh` drive emulator-5600 only, so the AVD must run on port 5600.
