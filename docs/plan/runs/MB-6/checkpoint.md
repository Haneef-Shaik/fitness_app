# Checkpoint — MB-6 · attempt 1 · plan/mb-6-body-photos-goals-today

Base: main 3983d16 (fast-forwarded before any commit).

## Plan (steps)
- A. Replay `fitlog_mb6_replay` on 584xx with storage-api and edge-runtime. DONE (`scripts/backend/replay-body.mjs`).
- B. Shared fixture `packages/domain/fixtures/body-goals.v1.json` + TS (`packages/domain/src/progress.ts`). DONE, red then green.
- C. SQL twins (`20261214090000_mb6_body_goals.sql`) + `scripts/backend/sql/body-goals-fixtures.sql` +
  `verify-body-fixtures.mjs`. DONE, red then green on the replay.
- D. Commands body.save/body.delete/goal.save/goal.delete (+ photo.save/photo.delete) in
  `20261214090100_mb6_body_goal_commands.sql`; router = MB-4's + one branch. Reads body_trend_v1, goal_progress_v1.
  `scripts/backend/verify-body.mjs` 9/9 green. DONE (red run against a pre-MB-6 replay still to record).
- E. Assets, intents, finalize, purge, progress_photos (`20261214090200_mb6_private_photos.sql`); Edge Function
  `supabase/functions/personal-image-url-v1/index.ts`; `scripts/backend/verify-photos.mjs` 10/10 green. DONE.
- F. Today summary (`packages/domain/src/today.ts`) + store test (`apps/mobile/src/data/__tests__/today-sources.test.ts`),
  mutation evidence `docs/evidence/MB-6/mutation-today.txt`. DONE (9c7d504). Also in 9c7d504: contract 0.8.0 (goal gains
  baselineSetId, deletedAt; six operation kinds), migration 20261214090300 updates private.contracts goal, types regen,
  api.ts saveBody/saveGoal/deleteBody/deleteGoal via commands, direct-writer guard extended.
- G. NEXT: package.json scripts, replay-body.test.mjs, QA-9 inventory rows (or request), SQL/photo mutation checks,
  red runs of verify-body/verify-photos on a pre-MB-6 replay, full replay verify, gates, reviews, handoff.

## Replay in use
`/private/tmp/claude-502/s/966233228089/scratchpad/mb6-replay` (fitlog_mb6_replay, API 58421). After copying an Edge
Function change into it, `docker restart supabase_edge_runtime_fitlog_mb6_replay` (hot reload does not see the copy).
Stop it with `node scripts/backend/replay-body.mjs stop <dir>` at the end.

## Surprises
- MB-4's replay excludes storage-api and edge-runtime; MB-6 needs both.
- The Storage API fixes a signed upload token at 7,200 s (no lifetime parameter): measured. The 10-minute intent is
  enforced by finalize (expired → rejected and deleted) and by image_access_v1 (no upload URL after expiry).
- `upload/sign` needs a JSON body (`{}`), or it answers 400.

## Final state (2026-12-12)
- Review findings fixed through 5b0b669; the remaining medium and low findings are listed in handoff.md.
- Fresh replay verify: exit 0 (12 suites, contract, both SQL fixture checks; the replay stopped itself; no mb6 container or volume remains).
- `pnpm check`: exit 0. `node --test scripts/backend/*.test.mjs`: 131 of 131. Expo export: exit 0.
- Handoff written: docs/plan/runs/MB-6/handoff.md. Nothing left to resume.

## After the second security review (2026-12-12)
- 80e2c98: the image check walks the whole file. 1945eca: live upload URLs hold room (high), the verdict is bound to its object and a cancel closes the reservation (medium), allow-lists (low).
- A fresh full replay after 1945eca's SQL and Edge changes passed (photos 14). Pending: a green photos run plus SQL mutations H1, H2, B1 and C1 on `scratchpad/mb6-mut2` (sqlmut.py), then a final full replay and pnpm check, then the handoff gate lines.
- 5e3571c4: code-review fixes (HEIF 64-bit boxes, JPEG and PNG structure, 503 on faults, empty files, URL hold margin). SQL mutations H1, H2, B1 and C1 are caught; image-check mutations S1–S7 are caught (S4 equivalent).
- Final gates: a fresh full replay on 5e3571c4's code and `pnpm check`. Once both pass, copy the evidence, commit and hand back. Nothing left to resume after that.
