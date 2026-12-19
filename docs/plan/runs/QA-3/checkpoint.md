# QA-3 checkpoint (attempt 1, 19 Dec, end of session 3)

State: boxes 4, 5, 6, 7, 9 met; 2 and 8 met in jest only (device rows open); 1 (beyond AC01/14/38) and 3 not done.
Handoff written: docs/plan/runs/QA-3/handoff.md. Replay stopped, phone lock released, journey app uninstalled.
Resume: restart replay (`node docs/evidence/QA-3/tools/replay.mjs create|start /private/tmp/fitlog-qa3-replay`), rebuild the journey APK
(`node scripts/journeys/build-apk.mjs --out /private/tmp/fitlog-qa3-apk --key <replay publishable key> --abi arm64-v8a`, with
JOURNEY_PORT_BLOCK=629 JOURNEY_PROJECT_ID=fitlog_qa3_replay), run flows with docs/evidence/QA-3/tools/phone-run.sh.
Next: write and run the member scenario journeys (AC02, 03, 05, 15-19, 42, AC04 manual, AC29-32), keyboard and D17 journeys,
perf (cold start n>=10, set-commit p95), a --font-scale 2 build for the 200% capture.
