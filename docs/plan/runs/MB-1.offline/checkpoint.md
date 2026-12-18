# Checkpoint MB-1.offline (attempt 1)

Done: boxes 1 and 2 in code and tests (cold start, renewal, refusal classification, wipe after store close, evidence of refusal,
recheck of the account status), three review rounds, mutation runs 1 to 3, `pnpm check` and the native export green at 7995ec3d.
Release APK of 7995ec3d (application id com.fitlog.app.mb1o, sha256 1fe699bf...) is built against the replay at 127.0.0.1:62121.

Box 3 (the phone journey): the journey script has been repaired five times on the shared phone (own owner-file lock, no `pm clear`,
the soft keyboard, the Google Password Manager sheet that took the typing away). The last fix (0b19f362) has not yet produced a
full run. Resume: `zsh docs/evidence/MB-1.offline/tools/journey.sh <replay dir> <apk>` (replay: `replay.mjs start <dir>`, a
`status.json` with the keys sits in the replay dir; APK: `build-journey-apk.sh <out> <replay dir>`). The script waits for the phone lock.
Then write docs/evidence/MB-1.offline/run-log.md from the journey log and fill the handoff.


Update (19 Dec, 01:36): the journey script now works through every harness problem found (final fixes in the last commits). The last run queued for the phone lock from 00:18 to 01:36 (held by SC-1.perf) and was stopped; gates are green at 0ce192d2 (`pnpm check` 244 suites / 4591 tests, native export exit 0). Only the device journey remains; see the handoff, 'Left undone'.


Update (19 Dec, 03:50): the device journey ran end to end on the reference phone with 0 failures; see docs/evidence/MB-1.offline/run-log.md. Nothing remains except the integrator's steps.
