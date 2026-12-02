# Checkpoint — PL-1 · Hosted CI green and main protected

| Field | Value |
|---|---|
| Attempt | 2 (Claude goal-implementer under the coordinator), 2 December 2026 |
| Branch | `plan/pl-1-hosted-ci` in worktree `agent-a2018a807750be514`, from `main` `5255e35` |
| Probe branch | `plan/pl-1-probe-blocked-merge` at `be4c3c8`: one commit off `18e2018`, for box 2. Never merge it |
| State | Ready for the hosted run. All local gates pass. Boxes 1 and 2 need the hosted run (the coordinator pushes). Box 3 waits on the owner |

## Steps done

1. Merged `codex/checkpoint-2026-11-02-pl1-ci` (`--no-ff`, no conflicts). Ran `pnpm install --frozen-lockfile`. Read the attempt 1 checkpoint and handoff; the CI guard gives 42/42 and the guard itself exits 0.
2. Fixed the hosted `check` failure (`9dff79a`):
   - bumped the seven Expo packages with `expo install --fix`;
   - added `@expo/metro-runtime ~57.0.19` as a direct dependency, because `expo-router` 57.0.32 needs that peer and pnpm kept 57.0.17;
   - the CI step is now `EXPO_OFFLINE=1 … expo install --check`;
   - a new ci-guard test pins it, mutation-checked;
   - test 28 no longer copies that step's text.
3. Ran a local dry run of all three jobs (`18e2018`). The backend job ran on a disposable 573xx project, then `pnpm backend:test` ran on the shared stack as designed. See `docs/evidence/PL-1/attempt-2/local-dry-run.md`.
4. Wrote the box 3 owner checklist and the attempt 2 updates in `hosted-proof-procedure.md`.
5. Made the box 2 probe branch. Locally, `check-sql-sources` fails on it with `…training_formula_v1.sql was modified since the base…`.

## Next

1. The coordinator pushes `plan/pl-1-hosted-ci`. A run needs a pull request, or a push to `main`; a branch push alone starts nothing.
2. Read the three runs. Fix any hosted-only failure in a new commit.
3. After integration, the push runs on `main`'s head give box 1.
4. The owner turns on protection (box 3).
5. Push the probe and open a pull request, Ready for review, to show `BLOCKED` (box 2).
