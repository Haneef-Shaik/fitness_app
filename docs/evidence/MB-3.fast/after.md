# MB-3.fast after the change, side by side with the baseline

18 Dec 2026, OnePlus CPH2381 (serial f24d6dbc, Android 14), release build (Hermes, minified, `EXPO_PUBLIC_COMMIT_BENCHMARK=1`,
application id `com.fitlog.app.bench`), the same harness `scripts/perf/commit-p95.mjs`, the same heavy member, 200 commits in
20 sessions per run, three runs back to back, the worst counts. The after build is branch `plan/mb-3-fast` at the commit that
precedes this note's own commit (the store, cache and tests are identical to HEAD; only evidence files follow); it carries no
timing marks. The baseline build is the unchanged store at def95a7f.

|                                  | Run 1 p95 | Run 2 p95 | Run 3 p95 | **Worst p95** | p50 (worst run) | p99 (worst run) | Bar   |
| -------------------------------- | --------- | --------- | --------- | ------------- | --------------- | --------------- | ----- |
| Baseline (`baseline-run1..3.md`) | 102.9 ms  | 104.5 ms  | 107.0 ms  | **107.0 ms**  | 84.2 ms         | 116.8 ms        |       |
| After (`after-run1..3.md`)       | 34.0 ms   | 33.9 ms   | 33.6 ms   | **34.0 ms**   | 29.1 ms         | 38.2 ms         | 50 ms |

Store durable-commit p95 went from 107.0 ms to 34.0 ms (worst of three each) and meets the 50 ms bar with 16 ms to spare. Each
run records 200 commits, 20 sessions and 200 set commits found in the durable outbox after the run (the harness refuses a run
where these differ).

## Steps in between (so the figure is not a one-run accident)

| Change                                                                                               | Worst p95                                            | File                  |
| ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | --------------------- |
| Baseline                                                                                             | 107.0 ms                                             | baseline-run1..3.md   |
| One-statement write, row index, session children checked once                                        | 53.4 ms                                              | iteration1-run1..3.md |
| + time zone name tested once (the parse was still 26 ms, almost all of it `Intl.DateTimeFormat`)     | 34.4 ms (one run, replaced by the final build below) | iteration2-run1.md    |
| + session text in schema order, full-schema errors, retry after an uncertain write (review findings) | **34.0 ms**                                          | after-run1..3.md      |

## Where the time went after (diagnostic build with timing marks, `profile-after.md`)

Whole `logSet` mean 27.7 ms: store work before the write 5.3 ms, row planning 5.7 ms, the one statement with its sync 16.4 ms.

## What did not change

Durable before acknowledge: `logSet` still resolves, and listeners are still told, only after the cache write (the one
statement, which returns after the write-ahead log was synced; `PRAGMA synchronous = FULL` is now explicit). No batching, no
deferred acknowledge, no relaxed sync. The commit time measured here is that acknowledgement.
