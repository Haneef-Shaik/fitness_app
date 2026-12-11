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
8. Phone burst (f24d6dbc) for tap-to-durable p95 through the UI.
9. Figma sheets (archive PNGs `docs/figma-archive/png/02/`), Light token check (SC-5 tools).
10. Reviews, gates, handoff.

## Facts found

- SC-1 is not the last prover of AC01, AC14 or NF-01: no ledger writes.
- Figma subscription ended; frames are in `docs/figma-archive/png/` (exported 1 Dec 2026). No Light E-xx frames.
- Review API: `docs/evidence/MB-3/review-api.md`. Keep mine (`retryOperation`) cannot fix a stale-base or reused-id
  conflict; the store has no rebase (S8 file, not ours).
- Server raises 40001 on any workout revision mismatch, `set.commit` included; PRD 20.3 says different new set ids may
  merge. Report to S8.
- `docs/evidence/devices.md` does not exist (QA-11's file). Phone f24d6dbc is a CPH2381, Android 14, ~5.5 GB RAM.

## Next step

Step 2.
