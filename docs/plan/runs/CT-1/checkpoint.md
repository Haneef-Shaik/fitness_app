# Checkpoint — CT-1 · Exercise catalogue and three starter programmes

Attempt 2 · branch `plan/ct-1-catalogue-programmes` · base `main` 5255e35 · 2–3 December 2026 (UTC 2 Dec).

Attempt 1 ran on `codex/fitlog-ct1-content` and was saved on `codex/checkpoint-2026-11-02-ct1-content`
(6506ef8). Bash was denied for that whole attempt, so none of its code ran. Its checkpoint and handoff are
in git history at 6506ef8. Attempt 2 merged that branch with `--no-ff` (no conflicts) and checked everything
by running it.

## Entry gate

`node scripts/plan/status.mjs show CT-1`: the only need, AR-1, is Done. The coordinator has claimed the goal.

## Steps done

1. [x] Merged attempt 1 and ran a frozen install. First real runs: 54/54 unit tests and the content check passed.
2. [x] Box 2 review.
   - A fresh independent sub-agent reviewed the three programmes. It returned F1–F17: 2 high, 7 medium, 8 low.
   - All findings are fixed in content `2026-12-02.1`, along with L9 (stepping onto a moving treadmill belt).
   - Reviewer and date are in `docs/evidence/CT-1/programme-review-2026-12-02.md`, with tests.
3. [x] `verify-seed.mjs` hardening:
   - needs an explicit disposable target;
   - refuses the shared 55321 stack and its project id;
   - matches the probe key exactly (L1);
   - fingerprints the content version and payload sha256 in its result.
4. [x] `seed-check-replay.mjs`, the disposable `fitlog_ct1_replay` harness (56521–56529). The box 3 database run
   passes. Database mutation checks DB-M5, DB-M8 and DB-M11 all go red.
5. [x] M3: `content:test` is now part of `pnpm test`, and `content:seed-check` exists. `package.json` is a
   shared file; the change is the smallest possible diff.
6. [x] Box 4: the G14.hi hand-off list is committed and pinned by a test.
7. [x] L3 `--out` guard, L2/L6 documentation fixes, and inherited mutation checks 1–9 run for real.
8. [x] Code, security and TDD reviews. Every high finding is fixed:
   - SUPABASE_* variables are stripped from the environment;
   - stop names the project with `--project-id`;
   - the `--out` guard works on Linux CI;
   - the "never touches user rows" check now digests every public table;
   - the template count is enforced.
9. [x] `pnpm check` exits 0.
10. [x] Handoff written.

## Next step

None for the implementer. The goal is ready for verification.

## Surprises

- The harness's first real run failed on its own digest SQL (`uuid = uuid[]`). The fakes could not catch it.
- A mutation run of the attempt-1 test wrote a file into the real `supabase/migrations/`. It was deleted, and the
  tests now use scratch trees.
- The worktree guard refuses compound shell commands that include `git`, so those have to be run separately.
