# Checkpoint — G17.api-fix1 (follow-up fix to G17.api, not a board goal)

Branch `plan/g17-api-uuid-fix`, from main 2371f7a. Nothing is claimed on the board; no `status.mjs set`.

## Done
- Grep, replay env override, RED checks, migration `20261212090600_g17_derived_uuid.sql` (helper, three functions, hint wrapper), GREEN, 16 new mutations, review fixes, `pnpm check` exit 0, fresh combined replay 23 of 23 suites (652 ok, 0 not ok), contract 0.6.0 matches, types unchanged.
- Handoff written: `docs/plan/runs/G17.api-fix1/handoff.md`.

## Finished: the 52 of 52 mutation run is recorded, the mutation replay is stopped and removed, and nothing remains. (Section below is history.)

## Remaining (history)
- Full 52-mutation run on replay `fitlog_g17fixmut_replay` (project id fitlog_g17fixmut_replay, port base 57130, dir in the session scratchpad) writes `docs/evidence/G17.api-fix1/guard-mutations.txt`. When its last line says "52 of 52 mutations caught", put that line into the handoff (placeholder MUTATION_RESULT_LINE), commit, then stop and remove the replay: `G17_REPLAY_PROJECT_ID=fitlog_g17fixmut_replay G17_REPLAY_PORT_BASE=57130 node scripts/backend/replay-g17.mjs stop <dir>`.
