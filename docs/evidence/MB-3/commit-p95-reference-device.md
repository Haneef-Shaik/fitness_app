# MB-3.perf durable commit p95 on the reference device (worst of three runs)

> **Reference device run.** Meets the bar on the reference device: p95 is under 100 ms over at least 200 commits in 20 sessions.

> **Result of MB-3.perf: the worst of three runs is run 2, p95 34.5 ms.** This file is run 2's generated record, kept as the result file because the card keeps the worst of the three. Runs 1 and 3 are in `commit-p95-reference-device-run1.md` and `-run3.md`, untouched.

## The three runs

18 Dec 2026, OnePlus CPH2381 (Android 14, API 34, OxygenOS build `CPH2381_14.0.0.3000(EX01)`), serial `f24d6dbc`, one release benchmark APK
(application id `com.fitlog.app.bench`, Hermes, minified, `EXPO_PUBLIC_COMMIT_BENCHMARK=1`, SHA-256
`78d6ab7247512c13e08b1673d4e0a71d14e004af1f8e6d28dfc9fb74181787c4`) built from commit `90696847` (branch `plan/mb-3-perf`, branched from main, which carries
the MB-3.fast store). The app was uninstalled and reinstalled before each run, then the harness `scripts/perf/commit-p95.mjs` ran unchanged
(200 commits in 20 sessions per run, heavy member, 1100 ms between commits). Battery 100 percent on USB, screen on and unlocked
(`svc power stayon usb`, restored afterwards), battery saver off, nothing else in the foreground, run by an agent on the phone
(no person at the phone, no security or verification setting changed, no Play Protect prompt appeared).

| Run | Started (UTC) | Host load average before / after (1 min) | p50 | **p95** | p99 | max | File |
|---|---|---|---|---|---|---|---|
| 1 | 17:38:35 | 2.61 / 2.81 | 28.5 ms | **32.8 ms** | 47.1 ms | 78.6 ms | `commit-p95-reference-device-run1.md` |
| 2 (worst) | 17:44:19 | 2.72 / 5.37 | 29.1 ms | **34.5 ms** | 48.6 ms | 77.8 ms | this file, `commit-p95-reference-device-run2.md` |
| 3 | 17:48:25 | 5.00 / 3.14 | 28.9 ms | **33.1 ms** | 42.3 ms | 71.3 ms | `commit-p95-reference-device-run3.md` |

Host load stayed under the limit of 8 (peak 5.37 over a minute, the Mac only drives adb; the phone runs the benchmark on its own).
Every run: 200 commits, 20 sessions, 200 set commits found in the durable outbox after the run (the harness refuses a run where these differ).
The figure is stable within 1.7 ms across runs and matches the MB-3.fast measurement on the same phone (32.3 to 34.6 ms, `docs/evidence/MB-3.fast/after.md`).

**What this proves, and what it does not.** This is the store's time from `logSet` called to the durable acknowledgement (the NF-01 data-layer share):
**34.5 ms against a bar of 100 ms**. It does not include the tap handler or the render; tap to durable through the UI is SC-1.perf's box on the same
phone. The bar, the sample and the harness are unchanged.

Run 2's record below was generated 2026-12-18T17:48:11.797Z by `scripts/perf/commit-p95.mjs` from the raw log lines in the appendix.

## Result

| Measure | Value |
|---|---|
| Commits timed | 200 |
| Workouts (sessions) | 20 |
| p50 | 29.1 ms |
| **p95** | **34.5 ms** |
| p99 | 48.6 ms |
| max | 77.8 ms |
| mean | 28.2 ms |
| min | 2.5 ms |
| Sample size bar (200 commits, 20 sessions) | met |
| p95 under 100 ms | yes (Reference device run) |

## Method

- Time measured: `store.logSet(...)` called to resolved. The store resolves only after the encrypted cache write has finished, so this is the time to the durable acknowledgement. Timer: `performance.now()` around that one call.
- Real code: the production `createMemberStore` and the production SQLCipher cache (`cache.native.ts`), unchanged. Offline, so every commit stays in the outbox, as in a gym with no signal.
- History before the first commit: 238 exercises, 500 foods, 120 completed workouts of 18 sets, 600 meals, 90 body entries. Data in the cache: 2204 KiB at the start, 2719 KiB at the end.
- 20 workouts of 10 commits, 1100 ms between commits, each commit a different set so the double-tap guard never drops one. A commit that was not queued stops the run.
- Check after the run: 200 set commits found in the durable outbox, equal to the 200 timed.
- Percentiles: nearest rank, recomputed by the script from the raw samples.

## Device and build

| Item | Value |
|---|---|
| Device class | reference |
| Named as the reference device | OnePlus CPH2381 |
| Model | OnePlus CPH2381 |
| Android | 14 (API 34), arm64-v8a |
| Serial | f24d6dbc |
| Emulator | no |
| Package | com.fitlog.app.bench |
| Release build (not debuggable) | yes |
| App version | 0.1.0 |
| APK SHA-256 | 78d6ab7247512c13e08b1673d4e0a71d14e004af1f8e6d28dfc9fb74181787c4 |
| Run started | 2026-12-18T17:44:19.772Z |

## Appendix: raw log lines

```
FITLOG_MB3_COMMIT_BENCHMARK meta {"config":{"sessions":20,"commitsPerSession":10,"pauseMs":1100,"history":{"exercises":238,"foods":500,"completedSessions":120,"setsPerSession":18,"meals":600,"bodyEntries":90}},"cacheBytes":{"start":2257148,"end":2784207},"durableCommits":200,"startedAt":"2026-12-18T17:44:19.772Z","count":200}
FITLOG_MB3_COMMIT_BENCHMARK samples [[1,1,2.4950000047683716],[1,2,2.758332997560501],[1,3,12.97307300567627],[1,4,49.23614600300789],[1,5,16.339062988758087],[1,6,29.483021020889282],[1,7,27.621614009141922],[1,8,29.17864501476288],[1,9,26.092240005731583],[1,10,30.89697900414467],[2,1,7.4484889805316925],[2,2,26.56734400987625],[2,3,27.6820829808712],[2,4,23.454686999320984],[2,5,13.076406985521317],[2,6,27.80937498807907],[2,7,27.82921901345253],[2,8,28.68572899699211],[2,9,28.377396017313004],[2,10,40.98776099085808]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[3,1,11.894634991884232],[3,2,26.691874980926514],[3,3,29.10624998807907],[3,4,37.07598999142647],[3,5,27.540155977010727],[3,6,28.39989599585533],[3,7,29.182760000228882],[3,8,33.886407017707825],[3,9,30.496719002723694],[3,10,28.944843977689743],[4,1,16.854844003915787],[4,2,23.286145985126495],[4,3,28.59468799829483],[4,4,26.106718987226486],[4,5,28.43630200624466],[4,6,28.73505198955536],[4,7,26.435416996479034],[4,8,77.79286500811577],[4,9,28.854635000228882],[4,10,26.481875002384186]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[5,1,19.210624992847443],[5,2,27.180729001760483],[5,3,31.99906200170517],[5,4,29.455260008573532],[5,5,30.2185939848423],[5,6,27.85520902276039],[5,7,28.755832999944687],[5,8,28.889114022254944],[5,9,26.51849001646042],[5,10,28.9512500166893],[6,1,13.576978981494904],[6,2,30.008177995681763],[6,3,30.15125000476837],[6,4,30.6684889793396],[6,5,28.951875001192093],[6,6,29.06494700908661],[6,7,48.64140599966049],[6,8,28.99515599012375],[6,9,27.078697979450226],[6,10,30.732291996479034]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[7,1,11.452238976955414],[7,2,28.919478982686996],[7,3,26.82609298825264],[7,4,28.376979023218155],[7,5,28.721771001815796],[7,6,29.80052098631859],[7,7,27.09010401368141],[7,8,27.983749985694885],[7,9,31.114062011241913],[7,10,15.95203098654747],[8,1,16.04015600681305],[8,2,27.421302020549774],[8,3,32.28921800851822],[8,4,29.15744799375534],[8,5,29.363853991031647],[8,6,28.073646008968353],[8,7,31.930573016405106],[8,8,28.872916996479034],[8,9,31.888384997844696],[8,10,31.582082986831665]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[9,1,17.535625010728836],[9,2,33.01010400056839],[9,3,30.58296900987625],[9,4,28.739167004823685],[9,5,30.477135002613068],[9,6,29.115363985300064],[9,7,34.68671798706055],[9,8,30.279947996139526],[9,9,29.085364997386932],[9,10,32.392604023218155],[10,1,20.186667025089264],[10,2,28.791926980018616],[10,3,29.986770004034042],[10,4,32.80380201339722],[10,5,29.518281012773514],[10,6,30.03703197836876],[10,7,27.600677013397217],[10,8,26.715155988931656],[10,9,29.160730004310608],[10,10,32.15281301736832]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[11,1,10.839062005281448],[11,2,30.798698008060455],[11,3,27.679479986429214],[11,4,28.284271001815796],[11,5,27.795521020889282],[11,6,29.125572979450226],[11,7,30.30994799733162],[11,8,29.62796902656555],[11,9,31.064582973718643],[11,10,28.630832999944687],[12,1,18.37244799733162],[12,2,29.866301983594894],[12,3,29.32921901345253],[12,4,14.343542009592056],[12,5,30.13656198978424],[12,6,27.496562004089355],[12,7,28.394479990005493],[12,8,30.97885400056839],[12,9,30.53718799352646],[12,10,31.89614501595497]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[13,1,11.8143749833107],[13,2,31.565364003181458],[13,3,32.36474001407623],[13,4,30.121926993131638],[13,5,29.463176995515823],[13,6,29.024010986089706],[13,7,29.4979690015316],[13,8,30.07973900437355],[13,9,31.238072991371155],[13,10,29.6114059984684],[14,1,10.95677101612091],[14,2,34.47239500284195],[14,3,31.196301996707916],[14,4,31.0626560151577],[14,5,26.94208401441574],[14,6,31.389634996652603],[14,7,36.17953097820282],[14,8,30.744426995515823],[14,9,29.74192699790001],[14,10,27.226511001586914]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[15,1,24.733490020036697],[15,2,29.663071990013123],[15,3,26.60036399960518],[15,4,30.683801978826523],[15,5,30.940624982118607],[15,6,28.974583983421326],[15,7,33.14349001646042],[15,8,27.86083397269249],[15,9,30.04729199409485],[15,10,28.777969002723694],[16,1,11.756458014249802],[16,2,30.00671899318695],[16,3,41.01291599869728],[16,4,31.310416996479034],[16,5,27.790468990802765],[16,6,29.37635400891304],[16,7,25.790312975645065],[16,8,31.45041698217392],[16,9,28.428957998752594],[16,10,29.570156008005142]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[17,1,17.813489973545074],[17,2,28.630989998579025],[17,3,33.8622909784317],[17,4,26.44880199432373],[17,5,30.54213598370552],[17,6,29.555103987455368],[17,7,33.658230006694794],[17,8,31.027709007263184],[17,9,29.01927098631859],[17,10,29.358801990747452],[18,1,12.100780993700027],[18,2,28.402031004428864],[18,3,30.02124997973442],[18,4,30.316354006528854],[18,5,29.47249999642372],[18,6,31.22979199886322],[18,7,30.750988990068436],[18,8,28.54604199528694],[18,9,30.238749980926514],[18,10,35.18083298206329]]
FITLOG_MB3_COMMIT_BENCHMARK samples [[19,1,18.327082991600037],[19,2,33.66302001476288],[19,3,33.77239599823952],[19,4,28.536146014928818],[19,5,27.945938020944595],[19,6,32.90770801901817],[19,7,34.66093701124191],[19,8,33.48468801379204],[19,9,26.977708011865616],[19,10,30.506405979394913],[20,1,18.92536500096321],[20,2,31.383801996707916],[20,3,30.53489598631859],[20,4,30.82395899295807],[20,5,29.807967990636826],[20,6,28.307969003915787],[20,7,29.0606250166893],[20,8,32.82421898841858],[20,9,34.24151000380516],[20,10,30.343594014644623]]
FITLOG_MB3_COMMIT_BENCHMARK done
```
