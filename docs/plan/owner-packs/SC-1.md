# SC-1 split · decisions D20, D21, D22 and the proposed cards

> **DRAFT, for the owner to review.** Prepared by owner-concierge on 12 December 2026.
> Sources: `docs/plan/runs/SC-1/triage-attempt1.md`, the SC-1 handoff on branch `plan/sc-1-logger-loop`
> (worktree `.claude/worktrees/agent-a3d496f096f79fcf5/docs/plan/runs/SC-1/handoff.md`), `docs/plan/GOALS.md`
> and `docs/PRD.md` §23.1.
>
> **Important about the card text.** The goal-triage report holds the exact card text. That report is in
> the orchestrator's session, and this pack could not read it. The cards below are drafted from the
> triage summary (lane, size, needs and the one-line aim are the triage's). Every "Done when" box marked
> *(drafted)* is my wording, not the triage's. The orchestrator checks them against the triage report
> before any edit to `GOALS.md`. No goal status changes until you approve.

## 1 · What happened, in plain words

SC-1 builds the workout logger screens (log a set, rest, record, finish). Attempt 1 met 3 of its 5 boxes.

- **Box 3 failed: speed.** On your OnePlus CPH2381 (Android 14, release build), a tap took 170.6 ms at p95 to be
  saved on the phone. The bar is under 100 ms. The save step alone (the data store, not the screen) took
  111.8 ms. So the screen work cannot fix this. The fix is in the data store (lane S8).
- **Box 4 partly met: conflicts.** The box asks for a "Keep mine" button on every conflict. The PRD (§20.3)
  says something different: new sets merge on their own, and a clash on the same set gets "Keep server" or a
  reviewed new correction. Today the server also refuses any workout with an old revision, even a new set
  that should merge. That is a data-store bug (S8). Faking "Keep mine" by deleting and re-logging would lose
  the time the set was done, so the agent did not do it.
- **Box 5 met with a gap: Light theme.** Figma has no Light frames for these screens. The agent checked the
  Light build against the Momentum Light colour tokens instead. You accepted that method for SC-5 only.

Nothing is merged. SC-1 is **On hold** until you answer D20 to D22.

## 2 · Decisions (one sitting, about 5 minutes)

### D20 · Which phone is the reference device?

The PRD (§23.1) says: the reference is a low-end Android phone, 4 GB RAM, Android 12 class, about ₹8 to 10k,
with the exact model recorded. It also says: test current Android too. The only phone used so far is the
OnePlus CPH2381 (Android 14). It fits "current Android". QA-11 (running now) must write the answer into
`docs/evidence/devices.md`, so an early answer helps.

- **Option A (recommended): both.** Name the CPH2381 as the "current Android" phone and use it now for
  MB-3.fast, MB-3.perf and SC-1.perf. Buy a low-end phone that matches the PRD line and add it before QA-3.
  QA-3 measures the speed bar on it.
  Result: no work waits today, and the PRD stays as written. Cost: one phone purchase. The bar will be harder to
  meet on the slower phone.
  What this means in `docs/evidence/devices.md`: both phones are listed, each with its role. A CPH2381 pass on
  MB-3.perf and SC-1.perf counts as the "current Android" proof. QA-3 checks the PRD bar again on the low-end phone.
  If it misses there, the store speed work (S8) reopens.
- **Option B: the CPH2381 only.** Result: no purchase, and the bar is easier to meet. This departs from the PRD
  default. The DEC-12 row in the PRD must record the change and why.

**How to answer:** "D20 option A" or "D20 option B". If A, tell a session the low-end model when you have it.

### D21 · Reword SC-1 boxes 3, 4 and 5

**Current box 3** (GOALS.md, SC-1):
> Tap-to-durable p95 through the UI is under 100 ms on the reference device (at least 200 commits in 20
> sessions), recorded in `docs/evidence/SC-1/`

**Proposed:** remove it from SC-1. It moves to the new card SC-1.perf (below).

**Current box 4:**
> A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep mine and
> Keep server, never silently blocks Finish, and clears once decided (uses the MB-3 outbox review API; journey on
> an Android release build)

**Proposed** *(drafted from the triage summary)*:
> A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep server
> always, and Keep mine only where the MB-3 review API can honour it. It never silently blocks Finish, and clears
> once decided (journey on an Android release build)

What changes: "Keep mine" is no longer promised for every conflict. The full PRD §20.3 behaviour moves to
MB-3.merge and SC-1.review.

**Current box 5:**
> Each screen in both themes sits beside its Figma frame in `docs/evidence/SC-1/`

**Proposed** *(drafted)*:
> Each screen in Dark sits beside its Figma frame, and the Light build is checked against the Momentum Light
> tokens (as accepted for SC-5), in `docs/evidence/SC-1/`

What changes: your SC-5 acceptance of the Light-token check now covers SC-1 too.

- **Approve (recommended).** Result: SC-1 can finish after one short fix-up attempt, and the hard parts move to
  their own cards.
- **Decline.** Result: SC-1 stays on hold until the data-store speed fix and the merge work are done, and
  until Light frames exist in Figma. SC-2 and everything behind it waits too.

**How to answer:** "approve D21" or "decline D21".

### D22 · Approve the four new cards and two edits

The full text is in section 3.

- **Approve (recommended).** Result: the speed and conflict work get their own owners and boxes. The
  member-core check (QA-3) still waits for all of it, so nothing is skipped.
- **Decline.** Result: same as declining D21. SC-1 stays on hold.

**How to answer:** "approve D22" or "decline D22".

**If you say "go":** D20 option A, approve D21, approve D22.

## 3 · Proposed cards (full text, DRAFT)

Lane, size, needs and the aim come from the triage summary. The "Done when" boxes are drafted and marked.

### SC-1.perf · Tap-to-durable p95 through the logger UI *(proposed 12 Dec)*
- **Lane:** S3 Design · **Size:** S · **Milestone:** M3 · **Label:** logger tap speed
- **Needs:** SC-1, MB-3.perf, QA-11

**Outcome.** Measured proof that a tap on Log set is saved on the phone in under 100 ms, through the real
screen. Split out of SC-1 on 12 Dec 2026.

**PRD.** §23.1 (set commit); NF-01.

**Existing work.** `docs/evidence/SC-1/tap-p95-CPH2381.md` (p95 170.6 ms) and the tool
`docs/evidence/SC-1/tools/tap-p95.mjs` on `plan/sc-1-logger-loop`.

**Done when.** *(drafted)*
- [ ] Tap-to-durable p95 through the UI is under 100 ms on the reference device named in
  `docs/evidence/devices.md` (at least 200 commits in 20 sessions, release build), recorded in
  `docs/evidence/SC-1/`. An emulator figure never counts.

### MB-3.fast · Faster durable commit in the member store *(proposed 12 Dec)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** commit write speed
- **Needs:** MB-3

**Outcome.** The store's durable commit (`logSet`: checks, outbox and encrypted write) is fast enough that
the screen has room inside the 100 ms budget.

**PRD.** §23.1 (set commit); NF-01.

**Existing work.** SC-1 found the store write at p95 111.8 ms on the CPH2381, and that the store tells the screen
before it returns, so the screen redraws (about 90 ms) before the caller carries on.

**Done when.**
- [ ] Store durable commit p95 is 50 ms or less on a physical phone, release build (aim from the triage)
- [ ] *(drafted)* The MB-3 fault tests still pass: a double tap makes one set, a kill after feedback keeps the set,
  a replay returns the original outcome

### MB-3.merge · Set conflicts as PRD §20.3 says *(proposed 12 Dec)*
- **Lane:** S8 Member backend · **Size:** M · **Milestone:** M3 · **Label:** set merge
- **Needs:** MB-3

**Outcome.** New sets with different ids from two devices merge. A clash on the same set offers Keep server or a
reviewed new correction. Nothing is silently overwritten.

**PRD.** §20.3.

**Existing work.** Today the server raises 40001 on any workout revision mismatch, even a `set.commit` with a new
set id. `retryOperation` resends the same base revision and fails again.

**Done when.** *(drafted)*
- [ ] Two devices adding different new sets to one workout both land on the server, with no conflict (test)
- [ ] A clash on the same set goes to review with Keep server or a new correction, and the set keeps its
  original performed time (test)
- [ ] No silent last-write-wins (test)

### SC-1.review · Full conflict choices in the sync centre *(proposed 12 Dec)*
- **Lane:** S3 Design · **Size:** S · **Milestone:** M3 · **Label:** logger review
- **Needs:** SC-1, MB-3.merge

**Outcome.** The sync centre offers every choice MB-3.merge supports, so the member can settle any set conflict
from the screen.

**PRD.** §20.3.

**Done when.** *(drafted)*
- [ ] Each conflict kind MB-3.merge supports shows its choices in the sync centre, never silently blocks Finish,
  and clears once decided (journey on an Android release build)

### Needs edits to existing cards

| Card | Needs today | Needs after |
|---|---|---|
| MB-3.perf | MB-3 | MB-3, MB-3.fast |
| QA-3 | SC-1, SC-2, SC-3, SC-4, SC-5, SC-6, SC-7, AP-1, AP-2, QA-11, MB-3.perf | the same, plus SC-1.perf and SC-1.review |

## 4 · After you approve

One short S3 attempt on SC-1 (from the triage):
1. Fix two medium findings test-first: a discarded workout shown as complete (`LoggerView.tsx`), and a negative
   e1RM change for a max-load record (`live-record.ts`).
2. Merge `main`, rebuild the release APK at the final commit, and re-run journeys J1, J2, J2b, J2c, J3a and J3c on
   the emulator.
3. Rewrite the handoff and list four small requests to other lanes as merge prerequisites: Hindi and English
   copy (S4), sync-centre wiring (S5), test selectors (DS-3), and a build-cache setting in `metro.config.js`
   (Platform).

**Nothing for you to do in that step.** The phone measurements come later, in this order: MB-3.fast, then
MB-3.perf, then SC-1.perf. SC-1's agent measured on the CPH2381 over USB, so keeping the phone plugged in may be
all an agent needs from you then.

---

## Authoritative card text (from goal-triage, 12 Dec 2026)

This section is goal-triage's own wording. If it differs from a card marked *(drafted)* above, this section wins.

### SC-1 · Live logger hero loop (amended)
- Lane S3 Design · Size L · Milestone M3 · Needs: MS-2, MB-4

**Done when.**
- [ ] Screen tests cover data, empty, offline, pending, durable, synced and rejected states, and every string goes through `t()`
- [ ] AC01 and AC14 pass through the UI on an Android release build (journey runs linked in the handoff)
- [ ] A set the server rejects, or a conflict from another device, is listed in the sync centre with Keep server, and with Keep mine wherever the MB-3 review API can honour it (otherwise a hint); it never silently blocks Finish and clears once decided (journey on an Android release build)
- [ ] Each screen sits beside its Figma Dark frame in `docs/evidence/SC-1/` with Build Dark and Build Light, and the Light build is checked against the Momentum Light tokens (owner-accepted method, as SC-5)

### SC-1.perf · Logger tap-to-durable p95 on the reference device
- Lane S3 Design · Size S · Milestone M3 · Needs: SC-1, MB-3.perf, QA-11
- Outcome: a set logged through the real logger is durable in under 100 ms (NF-01). PRD §23.1; NF-01.
- Existing work: `docs/evidence/SC-1/tools/`, `docs/evidence/SC-1/tap-p95-CPH2381.md` (p95 170.6 ms; touch to handler p95 59.9 ms).

**Done when.**
- [ ] Tap-to-durable p95 through the UI is under 100 ms on the reference device named in `docs/evidence/devices.md` (at least 200 commits in 20 sessions, release build), recorded in `docs/evidence/SC-1.perf/`
- [ ] Touch to handler p95 is reported separately, and the logger's JS-thread work during a commit (the 1 s clock, the wavy progress) has a test or trace showing it does not delay the press handler

### MB-3.fast · Durable set-commit path within budget on a phone
- Lane S8 Member backend · Size M · Milestone M3 · Needs: MB-3
- Outcome: the store's `logSet` leaves the UI room inside NF-01 on a real phone (MB-3 emulator p95 20.6 ms; SC-1 measured the store path at p95 111.8 ms on a CPH2381). PRD §§20.1, 23.1; NF-01.

**Done when.**
- [ ] The store-only harness (`scripts/perf/commit-p95.mjs`) is run on a physical Android phone with the heavy member and recorded in `docs/evidence/MB-3.fast/` before any change
- [ ] Store durable-commit p95 is 50 ms or less on that phone over 200 commits in 20 sessions on a release build, with the same harness
- [ ] Durable-before-acknowledge and the AC14 fault tests still pass, and listeners are notified in an order that is tested

### MB-3.merge · Set conflicts per PRD §20.3
- Lane S8 Member backend · Size M · Milestone M3 · Needs: MB-3
- Outcome: new sets from two devices merge, and a same-set conflict offers Keep server or a reviewed new correction, never a retry loop. PRD §20.3; AC14, AC29 (M).

**Done when.**
- [ ] `set.commit` with a new set id succeeds against a changed workout revision, with no 40001 (integration test with two devices on a disposable replay)
- [ ] Same-set edits and deletes with a stale revision still conflict, and the store has an operation that applies the local version as a new correction on the current server revision after review (tests); `docs/evidence/MB-3/review-api.md` is updated
- [ ] `pnpm backend:test` passes and the contract is published if it changed

### SC-1.review · Correction-on-conflict in the sync centre
- Lane S3 Design · Size S · Milestone M3 · Needs: SC-1, MB-3.merge

**Done when.**
- [ ] A set made stale only by another device's new set syncs with no review item (journey on an Android release build)
- [ ] A same-set conflict offers Keep server and Apply as correction through the MB-3.merge API, clears once decided, and never silently blocks Finish (journey and screen tests, strings through `t()`)

Card edits: MB-3.perf Needs: MB-3, MB-3.fast, QA-11. QA-3 Needs: add SC-1.perf and SC-1.review.
