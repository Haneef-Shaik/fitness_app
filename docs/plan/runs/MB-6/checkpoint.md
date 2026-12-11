# Checkpoint — MB-6 · attempt 1 · plan/mb-6-body-photos-goals-today

Base: main 3983d16 (fast-forwarded before any commit).

## Plan (steps)
- A. Replay `fitlog_mb6_replay` on 584xx with storage-api and edge-runtime (spike: Edge function served, can sign).
- B. Shared fixture `packages/domain/fixtures/body-goals.v1.json` + TS pure functions (box 1, TS), red then green.
- C. Migration: SQL twins of the pure functions + SQL fixture runner (box 1, SQL).
- D. Body and goal commands through the router (MB-4 routes byte-identical), goal revisions, revoke direct writes; reads.
- E. Assets, quota intents (1 GiB / 2,000 / 10 open / 10 min), finalize, delete; storage policies replaced; Edge function
  `personal-image-url-v1` issues 300 s download and upload URLs (box 2), concurrency race test.
- F. Today summary in the domain + store test after edits and deletes (box 3).
- G. Contract 0.8.0, types regen, api.ts onto commands, QA-9 inventory rows, gates, reviews, handoff.

## Done
- (none yet)

## Next
- Step A.

## Surprises
- MB-4's replay excludes storage-api and edge-runtime; MB-6 needs both.
