# QA-3 checkpoint (attempt 1, updated 19 Dec after session 2)

Branch plan/qa-3. Commit per step; resume here.

| Box | State |
|-----|-------|
| 1 member scenarios on release build | NOT DONE: needs phone runs (AC01-03, 05, 14-19, 38, 42, AC04 manual, AC29-32 member parts). Only AC01/14/38 flows exist |
| 2 a11y audit | jest part done (docs/evidence/a11y-audit.md dated section, auth/Today/logger tests, 3 mutation files). Device TalkBack/200%/Reduce Motion rows open |
| 3 perf (p95, cold start, download) | NOT DONE: needs phone and a non-journey release build |
| 4 DEC-13 no invented data | done: no-invented-data.test.ts (16+1), evidence md, ledger row written (pass 2026-12-19), build --check ok |
| 5 PRD 23.1 / DEC-12 | done (df3632d3); owner edits PRD.md in main, integrator may be refused ff |
| 6 SC-1 first-set weight | done in jest: 7 tests, 7/7 mutants; phone proof pending |
| 7 D17 parking | done: native + web (web fixed after review), 10/10 + web 3/3 + erasure wiring 4/4 mutants; phone journey not written |
| 8 keyboard | done in jest (Screen + auth screens, 7/7 mutants); phone capture pending |
| 9 flows match screens | flow fixes made (journey-drift.md); no phone run yet |

Reviews run (code, security, tdd): findings fixed: Screen safe-area mock in 19 suites (full jest 273 suites green), web park merge, erasure wiring tests, port block range, stepper tests, Screen inset tests, font-scale tests, 48 dp audit strictness. Open items in the handoff.

Environment: JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home, ANDROID_HOME=$HOME/Library/Android/sdk.
Replay: running, fitlog_qa3_replay on 629xx at /private/tmp/fitlog-qa3-replay. Stop at end: `node docs/evidence/QA-3/tools/replay.mjs stop /private/tmp/fitlog-qa3-replay`.
APK: /private/tmp/fitlog-qa3-apk/fitlog-journeys-arm64-v8a.apk is STALE (built at 8ef5e2e1); rebuild: node scripts/journeys/build-apk.mjs (see build-apk flags) after the last app change.
Phone: unlocked at 19 Dec ~08:0x (isKeyguardShowing=false); lock free. Run: zsh docs/evidence/QA-3/tools/phone-run.sh /private/tmp/fitlog-qa3-results --apk <apk> --stack-dir /private/tmp/fitlog-qa3-replay --only AC01
Next: rebuild APK, run AC01 on phone, fix flows, then keyboard/D17 journeys, perf, handoff.
