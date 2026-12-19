# Handoff — AP-2.relink · Relink a finished workout to its planned day        attempt 1 · plan/ap-2-relink · see `git log -1` (handoff commit on top of 2a2a92d4)

**Outcome claimed.** A finished workout can be moved to another planned day through a new `session.relink` command (contract 0.13.0), with a preview, six screen states in English and Hindi, and the move proven on a disposable replay and on an Android release build on the OnePlus phone; all five boxes are met.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Behaviour-neutral split of `member-store.ts` as its own first commit, same export paths, no test edited/deleted/skipped, same test count before and after, no coverage threshold lowered, file under 800 lines | yes | Commit `4fb44928` (first on the branch) touches four non-test files only (`git show --stat 4fb44928`): `member-store.ts` 924 -> 775 lines (792 after the relink method), new `member-store-support.ts`, `-merge.ts`, `-session.ts`; it re-exports `LAST_LOADED_KEY`, `LAST_LOADED_PERSIST_MS`, `readLastLoaded` and the types. `docs/evidence/AP-2.relink/test-counts.txt`: 261 suites / 4861 tests before and after. Coverage threshold files have no diff against main. `docs/evidence/AP-2.relink/split-mutants.txt`: 30 of 30 member-store mutants killed (the mutation script's targets were re-pointed to the moved text in `57387ec7`, not in the split commit). |
| Contract first (SP3): `session.relink` (migration, version bump and snapshot, regenerated `database.types.ts`, fixture vectors, QA-9 inventory row), base revisions of session and target occurrence, refuses Cancelled / held by another non-deleted completed session / outside the PRD 6.3 window, resets the old occurrence (Pending if due today or later, else Missed), recomputes both weeks' adherence in one transaction | yes | `supabase/migrations/20261221090000_ap2_session_relink.sql` (sorts after `20261220090000`, unique; router differs from AP-1's by one branch: `docs/evidence/AP-2.relink/router-diff.txt`); `CONTRACT_VERSION 0.13.0`, `packages/domain/contracts/0.13.0.json` (sha256 `7aab5479…0d31`, in `manifest.json`; `private.contracts matches the persisted section of contract 0.13.0` in `docs/evidence/AP-2.relink/replay-verify.txt`); `apps/mobile/src/data/database.types.ts` regenerated against the replay; AC38 fixture `packages/domain/fixtures/ac38-occurrences.v1.json` gained six relink scenarios (17 in total); row in `docs/evidence/QA-9/rpc-test-inventory.md` (line 217, line references checked after Prettier). Domain: `relink.ts` shares the rules with the SQL. |
| Integration tests on a disposable replay: valid, ineligible, occupied (409 with review choices), stale revision (409), concurrent finish vs relink, another user's session refused, replayed command; every guard mutation-checked; AC38 fixture relink scenarios pass in TypeScript and in SQL | yes | `pnpm backend:test:replay-relink` on a fresh `fitlog_ap2relink_replay` (627xx): `AP-2.relink replay: all 13 suites passed on a fresh fitlog_ap2relink_replay`, including `relink passed, 12 checks`, `schedule passed, 32 checks` (the fixture in SQL), `db lint found no warning or error` (`docs/evidence/AP-2.relink/replay-verify.txt`). TypeScript: `ac38.test.ts` 19 tests and `relink.test.ts` 16 tests in the domain run (289 tests, coverage above floor). Mutation checks: `mutations-sql.txt` 33 of 33 caught, restored exactly; `mutations-domain.txt` 17 of 17; `mutations-client.txt` 27 of 27. Note: PostgREST answers SQLSTATE 40001 with HTTP 500; the app's "409" is the `conflict` class from `classifyOperationFailure`, so the suite asserts the SQLSTATE and the machine-readable hint (`relink-harness.mjs` `assertRefusal`). |
| Session detail screen: move to another planned day, preview each eligible day and the adherence effect, show 409 choices instead of overwriting, say what happens offline; screen tests for data, empty, offline, pending, conflict, rejected; all strings through `t()` in English and Hindi | yes | `RelinkSheet.tsx`, `RelinkStatus.tsx`, `relink-model.ts`, `SessionDetailScreen.tsx`; copy `apps/mobile/src/lib/i18n/relink-copy.ts` (`relinkEn`/`relinkHi`, spread into `en.ts`/`hi.ts`; the parity test covers every key; Hindi unreviewed, OW-13). `relink-screens.test.tsx` (19 tests: data, empty, offline, pending, conflict, rejected x6 server messages, Hindi), `relink-model.test.ts` (8), `member-store-relink.test.ts` (14), all in `pnpm check`: `Test Suites: 264 passed, Tests: 4902 passed`. Theme tokens only (the design-rules lint is part of `pnpm check`). |
| The relink half of AC38 runs as a journey on an Android release build (new flow under `journeys/flows/`, run linked in `docs/evidence/AP-2.relink/`) | yes | `journeys/flows/ac38-relink.yaml`, run on the OnePlus CPH2381 (f24d6dbc, Android 14), release APK sha256 `dc71cf06…7890` from `be6cd1f4`, `PASS: 1 passed, 0 failed`; server check clean (workout on the earlier day, later day Missed and free, exactly one accepted `session.relink` in the proxy log): `docs/evidence/AP-2.relink/journey-run/` (README, `summary.json`, `junit.xml`, `server.json`, `proxy-log.json`). A first attempt failed on the shared sign-in flow (keyboard covered Password on this phone), fixed in `journeys/flows/common/sign-in.yaml`, rerun passed; both are described in the README. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC38 (M, MS-5, open): Missed Monday vs Tuesday vs unscheduled; no double completion; delete or relink resets the occurrence | Disposable replay 627xx and the journey replay 586xx, release APK on CPH2381, 19 Dec 2026 | relink half proved (SQL, TypeScript fixture, phone journey) | `replay-verify.txt`, `journey-run/` | No. I am not the last prover (QA-3, QA-4 follow); the row is untouched. |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Check | `pnpm check` (final run, after the last code change) | exit 0: coverage ratchet verified, touched files Prettier-clean, typecheck, lint, domain 289 tests (lines 97.2551%, branches 94.2128%, functions 97.6623%), mobile `Test Suites: 264 passed, Tests: 4902 passed`, `plan.json and board.html match GOALS.md` |
| Backend | `node --test scripts/backend/*.test.mjs` | 233 pass |
| Backend, replay | `pnpm backend:test:replay-relink` (fresh replay, stopped afterwards) | `all 13 suites passed`, lint clean, contract matches 0.13.0 (`replay-verify.txt`) |
| Backend, shared stack | `pnpm backend:test` against 55321 | NOT run: it would test the shared stack, where this migration is not applied; applying it is the integrator's step. Only the unit part (233 pass) and the disposable replay were run. |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `Exported: .expo/export-native`, exit 0 |
| Journeys runner | `node --test scripts/journeys/*.test.mjs` | 68 pass |
| Journey | AC38 on the phone | PASS (above) |
| Privacy checks | P1 (exit 1, nothing), P2 (line 28), P3 (exit 1), P3b (line 28 on main), P4 (QA-2 `state Done`), P5 (exit 0) | all as required, so no privacy override was needed. P3 and P3b ran from this worktree (`git grep ... main`), because the shared checkout path is refused to a worktree agent. |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| AP-1 | The router `private.apply_member_operation` and the envelope pattern (advisory lock, `mutation_outcomes` replay, owner filters) | yes; the router differs by exactly the one new branch |
| MB-2 | Occurrence rules (`mayCount`, `statusAfterRelease`, `LATE_WINDOW_DAYS`, unique `one_completed_occurrence`, the transition trigger) | yes; relink reuses them |
| QA-11 | The journey runner on a release build with a fault proxy | yes, extended with a `prepare` hook; its sign-in flow needed a fix on a tall phone |

## Mutation checks
- SQL (`scripts/backend/mutate-relink.mjs`, `mutations-sql.txt`): 33 mutations of the migration (owner filters, stale revisions, window, zone, week start, old-day reset, replay, fingerprint, race), each caught by the check named for it; the race mutation is caught through the unique-index 23505.
- Domain (`scripts/quality/mutate-relink-domain.mjs`, `mutations-domain.txt`): 17 of 17, e.g. `a day before the planned day is accepted` -> `not ok 17 - AC38 fixture: relink-refuses-an-ineligible-day`; `a week ends on Saturday` -> `weekBounds is Monday to Sunday`. One survivor (`.max(2)` on the outcome weeks) was killed by a new assertion.
- Client (`scripts/quality/mutate-relink-client.mjs`, `mutations-client.txt`): 27 of 27, e.g. `Move workout works with no day chosen`, `the offline note is never shown`, `a conflict shows the pending panel and no choices`, `choosing another day keeps the conflicted move queued`. Four survived the first run and were killed by new tests (choice order, open move, week lines, the warning versus error icon).
- Split (`split-mutants.txt`): 30 of 30.
- Journey server check: `checkAc38` tests name each way the server copy can be wrong; the first phone attempt showed it failing on a move that never happened.

## Review findings left open
- medium · `apps/mobile/src/data/member-store-merge.ts` (`sessionsAfterDiscard`) · discarding a rejected or conflicted relink does not undo the local move; the reload after it (`store.sync()`) corrects it when online, but offline the workout stays on the target day on the phone until the next sync. `session.delete` and `session.update` discards behave the same way. Left because undoing needs the old link recorded with the command, and the payload is closed (exactly two keys) by the contract.
- low · `relinkReasonOf` reads the reason from the server message text with regexes although the SQL sets a `hint`; the store keeps only the message. A test ties each regex to the migration's message strings. Carrying the hint through `classifyOperationFailure` and the outbox is a change to the shared transport, so it is a request for another goal.
- low · `discardLocal` of a relink also drops operations queued behind it for the same workout (`withDependants`), without telling the member (same as every other reviewed operation).
- low · the server does not check that the target's programme or day is still active (an archived day still takes a relink).
- low · migration `20261221090000` casts `dep::uuid` outside the exception block (a malformed dependency raises 22P02, not 22023); same as the older definers.
- low · the replay lookup by operation id has no owner filter (other member's id answers "reused with different input", not "not found"); same pattern as the older definers, a random UUID.
- low · `docs/evidence/AP-2.relink/tools/replay.mjs` duplicates parts of `scripts/backend/replay-relink.mjs` with a weaker guard; it is an evidence tool and the guard-bearing script was used for the final run.
- low (tdd-guide) · tests not written: confirm with no day chosen, a 7-day-exactly case at the store level, Sunday-to-Monday week previews, precedence mutants (cancelled over window, same over cancelled), `relinkReasonOf(null)`.

## Left undone, and why
- No conflict journey on the phone (a day taken meanwhile); the box asks for the relink journey only, and the conflict path is covered by screen tests and the SQL suite.
- The red-first order is not recorded for the SQL suite, the UI components and the journey code: the domain rules (`f0f4386e`) and store tests (`a07ec660`) were committed red first; `RelinkSheet`/`RelinkStatus` were written before `relink-screens.test.tsx`, and the migration with its suites in one commit. The mutation files are the proof the tests can fail.
- `pnpm backend:test` was not run against the shared stack 55321 (the migration is not applied there; applying it is the integrator's step). The integrator should apply `20261221090000_ap2_session_relink.sql` and run `pnpm backend:test` and `pnpm backend:test:replay-relink`.
- Hindi strings are unreviewed (OW-13).

## Found for other goals
- `scripts/quality/mutate-logging-store.mjs`: a gym-outbox mutant ("a gym operation is sent under another account") has a target that no longer exists, so the script halts there. I added a `--files <text>` filter to run the member-store mutants and did not fix it.
- `apps/mobile/src/data/database.types.ts` regenerated against current migrations also picked up +181 lines from tables G14 left stale (`food_catalogue_aliases`, `food_source_off`, `food_source_usda`, `ComputedFields`); no relink-specific public signature changed.
- AP-1's evidence tool `mutate-client.py` anchors on `occurrences: archive` in `member-store.ts`, which moved to `member-store-merge.ts`.
- PostgREST maps SQLSTATE 40001 to HTTP 500 (and 23505 to 409); the app treats 40001 as its conflict class, so docs saying "HTTP 409" mean that class.
- The shared `common/sign-in.yaml` needed `hideKeyboard` plus a scroll on this tall phone; it is now safe for AC01 and AC14 as well (not rerun for them here).
- `build-apk.mjs` needs `JAVA_HOME` and `ANDROID_HOME` in the environment; the journeys README lists the tools but the script does not set them.

## Requests for other lanes' files
- Integrator (S8/backend): apply the migration to the shared stack, regenerate nothing (types already regenerated), and run the shared-stack backend suite.
- QA-3 / QA-4: add this journey to the AC38 closing runs; AC38 stays open.

## Decisions forced (for the tracker decision log)
- A relinked workout's `programme_id` and `day_id` follow the target occurrence (the workout counts toward that day's plan).
- A day held by an in-progress workout also counts as occupied (40001, hint `occurrence-occupied`).
- The window is measured from the workout's own start date in the occurrence's zone, never from today.
- The refusal hints are set server-side; the client maps its words from the message text (`relinkReasonOf`) until the transport carries hints.
- The journey seed plans the two past days with the service role, because no command plans a past day.

## Traps hit
- `member-store.ts` was exactly 800 lines after the first extraction (the limit is under 800); more helpers moved out.
- A plpgsql lint warning (`'{}'` cast to `date[]`) only showed in the full `pnpm backend:test:replay-relink`, not in the suite alone.
- Prettier changes shifted the line numbers the QA-9 inventory cites; re-checked after formatting.
- Relink scenarios in the SQL fixture need a fresh member each (adherence counts all of a member's occurrences).
- The soft keyboard covers the Password field on the CPH2381; the first phone run failed on it. The phone also needed to be unlocked by its owner (it showed a secure lock screen on the first attempt, and the run waited for it).
- `rtk` command rewriting and BSD `sed -i` cost several retries; edits were made with Python.
