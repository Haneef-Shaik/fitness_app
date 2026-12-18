# SC-1 checkpoint (attempt 1)

Branch `plan/sc-1-logger-loop` (worktree `agent-a3d496f096f79fcf5`), lane S3 Design.

## Plan (steps in order)

1. Branch, install, checkpoint. **Done.**
2. Copy: `lib/i18n/logger-copy.ts`, spread into `en.ts` / `hi.ts` (Hindi unreviewed, OW-13).
3. Split the logger: E-03 logger, E-04 rest, E-08 complete, E-11 record, plus a sync-state line; keep the
   durable-before-feedback order and the ref double-tap guard.
4. TDD the seven states (data, empty, offline, pending, durable, synced, rejected) and "rewards only for real events"
   (pure `live-record.ts`).
5. Sync centre review actions (Keep server everywhere behind a confirm; Keep mine only where `retryOperation` can
   succeed); Finish never silently blocked.
6. Mutation checks, coverage thresholds.
7. Release APK + journeys (AC01, AC14, review) on an emulator against `fitlog_sc1_replay` (585xx).
8. Phone burst (the attached phone) for tap-to-durable p95 through the UI.
9. Figma sheets (archive PNGs `docs/figma-archive/png/02/`), Light token check (SC-5 tools).
10. Reviews, gates, handoff.

## Facts found

- SC-1 is not the last prover of AC01, AC14 or NF-01: no ledger writes.
- Figma subscription ended; frames are in `docs/figma-archive/png/` (exported 1 Dec 2026). No Light E-xx frames.
- Review API: `docs/evidence/MB-3/review-api.md`. Keep mine (`retryOperation`) cannot fix a stale-base or reused-id
  conflict; the store has no rebase (S8 file, not ours).
- Server raises 40001 on any workout revision mismatch, `set.commit` included; PRD 20.3 says different new set ids may
  merge. Report to S8.
- `docs/evidence/devices.md` does not exist (QA-11's file). Phone the attached phone is a CPH2381, Android 14, ~5.5 GB RAM.

## Progress

- Steps 2 to 5 done (commits cb78c6d, 8fc1f87, fc87582). `pnpm check` exit 0 at fc87582 (165 suites, 3409 tests).
- Benchmark build mode (`EXPO_PUBLIC_TAP_BENCHMARK=1`, `TapBenchmarkScreen`) 04622ca, 3951952; driver, parser and
  APK script in `docs/evidence/SC-1/tools/` (6c97720).
- Replay `fitlog_sc1_replay` (585xx): `docs/evidence/SC-1/tools/replay.mjs`, project dir in the session scratchpad
  (`sc1-replay`). Stop it with `node docs/evidence/SC-1/tools/replay.mjs stop <dir>` when done.
- QA-11 runs emulator-5580 (AVD fitlog-qa11): never touch it. SC-1 uses AVD fitlog-test on port 5590.

- Phone run (box 3): `docs/evidence/SC-1/tap-p95-CPH2381.md`, p95 170.6 ms over 200 commits / 20 sessions: over the bar.
  handler -> durable alone is p95 111.8 ms (store write path, S8/MB-3.perf). Bench app uninstalled from the phone.
- Journeys (boxes 2, 4) done on emulator-5590 against the replay: `docs/evidence/SC-1/journeys/run.log` + PNGs.
  Two findings fixed test-first (ef4087c): chip order after sync, double tap ending the rest.
- Box 5: captures, sheets (`docs/evidence/SC-1/sheets/`), `light-token-check.txt` exit 0.

- Review fixes (eb07b71), mutations 14/14 killed (dcb8de0), `pnpm check` and the native export exit 0 at dcb8de0.
- Replay stopped, emulator-5590 stopped, bench app removed from the phone.

## Narrowed attempt (amended four-box card, D20-D22)

- Merged main (9c2b66e5), plurals taken from main (d65ac2b2); medium fixes test-first (bbb1c357); mutants 17/17.
- Rebuilt journey APK (sha256 41752c4f…, app code as at bbb1c357); replay `sc1-replay2` in the scratchpad; scripted
  journeys `tools/journeys.sh setup|j1|j2|j3a|j3c` with member creds-d. Handoff rewritten for the four boxes.

## Resumed on a quiet Mac (13 Dec)

- Merged main again (6118e05c, clean); `pnpm check` exit 0 (3905 tests) at 13b2dd64.
- Driver fixes: wait for Train before "Empty workout" (the programme-page tap), Finish found in a screenshot
  (`finish-y.py`), rest detection (`rest-showing.py`), theme-checked captures (`cap.sh`), J1 checks the typed loads,
  J2 waits for the server.
- The 18:58 run found a real defect: a double tap on End rest logged a set. Fixed test-first (red-endrest-double-tap.txt,
  then the fix commit); mutants 18/18.
- Replay `sc1-replay4` and emulator-5590 are up; APK `apk7` built at 13b2dd64; journeys running on member creds-g.

## Resumed 18 Dec

- A leftover mutant (Log set guard removed in use-set-commit.ts, from the interrupted mutation run) was discarded.
- Main merged (6fea6c6e, clean). Boundary test pinned as a literal one second; mutants 21/21.
- `pnpm check` exit 0 (3972 tests) at f66dfe8f. Release APK built at f66dfe8f (clean tree).
- The 07:50 run (18 Dec) on a fresh replay and member passed all journeys; recaptures, sheets, Light check exit 0.
- Native export exit 0. Emulator-5590 killed; replay stopped by project id.

## After the verifier's pass (18 Dec)

- Merged main at ee1f55ae, which brings MB-3.merge.
- The review fixture now uses a stale set edit, and J3c an offline finish.
- Metro cache key and backwards-clock guard, both test-first; mutants 23/23; `pnpm check` 4011 tests pass.
- APK rebuilt at 0d91a44e. The 08:49 run passed J3a and J3c against a fresh replay with all 46 migrations.
- Emulator and replay stopped.

## Next step

None. Ready for verification.
