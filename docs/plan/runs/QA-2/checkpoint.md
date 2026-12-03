# Checkpoint — QA-2 · Reconcile the docs with the code

**Attempt 2 · 2 December 2026 · branch `plan/qa-2-docs-reconcile`.** Attempt 1's checkpoint (steps
1–71, Codex-supervised phases) is in git history: `git show 796d8a8:docs/plan/runs/QA-2/checkpoint.md`.

## Done in attempt 2

1. Merged attempt 1's branch `codex/checkpoint-2026-11-02-qa2-docs` into a worktree from `main`
   `5255e35` (`9783ca6`, no conflicts); `pnpm install --frozen-lockfile`.
2. Checked attempt 1's `.claude/` patches: all three were already applied (historical patch and F1
   in `173eff0`, F2 in `796d8a8`). Fixed the F1/F2 contradiction on consent-event deletion in
   `security-reviewer.md`; labelled dated records historical in `docs/README.md` and the v1 entries
   in `.gitignore` (`7a5a051`).
3. Box 3: ran every docs/23 §7 and skill command (real runs; mutating ones in a disposable clone or
   a throw-away plan copy). Fixed integrate-goal step 7's `branch -d` explanation. Fresh
   `stale-paths.md` with scripted search and path check; attempt 1's record kept as
   `stale-paths-attempt-1.md` (`98e1a8d`).
4. Three reviews (code, security, tdd); acted on their findings, widened the search, added a
   self-test with a recorded mutation check (`6068272`).
5. Handoff written.

## Next

Nothing for the implementer. Verification, then integration by the orchestrator.

## Surprises

- The "UNAPPLIED" patch was applied long ago; the name is historical.
- `main` moved from `5255e35` to `f273746` during the attempt; the clone run rebased onto it cleanly.
- In a clone, `git branch -d` refuses after a rebase when the branch tracks an upstream at the old
  commits, even though it is merged.
