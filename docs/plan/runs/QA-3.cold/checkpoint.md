# Checkpoint QA-3.cold (attempt 1)

Done so far (commits on plan/qa-3-cold):
- Probe replaced test-first and mutation-checked: `scripts/journeys/screen-probe.mjs` (header + tab bar bands vs a Today reference), `cold-start-run.mjs` (references, probe, first tab tap timed), `cold-start.mjs` (no default probe, tap summary), wired in `run.mjs`. Mutations: `docs/evidence/QA-3.cold/probe-mutations.txt`, `cold-start-mutations.txt`.
- `lib/startup-trace.ts` (EXPO_PUBLIC_STARTUP_TRACE) and `build-apk.mjs --startup-trace`.
- Own replay `fitlog_qa3cold_replay` ports 640xx (`/private/tmp/fitlog-qa3cold/replay`, keys in `/private/tmp/fitlog-qa3cold/keys.json`), start with `node docs/evidence/QA-3.cold/tools/replay.mjs start <dir>`.
- Builds: `/private/tmp/fitlog-qa3cold/apk-base` (caa0edcd, no trace), `apk-trace` (same commit, trace on).

Next: baseline n=30 reference + direct on apk-base (`zsh docs/evidence/QA-3.cold/tools/phone-run.sh <results> --apk <apk> --stack-dir <replay> --only CS [--network direct]`), trace run on apk-trace with PHONE_LOGCAT, profile, then shell optimisation (test first), then final clean build + n>=30 x2 + QA-3/QA-3.rest journeys.
