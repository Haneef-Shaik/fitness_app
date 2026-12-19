# QA-3 checkpoint (attempt 1, 19 Dec, continuation after the coordinator's interruption notice)

State: boxes 4, 5, 6, 7, 9 met; 2 and 8 met in jest, device rows in progress; box 1 in progress; box 3 in progress.
Device passes so far on the CPH2381 release journey build (all with server copies checked): AC01, AC14, AC38 (earlier runs), then
this session MSG (AC05 sources and edit, AC16 unit change, AC19, AC42: run5-ms), AC02 previous workout and repeat plan (MST flow 1, run5/run6),
AC03 volume 1,920 and "3 working sets counted" (screenshot in run6-ms; flow assertions fixed since). Failing and being fixed: D17, SW (AC29
switch user), MST flows 2 to 4 (AC03 reload, AC17), MSF (AC04 manual meal, AC18).
Scenario journeys (all `onRequest`, run with `--only`): MST (training), MSG (body, goals), MSF (food), D17, SW, KB (keyboard), LT (200% text),
CS (cold start). Seeds: scripts/journeys/seed-scenarios.mjs; checks: scripts/journeys/verify-server.mjs; flows: journeys/flows/ms-*, d17-*, sw-*,
kb-*, lt-*, cs-*.
Run: `zsh docs/evidence/QA-3/tools/phone-run.sh docs/evidence/QA-3/runs/<name> --apk /private/tmp/fitlog-qa3-apk/fitlog-journeys-arm64-v8a.apk
--stack-dir /private/tmp/fitlog-qa3-replay --only MST,...`, then `zsh docs/evidence/QA-3/tools/prune-run.sh <run dir>` before committing.
Replay: running (JOURNEY_PORT_BLOCK=629 JOURNEY_PROJECT_ID=fitlog_qa3_replay, dir /private/tmp/fitlog-qa3-replay); stop it with
`node docs/evidence/QA-3/tools/replay.mjs stop /private/tmp/fitlog-qa3-replay` at the very end.
Next: finish MST/MSF/D17/SW, then KB and CS on the normal APK; build the 200% APK (`build-apk.mjs --font-scale 2 --out /private/tmp/fitlog-qa3-apk-200`)
and run KB and LT on it; tapbench p95 (docs/evidence/SC-1/tools/build-tap-apk.sh and tap-p95.mjs, under phone-lock.sh); AAB download size
(bundletool from the gradle cache); update a11y-audit.md, README.md, journey-drift.md, handoff.md; review sub-agents; pnpm check; export.
Erasure default (coordinator, 19 Dec): parked sets stay encrypted, hidden and never sent until re-admission or `user_not_found`;
a server-side erasure signal is a follow-up for the backend lane (no migration here).
