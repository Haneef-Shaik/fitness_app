# MB-3.fast profile of the baseline write path (diagnostic, not a pass or fail run)

18 Dec 2026, OnePlus CPH2381 (serial f24d6dbc), release build (Hermes, minified, `EXPO_PUBLIC_COMMIT_BENCHMARK=1`) of the
unchanged store plus timing marks only (`tools/profile-instrumentation.patch`, applied for this run and reverted; the
before and after runs carry no marks). Same harness workload: heavy member, 200 commits in 20 sessions, 1100 ms apart.
Raw lines: `profile-raw.log` (one `FITLOG_MB3_PROFILE` line per commit); figures by `tools/profile-analyse.mjs`.
The marks themselves add a little, so the total here (mean 86 ms) is a few ms above the unmarked runs.

| Phase of one `logSet` (n = 200)                                    | mean     | p50  | p95   | Where                                                                                                                                                       |
| ------------------------------------------------------------------ | -------- | ---- | ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Whole `logSet` (the harness figure)                                | 86.1     | 88.6 | 104.3 |                                                                                                                                                             |
| Wait in the store's serial queue                                   | 0.6      | 0.6  | 0.9   | `serialize`                                                                                                                                                 |
| Validate the new set                                               | 1.6      | 1.7  | 2.3   | `performedSetSchema.parse`, `validateSetForExercise`                                                                                                        |
| Rest calculation                                                   | 0.3      | 0.3  | 0.3   |                                                                                                                                                             |
| Build the operation                                                | 0.9      | 0.9  | 1.3   | `op()` with `operationSchema.parse`                                                                                                                         |
| **Re-parse the whole session with zod**                            | **29.3** | 30.6 | 36.7  | `sessionSchema.parse(session)` in `saveSession`: 18 exercises, each with its prescription, plus every earlier set, cloned and checked again on every commit |
| Hand over to the cache                                             | 0.4      | 0.4  | 0.5   |                                                                                                                                                             |
| **Rebuild every row of the member**                                | **11.7** | 12.3 | 16.0  | `toRows`: about 1680 rows walked per commit                                                                                                                 |
| **Compare with the stored rows**                                   | **5.1**  | 4.5  | 8.3   | `changesBetween`                                                                                                                                            |
| `BEGIN` (one native hop)                                           | 2.6      | 2.7  | 3.6   |                                                                                                                                                             |
| Two upserts (`runAsync`: prepare, execute, finalize = 3 hops each) | 12.7     | 12.8 | 16.2  | 2 rows, about 10 KB                                                                                                                                         |
| `COMMIT` (WAL, synchronous FULL)                                   | 9.6      | 9.1  | 13.6  | the one fsync a durable commit needs                                                                                                                        |
| **Rebuild the in-memory row map**                                  | **10.9** | 10.5 | 22.1  | `new Map(next.map(...))` over 1680 rows                                                                                                                     |
| Listener notification after the write                              | 0.1      | 0.1  | 0.1   | `notify`                                                                                                                                                    |

What it says: of the 86 ms, 29 ms is validation of data that did not change, 28 ms is JavaScript that walks the whole
member to find the two rows that changed, 25 ms is native (3 of which are the transaction, 13 the per-row hops, 10 the
fsync). Only about 10 ms is the durable write itself. Nothing points at SQLCipher key derivation, JSON serialisation (the
entity text is cached) or the listeners.
