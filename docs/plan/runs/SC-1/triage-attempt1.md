# SC-1 triage after attempt 1 (12 Dec 2026)

Attempt 1 returned `blocked`: 3 of 5 Done-when boxes met on `plan/sc-1-logger-loop` (HEAD 73d244a; handoff in that
branch at `docs/plan/runs/SC-1/handoff.md`). goal-triage decision: **split**, which needs the owner's approval, so
SC-1 is **on hold** until then. Nothing is merged.

## Why
- Box 3 (tap-to-durable p95 under 100 ms on the reference device) failed: CPH2381 release build, p95 170.6 ms over 200
  commits in 20 sessions. The store write path alone is p95 111.8 ms, so the S3 lane cannot fix it. No reference
  device is named (`docs/evidence/devices.md` does not exist).
- Box 4 asks for "Keep mine" on every conflict. PRD §20.3 says new sets with different ids merge, and a same-set
  conflict gets Keep server or a reviewed new correction. The server raises 40001 on any workout-revision mismatch,
  which is an S8 bug. Do not fake Keep mine by discard-and-relog (loses performedAt; no silent last-write-wins).
- Box 5: Light frames do not exist in the Figma archive; the owner accepted a Light-token check for SC-5 only.

## Proposed change (owner to approve)
1. Reword SC-1 box 4 (Keep server always; Keep mine only where the MB-3 review API can honour it) and box 5 (Light
   build checked against Momentum Light tokens, as SC-5). Drop box 3 from SC-1.
2. New cards: **SC-1.perf** (S3, S, needs SC-1, MB-3.perf, QA-11), **MB-3.fast** (S8, M, needs MB-3: store durable
   commit p95 ≤ 50 ms on a physical phone), **MB-3.merge** (S8, M, needs MB-3: PRD §20.3 set conflicts),
   **SC-1.review** (S3, S, needs SC-1, MB-3.merge). MB-3.perf needs MB-3.fast too; QA-3 needs SC-1.perf and SC-1.review.
   Full card text: the goal-triage report in the orchestrator session; owner-concierge copies it into INBOX.md.
3. Owner decisions: name the reference device (the CPH2381 fits "current Android"; the PRD also wants a low-end 4 GB
   Android 12 class phone), extend the Light-token acceptance to SC-1, approve the cards.

## After approval
One short S3 attempt: fix two medium findings test-first (discarded workout shown as complete in `LoggerView.tsx`;
negative e1RM delta for a max-load record in `live-record.ts`), merge main, rebuild the release APK at the final commit
and re-run J1/J2/J2b/J2c/J3a/J3c on emulator-5590, rewrite the handoff, and list the four cross-lane file requests
as merge prerequisites (S4 en/hi/plurals spread, S5 SyncScreen wiring, DS-3 selectors, Platform metro.config.js
cacheVersion).
