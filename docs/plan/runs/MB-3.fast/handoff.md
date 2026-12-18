# Handoff — MB-3.fast · Durable set-commit path within budget on a phone attempt 1 · plan/mb-3-fast · see HEAD below

**Outcome claimed.** On the reference phone (OnePlus CPH2381, release build, the existing store-only harness, heavy member, 200 commits in 20 sessions) the store's durable-commit p95 fell from 107.0 ms to 34.0 ms (worst of three runs each), with durable-before-acknowledge unchanged and every fault test green.

## Done when

| Box                                                                                                                                                                                                                               | Met | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The store-only harness (`scripts/perf/commit-p95.mjs`) is run on a physical Android phone (the reference device in `docs/evidence/devices.md`) with the heavy member and recorded in `docs/evidence/MB-3.fast/` before any change | yes | `docs/evidence/MB-3.fast/baseline-run1.md`, `-run2.md`, `-run3.md`, summary `baseline.md` (p95 102.9 / 104.5 / 107.0 ms; the unchanged store at def95a7f, APK SHA-256 in each file). Committed first, as 9035ebf6, before any source change (`git log --oneline`: the baseline commit precedes every `apps/mobile/src` commit). `devices.md` "to be read" fields filled in the same commit.                                                                                                                                                                                                     |
| Store durable-commit p95 is 50 ms or less on that phone over 200 commits in 20 sessions on a release build, with the same harness                                                                                                 | yes | `docs/evidence/MB-3.fast/after-run1.md`..`-run3.md` and, after the write guard, `after-run4.md`..`-run6.md` (p95 32.3 / 34.6 / 33.8 ms, worst 34.6 ms), side by side in `after.md`: first set p95 34.0 / 33.9 / 33.6 ms, p50 29 ms, p99 38 to 42 ms, max 46 ms; each run 200 commits, 20 sessions, 200 set commits found in the durable outbox. Release build (the script refuses a debuggable one), built from source commit 92a64009 (the last commit that changed `apps/mobile/src`; HEAD differs only in docs). Each file states the APK SHA-256.                                           |
| Durable-before-acknowledge and the AC14 fault tests still pass, and listeners are notified in an order that is tested                                                                                                             | yes | `pnpm check` exit 0: 202 suites, 3946 tests, which include `outbox-faults.test.ts`, `outbox-hardening.test.ts`, `cache-native.test.ts` (fault cases kept, fake extended to a prepared multi-row statement and kept atomic). New `member-store-notify.test.ts` (5 tests): cache write, then listeners, then `logSet` resolves; a listener sees the commit already on disk; subscription order and unsubscribe; commits made together are told and resolved in order with their own counts; a failed write tells nobody and rejects. Notify-before-write and reversed-order mutations are killed. |

## Attempt 1, verifier follow-up (folded into this goal)

The verifier passed the goal (p95 32.1 / 34.1 / 32.8 ms on the phone) and found two things, both fixed here:

1. **Durability hazard.** `row-writer.ts` `transaction()` swallowed a failed ROLLBACK. If COMMIT and ROLLBACK both failed, a later write of 4 rows or fewer was an autocommit statement inside the still-open transaction and reported success uncommitted. Now a failed ROLLBACK marks the writer unusable: the original error is still what the failing write reports, and every later write, `clear()` and transaction on that connection rejects with "Local storage is in an uncertain state; restart the app" until the cache is opened again (a new connection and writer). Reads still work. Red test first (`cache-native.test.ts`, "a transaction that cannot be closed"): COMMIT fails, ROLLBACK fails, the next one-row commit, a removal write and `clear()` must reject; plus "the refusal ends when the cache is opened again" and "when ROLLBACK works the writer is not refused". Mutations killed: unusable flag not set, check removed from `commit`, check removed from `transaction`.
2. **Pinned the no-in-place-edit contract.** `member-store-frozen.test.ts` deep-freezes everything the store hands to `cache.write` and runs a whole workout (start, update, three sets, edit, delete, restore, rest, drafts, finish, sync, delete and restore workout). Mutation (in-place write to a handed-over array) throws a TypeError and fails the test.
   Re-measured on the CPH2381 from a rebuilt release benchmark APK at 9ee55827: `after-run4.md` to `after-run6.md`, p95 32.3 / 34.6 / 33.8 ms (worst 34.6 ms), 200 commits in 20 sessions each; earlier runs kept. `pnpm check` exit 0 (203 suites, 3950 tests) and the native export pass again. The phone was cleaned up afterwards (app uninstalled, stay-awake reset).

## Acceptance evidence

| Ledger row                                                                               | Run (build or environment, date)              | Result                                                                                   | Evidence                           | Row written here?                                                |
| ---------------------------------------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------- | ---------------------------------------------------------------- |
| NF-01 (set commit p95 <100 ms tap to durable, release build, 200 commits in 20 sessions) | CPH2381, release benchmark build, 18 Dec 2026 | store share p95 34.0 ms; tap to durable still to be measured through the UI by SC-1.perf | `docs/evidence/MB-3.fast/after.md` | no, not the last prover (MB-3.perf, SC-1.perf and others follow) |

## Gates

| Gate                                           | Command                                                                                                                                 | Result                                                                                                                                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard                                       | `pnpm check`                                                                                                                            | exit 0; 202 suites, 3946 tests pass; coverage ratchet verified, thresholds untouched                                                                                                                                                          |
| Coverage of touched files                      | `pnpm exec jest --ci --coverage` (apps/mobile)                                                                                          | row-writer 100/100, row-index 100/93.5, cache-rows 100/95, session-parse 96.6/100, cache.native 94.4/95.2 (statements/branches)                                                                                                               |
| Native export                                  | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` (run in apps/mobile) | exported, exit 0                                                                                                                                                                                                                              |
| Backend, database-free parts                   | `node --test scripts/backend/*.test.mjs`; `node scripts/backend/check-sql-sources.mjs`; `pnpm backend:lint`                             | 152/152 pass; 45 migrations, 0 new; `db lint found no warning or error` (zero findings). No SQL changed.                                                                                                                                      |
| Backend, database steps of `pnpm backend:test` | not run                                                                                                                                 | The brief says not to touch the shared 55321 stack; no `supabase/`, `packages/domain/`, `scripts/backend/` file changed and no verify script exercises the changed files. The verifier or integrator should run it where the stack is theirs. |
| Reviewer checks before the security reviewer   | P1 (exit 1), P2 (exit 0), P3 (exit 1), P3b (exit 0), P4 (QA-2 Done), P5 (exit 0)                                                        | all as required. P3 and P3b ran as `git grep ... main -- ...` inside the worktree, because the isolation guard refuses `git -C` on the main checkout; same ref, same result.                                                                  |

## Inherited and used

| From                            | Claim                                                                                                                                               | Held?                                                                                                                                 |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| MB-3 handoff                    | the store write path is one SQLCipher upsert per changed row inside a transaction on the keyed connection; harness in `scripts/perf/commit-p95.mjs` | Held: the harness ran unchanged. The write path was per-row `runAsync` (3 native hops each) in a BEGIN/COMMIT, as described.          |
| SC-1 triage                     | store write alone p95 111.8 ms on the CPH2381                                                                                                       | Held, remeasured: 102.9 to 107.0 ms.                                                                                                  |
| MB-3 comment in `cache-rows.ts` | "the cost of logging a set no longer grows with the size of the history"                                                                            | Not true on a phone: each commit walked all ~1700 rows in JS (28 ms) and re-parsed the whole session in zod (29 ms). Both fixed here. |

## What was slow, and what changed

Profile of the baseline on the phone (`profile.md`, mean 86 ms): 29 ms re-parsing the whole session with zod on every commit, 28 ms walking the whole member to find the two changed rows, 25 ms native (BEGIN, two `runAsync` of 3 hops each, COMMIT), about 10 ms of that the sync. Nothing pointed at key derivation, JSON serialisation or listeners.

1. `row-index.ts` (new) plans a write without walking lists whose array is the same one last written (the store replaces arrays, never edits them); a changed list is compared row by row. Property test against the full comparison.
2. `row-writer.ts` (new): up to 4 changed rows and no removals are one multi-row upsert run through a statement prepared once per row count (one native hop, autocommit, so atomic and durable when it returns). Larger writes and removals keep BEGIN/COMMIT, chunked at 100 rows. All content bound as parameters. `cache.native.ts` shrinks around it.
3. `session-parse.ts` (new): exercises and sets of a session are validated once and recognised by identity; the session's own fields are checked every call; the time zone name is tested once (the domain schema builds an `Intl.DateTimeFormat` per parse, about 25 ms here). Output is the full schema's, key order included.
4. `PRAGMA synchronous = FULL` made explicit (it was the default).
5. `member-store.ts`: five `sessionSchema.parse` calls became `parseSession` (net 0 lines; the file stays 800 lines).
   Durability: unchanged. No async or batched acknowledge, no relaxed sync.

## Mutation checks

Each guard broken on purpose, a named test failed (jest output `✕` line):

- row-index: identity skip removed → "does not walk a list whose array is the same one it saw last time"; seq compare dropped → "gives the same rows as the full comparison..."; unknown-kind removal off → "removes rows of a kind this version does not write".
- cache.native: index adoption after write removed → six cache tests ("writes only the rows that changed", "...one native statement", ...); index reset on a failed write removed → "a write whose answer was lost may have landed..."; `PRAGMA synchronous = FULL` removed → "asks for full synchronous commits..."; warm failure tolerated → "opens even when warming the statements fails...".
- row-writer: single-statement condition disabled (two variants) → "writes a set commit ... with a single statement run"; `KEPT_UP_TO` 4 to 8 → "writes up to four changed rows as one statement and five as one transaction"; `CHUNK` 100 to 1000 → "keeps every statement within 100 rows"; failed prepare kept → "a prepare that fails is not kept"; ROLLBACK error not swallowed → "when the rollback itself fails..."; `kept.clear()` removed → "finalizes its prepared statements when the cache closes".
- session-parse: identity check removed, `known.add(value)`, envelope parse removed, zone cache removed, failed zone cached, key order not restored, damaged-session fallback removed → each a named test in `session-parse.test.ts`.
- member-store: `notify` before `cache.write` → three notify tests; listeners reversed → "tells listeners in the order they subscribed".

## Review findings left open

- (closed by the follow-up) the in-place-edit contract is now pinned by `member-store-frozen.test.ts`; UI code that mutates store snapshots is still not covered.
- low · `cache-native.test.ts` · the SQL text (multi-row upsert, `(kind,id) IN (VALUES ...)`) runs only against a hand-written fake. The code-reviewer ran the same statements on a real SQLite 3.50.4 and they work (including a repeated key in one statement). A test on a real SQLite would need a dependency; the on-phone runs exercise the upsert on SQLCipher. Left.
- low · the first commit after an app launch with a mid-workout session loaded from disk validates its exercises once (a few tens of ms cold). `initialize()` now uses `parseSession`, so those objects are already checked at load; a session that arrives from the server is checked on its first save.
- low · `read()` seeds the index outside the write queue; unreachable in practice per connection ordering. Left.
- security-reviewer: no critical, high or medium. tdd-guide: boundary gaps (4/5 rows, chunk, failed prepare, warm, rollback, drafts undefined, operation reorder) filled in; a throwing listener after a durable write is not tested (not changed by this goal).

## Left undone, and why

- Tap-to-durable through the UI (SC-1.perf) and the final NF-01 figure (MB-3.perf): other goals.
- A 3-run cold-phone repeat with a reinstall between runs (procedure step 4): the three runs ran back to back on one install; the seed rewrites the cache at the start of each run.

## Found for other goals

- **MB-3.perf / SC-1.perf**: the store share is now 34 ms p95; SC-1's touch-to-handler was 59.9 ms p95, so tap to durable should land near 95 ms: close to the 100 ms bar, SC-1.perf must measure it.
- The phone clocks its cores down between commits 1.1 s apart: the first commit of a run costs 3 to 8 ms, later ones about 28 ms. Real gym use looks like the harness. Any extra JS work on the commit path (a render, the 1 s clock) is cold-core time.
- `initialize()` used to parse every saved session with the full schema, including a time zone test each: with 120 sessions that was seconds at launch on this phone. It is now milliseconds. Worth a launch-time measurement in QA-3 (not measured here).

## Requests for other lanes' files

- `packages/domain/src/models.ts` (domain contract lane): the `timezone` refine builds an `Intl.DateTimeFormat` on every parse (about 25 ms on the CPH2381). `session-parse.ts` remembers passed names so this goal does not depend on it, but other parsers (profile, programmes, operations) pay it. Memoising passed names inside the refine is a behaviour-neutral fix.

## Decisions forced (for the tracker decision log)

- A durable commit of up to four changed rows is one autocommit statement, not BEGIN/COMMIT; larger writes keep the transaction. Atomicity and the sync are the same (SQLite WAL, `synchronous = FULL`).
- Validated session children are recognised by object identity (immutability contract of the store), the same assumption the row-text cache already made.

## Traps hit

- RTK rewrote `git diff` output into a summary when redirected to a file; the first instrumentation patches were truncated and were regenerated with plain `diff -u` and checked with `patch --dry-run`.
- The harness filters logcat by its own tag, so profile lines had to be read from `adb logcat -d` right after the run; the next run clears the log.
- `jest` from the repo root runs no tests (no config there); run it from `apps/mobile`.
- A background `&` inside a backgrounded Bash call returns at once, so "task completed" did not mean the Gradle build had finished.
