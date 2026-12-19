# QA-3 checkpoint (attempt 1)

Branch plan/qa-3. Order: PRD, SC-1 bug, D17 parking, keyboard, flows, sweeps, a11y, perf, handoff.

| Box | State |
|-----|-------|
| PRD 23.1 / DEC-12 | done (commit df3632d3); owner has uncommitted edits to docs/PRD.md in the main checkout, so the integrator may be refused a fast-forward |
| SC-1 first-set weight | code, red test, mutation check done (docs/evidence/QA-3/sc1-weight-*.txt). Journey assertion: log-set.yaml no longer retypes; phone proof pending |
| D17 parking | code + tests + 10/10 mutants done (d17-*.txt). Phone journey D17 not yet written/run |
| keyboard | Screen keyboard avoidance + tests + 5/5 mutants done. Phone capture not yet taken |
| flows | harness: JOURNEY_PORT_BLOCK/JOURNEY_PROJECT_ID env, --font-scale build option done. Flow review + new journeys pending |
| scenarios (box 1) | not started |
| a11y | not started |
| perf | not started |
| DEC-13 | not started |

Environment: JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home, ANDROID_HOME=$HOME/Library/Android/sdk.
Replay: `node docs/evidence/QA-3/tools/replay.mjs create|start|keys|stop /private/tmp/fitlog-qa3-replay` (project fitlog_qa3_replay, 629xx). Stop it at the end.
Run the suite with `JOURNEY_PORT_BLOCK=629 JOURNEY_PROJECT_ID=fitlog_qa3_replay pnpm journeys ...`.
Phone lock: not held. APK: none built yet.
