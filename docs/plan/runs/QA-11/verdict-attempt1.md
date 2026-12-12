# QA-11 attempt 1: verifier verdict FAIL, goal on hold (12 Dec 2026)

Branch `plan/qa-11-journey-suite` (HEAD 00bf176d, worktree `.claude/worktrees/agent-ae25d2d1dd948f9e9`, kept, unmerged).
goal-verifier re-ran the journeys on its own emulator: boxes 1 (Maestro; AC01 and all AC14 flows on a release APK from
one command) and 4 (a deliberately broken journey fails the suite) are met. Two boxes depend on others:

- **Box 2 (hosted CI run linked): not met.** The workflow is a draft at `scripts/journeys/ci/journeys.yml`. It needs
  PL-1 (waits for the owner's push and branch protection), then S1 to move it to `.github/workflows/journeys.yml` and
  admit it in `scripts/ci/workflow-guard.mjs` (non-required; job id not check/backend/ci-guard; no push or
  pull_request trigger). The x86_64 `--build --abi x86_64` path has never run anywhere.
- **Box 3 (devices.md names the reference devices): not met.** It names the CPH2381 (current Android, API 34) and the
  network profile (1024/256 kbit/s, 300 ms) but not the low-end Android (4 GB, Android 12 class) that docs/23 §7 and
  PRD §23.1 require. Owner decision.

No retry now: a second attempt cannot meet either box until PL-1 is done and the owner names the phone. Hold, not
split. Resume as attempt 2 with the verifier's guidance: (3) S1 moves and admits the workflow, (4) trigger it once
with workflow_dispatch and fix the x86_64 path, link the run and artifact, (5) add the low-end device read with
getprop, (6) keep boxes 1 and 4 and re-prove box 1 at the final HEAD if app code changed.

Cross-lane requests from the handoff: S1 (move the workflow, decide whether `pnpm journeys:test` joins `pnpm check`);
SC-1/SC-2 (flows select by on-screen text, so a screen change must update `journeys/flows/` with it). The phone has no
completed run: Play Protect asks a person to confirm an install (the agent chose "Don't send").
