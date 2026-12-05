# Durable commit: why the cache writes rows (MB-3)

**Both numbers below are indicative, emulator, not the reference device.** They decide a design question, not Done-when box 4.

| Run | Cache | Commits | p50 | p95 | p99 | max | File |
|---|---|---|---|---|---|---|---|
| Before | one JSON value for the whole member, rewritten on every commit | 200 in 20 workouts | 68.8 ms | **105.6 ms** | 161.7 ms | 223.0 ms | `commit-p95-emulator-before-row-cache.md` |
| After | one row per entity, operation and draft; a commit writes the rows that changed | 200 in 20 workouts | 14.1 ms | **20.6 ms** | 39.1 ms | 53.4 ms | `commit-p95-emulator.md` |

Same emulator (`fitlog-mb3`, Android 14 arm64, API 34), same heavy seeded member (238 exercises, 500 foods, 120 completed
workouts, 600 meals, about 2.2 MiB), same procedure, both Hermes release builds.

## Decision

The first run put p95 just over the 100 ms bar on emulated hardware, with a cost that grows with the member's history
(every commit re-serialised and re-encrypted about 2.5 MiB). A phone slower than the host the emulator runs on would be
further over. So the cache was changed, and the change is in this goal:

- `apps/mobile/src/data/cache-rows.ts`: the member as rows (`kind`, `id`, `seq`, `value`), a marker row so an empty member is
  not "missing", an object-identity text cache so an unchanged entity is not serialised again, and the diff between what is
  stored and what is to be stored.
- `apps/mobile/src/data/cache.native.ts`: one transaction per write on the one keyed connection (`BEGIN`/`COMMIT` on that
  connection; `withExclusiveTransactionAsync` stays banned), writes serialised, rolled back on failure, and the earlier single
  value split into rows on the first open in one transaction with its removal.
- The web cache (IndexedDB, AES-GCM) is unchanged and still writes one value. Box 4 is about the Android reference device;
  the web build is a convenience, not the logging surface.

The interface (`LocalCache.read/write/clear/close`) did not change, so the store and every screen are untouched by it.

## What is and is not shown

- Shown: on one emulator, the row cache takes p95 from 105.6 ms to 20.6 ms over the same 200 commits.
- Not shown: any figure for a physical phone. An emulator number is neither a pass nor a fail for box 4. The owner runs
  `commit-p95-procedure.md` on the reference device; the result goes to `commit-p95-reference-device.md`.
- Risk that remains: SQLCipher on a low-end phone with slow storage may cost more per transaction than on the emulator. If the
  reference run is over 100 ms, the next step is to profile the transaction (`PRAGMA synchronous`, WAL checkpoints) before
  touching anything else; the whole-member rewrite is already gone.
