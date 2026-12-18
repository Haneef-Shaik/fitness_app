# MB-3.fast baseline, before any change

Measured 18 Dec 2026 on the reference device (OnePlus CPH2381, Android 14, serial f24d6dbc, see `docs/evidence/devices.md`)
with the unchanged store at commit def95a7f (branch point), a release build (Hermes, minified; benchmark flag
`EXPO_PUBLIC_COMMIT_BENCHMARK=1`, application id `com.fitlog.app.bench`), by the existing harness
`scripts/perf/commit-p95.mjs` (procedure: `docs/evidence/MB-3/commit-p95-procedure.md`): heavy member, 200 commits in
20 sessions, 1100 ms apart, offline. Three runs back to back, the worst counts (procedure step 4).

| Run | p50     | p95          | p99      | max      | File             |
| --- | ------- | ------------ | -------- | -------- | ---------------- |
| 1   | 86.9 ms | 102.9 ms     | 139.4 ms | 144.3 ms | baseline-run1.md |
| 2   | 90.5 ms | 104.5 ms     | 114.9 ms | 158.1 ms | baseline-run2.md |
| 3   | 84.2 ms | **107.0 ms** | 116.8 ms | 152.5 ms | baseline-run3.md |

Worst of three: p95 107.0 ms against the MB-3.fast bar of 50 ms. SC-1 attempt 1 measured the same path at 111.8 ms.
Every run states the APK SHA-256 it measured.
