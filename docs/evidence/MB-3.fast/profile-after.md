# MB-3.fast profile after the change (diagnostic, not a pass or fail run)

18 Dec 2026, CPH2381, release build of the changed store plus timing marks (`tools/profile-instrumentation-after.patch`,
applied for this run only). Raw lines: `profile-after-raw.log`; figures by `tools/profile-analyse.mjs`. Compare `profile.md`.
The marks add a little, so these totals sit a few ms above the unmarked runs (mean 27.7 ms here, p50 about 29 ms unmarked).

| Phase of one `logSet` (n = 200)                                              | before (mean) | after: mean | p50  | p95  |
| ---------------------------------------------------------------------------- | ------------- | ----------- | ---- | ---- |
| Whole `logSet`                                                               | 86.1          | 27.7        | 28.8 | 32.4 |
| Set and operation validation, rest, serial queue                             | 3.4           | 3.4         |      |      |
| Session check (`parseSession`, was `sessionSchema.parse`)                    | 29.3          | 1.2         | 1.2  | 1.7  |
| Row planning (was `toRows` + `changesBetween` + map rebuild, 27.7)           | 27.7          | 5.7         | 5.9  | 7.9  |
| Database: one statement with the sync (was BEGIN + 2 upserts + COMMIT, 25.0) | 25.0          | 16.4        | 17.1 | 19.5 |
| Listener notification                                                        | 0.1           | 0.1         | 0.1  | 0.2  |

Two findings behind the numbers. First, the session check was dominated not by the exercises and sets but by the time zone
test in the domain schema (`new Intl.DateTimeFormat`, about 25 ms on this phone on every parse): the first change cut the
check from 29 to 26 ms, remembering a passed zone name cut it to 1.2 ms. Second, the phone's CPU clocks down between commits
1.1 s apart: the first commit of a run costs 3 to 8 ms and later ones 28 ms for the same work, so what is measured is cold-core
time, which is why removing work (not only hops) mattered.
