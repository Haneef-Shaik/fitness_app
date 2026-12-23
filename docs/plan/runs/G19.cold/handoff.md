# Handoff — G19.cold · Gym card opens within the cold-start budget        attempt 1 · plan/g19-cold · app code `fa06c8ad` (later commits: evidence, tools, docs)

**Outcome claimed.** An account the server admitted on this phone within the last 7 days now opens from the phone's own copy and
the server confirms behind it, so the linked member's gym card is drawn at p95 2415 ms on the reference 3G profile (was 3980 ms).

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Gym cold start to a cached, actionable gym card has p95 under 3.5 s over at least 30 cold starts on the reference device with the fixed 3G profile, on the phone's own clock (`docs/evidence/G19.cold/`) | yes | `docs/evidence/G19.cold/README.md`, `phone/reference/g19-cold-card-timing.json`: build `fa06c8ad`, CPH2381, 30 starts, phone clock p50 2288, **p95 2415**, max 2422 ms; all 30 first frames are the kept card with Check in; host load at most 2.81 during the starts, lock held throughout. With an expired access token (measured separately, 30 starts, load at most 3.52): p95 3406 ms phone clock, inside the budget by only 94 ms; the harness marks that run FAIL on its host-screenshot clock (4374 ms) |
| Whatever opens from the phone's copy never shows another account's data, is dropped on sign-out, erasure or an auth refusal, and never opens a staff write (tests, security review) | yes | Tests below (all in `apps/mobile/src`, part of `pnpm check`); mutation checks in `docs/evidence/G19.cold/mutation-checks.txt`; two security reviews of the first diff and one of the merged code at `6366d9f6`, findings below. The fixes for that last review's two lows (`909d2a87`) came after it: they are covered by tests and four mutants, not by another review |

Tests for the second box:

- **Never another account's data.** `gate-from-copy` ("never opens one account on another account's record", "waits for the server
  for a sign-in that is not verified"), `profile-resolution` ("is never another account's"), `use-account-session-copies`
  ("another account taking the session removes the first account's copies, never its own"), `phone-copies` ("takes the admission
  but leaves the store alone when the account is already back").
- **Dropped on sign-out, erasure, refusal.** `phone-copies`, `use-account-session-copies`, `first-run`, `gate-from-copy` (refusal,
  disabled, deletion pending, setup step, the PL-11 erasure record), `cold-start` (stored sign-in gone), `gym-linked-cache`,
  `gym-card-cache`, `use-my-gym-card`, `delete-account-screen`, `session-actions`, `member-provider`.
- **Never a staff write.** Nothing staff is kept on the phone: gym roles come only from their own live read, and the early
  navigator is limited to a `gym-linked` route (`workspace-ready`, `shell-provider-linked`; mutant "navigator mounts early for any
  scope" killed). Nothing is sent or loaded from a workspace opened on the phone until the server admits (`admission`,
  `gate-from-copy` "holds until the answer, then lets it go").

## Acceptance evidence

No ledger row written: this goal is not the last prover of any row it touches (G23 follows).

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Check | `pnpm check` | exit 0 on `844988d7` (app code of `fa06c8ad`): mobile 353 suites, 6346 tests passed |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | pass on `fa06c8ad` |
| Journey unit tests | `pnpm journeys:test` | 315 pass, 0 fail |
| CI script tests | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail, on `fa06c8ad` and again on the final docs |
| Plan board | `pnpm plan:build --check` | pass on the final docs |
| Backend | `pnpm backend:test` | **not run**. `src/data/` changed, but no step of `backend:test` reads app code this goal changed: in `scripts/backend/` only `verify-identity-providers.mjs` imports an app module (`identity-providers.ts`, unchanged, and not one of the 38 steps), and the `mutate-*` tools are not steps either. No migration, RPC, `packages/domain` or `scripts/backend` change. The integrator runs it |
| Phone, reference | G19T, `tools/phone-run.sh` | PASS |
| Phone, offline | G19O | PASS on the second attempt (the first lost Maestro's device connection) |
| Phone, expired token | G19T with 93 s tokens | phone clock within budget (p95 3406); harness FAIL on the host-screenshot clock (4374) |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| G19.app | reference p95 3980 ms phone clock; the account gate and the profile read are what remains | yes: the stage table shows both gone |
| G19.app verifier (low) | a sign-out during an access read can save the gym link again; some paths keep links; `clearCachedCard` returns early | all three fixed: removal marks, one drop on every session end, no early return |
| PL-11 (on `main`) | a refused account is parked, cleared only on the server's word, and its member told | kept: the three conflicts were resolved on its behaviour, with tests for the gate's part |

## Changes made while rebasing onto main

`main` moved to 5e0d1403 (email-only sign-in, PL-11 and others) during the run. The branch was rebased (not merged, because the
integrator's plain rebase would have dropped a merge's resolutions). Conflicts: `OnboardingGate.tsx`, `use-account-session.ts`,
and `MemberProvider.tsx` auto-merged. Old → new commits: `cefacb7a`→`44c6be42`, `88700f9c`→`856876d1`, `cb33bb16`→`5e467d14`,
`f33142a2`→`ec14710d`, `8d42c9a0`→`e8aff03a`, `14a62da8`→`7a3f5b41`, `f938062a`→`9d05ee3d`, `7fcbf5e2`→`3f87ff6b`.
`tools/replay.mjs` no longer adds test phone numbers. `scripts/journeys/*` are `main`'s (this goal does not change them).

**The base.** The branch is on `main` 5e0d1403. `main` moved on during the measurements (AI-1); a trial merge is clean and
its only change under `apps/` or `packages/` is `database.types.ts` (types, no start-path code), so the branch was not
moved again.

**The timing build and the new sign-in screens.** The first build (`8d42c9a0`, `phone/pre-merge/`) predates them. The evidence
build (`fa06c8ad`) includes them. Sign-in screens are not on a signed-in cold start. What on `main` could affect it is PL-11's
two reads of the erasure record at start; the merged build was measured with them and is not slower (p95 2415 against 2454 ms).

## Phone lock and host load

`tools/phone-run.sh` takes the lock before it touches the phone, and from the pre-merge run kept as a comparison onwards records
the lock's owner and the 1-minute load every 5 s (`lock.txt` beside each result). No kept timing run has a lost sample or a start
at a load of 8 or more.

- Another session held the lock from 14:11:48 (install for the owner). This goal's smoke run had released it before that; the next
  script had never held it and was stopped. The lock was not removed.
- Reported loaded windows: AP-4's Jest (14:16 to 14:23) and the load of 10.9 at 14:26 fell on the first 30-start run, discarded.
  AP-4 verifier's check (14:45:14 to 14:47:54) ended before the next run's starts (from 14:49:29). The evidence run's starts
  (15:33:30 to 15:36:47) peaked at 2.81, the expired-token run's (16:35:40 to 16:39:24) at 3.52.

## Behaviour changes a reviewer should know

- A member admitted within 7 days sees their app before the server answers. An answer that is not "home" closes it again; a
  refusal goes to the same notice as before. With no answer, it asks again after 5, 15 and 60 s and when the app returns.
- A saved profile opens the workspace at once; the server's copy is applied when it arrives. In the offline-renewal phase a "no
  profile" answer now closes with the load error.
- Sign-out, a lost session and an account switch now remove the saved profile, kept gym links and kept cards. Unsent work and
  other drafts stay.
- `resolveProfile`/`PROFILE_WAIT_MS` are gone. Their 9 tests in `profile-resolution.test.ts` went with the function; the same
  behaviours are asserted in `member-session.test.ts` against the new open-then-confirm path, and `usableProfile` has its own.
- `offline-cold-start.test.tsx`: "shows the checking state first…" now uses an admission older than 7 days, since a recent one
  opens at once.

## Mutation checks

`docs/evidence/G19.cold/mutation-checks.txt`: 55 guards on the first build (one weak test strengthened), all 56 again on the
merged code, and 9 for the merged and review-fixed paths. No survivor left. `red-01.txt` and `red-02.txt` are the failing-first
runs (`red-01` predates a rename and the later tests).

## Review findings left open

| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| Low | `data/member-session.ts:50` | With no usable saved profile (first open, or after "missing"), the profile read has no deadline and sits inside the store's opening, so a close can wait on it | the refusal marker is written first, so nothing reopens; a deadline changes D15 behaviour |
| Low | `data/admission.ts` (`admit`) | An admission after a give-up does not start a sync, so queued work can wait for the backoff (at most 5 min) or the next foreground | delay only |
| Low | `data/phone-copies.ts` | A drop after sign-out is not durable if the app is killed first | the admission goes first; what remains is encrypted and reachable only after a new server admission |
| Low (predates) | `data/member-store.ts` (`close`) | Close waits for a send already in flight | not this goal's |

Fixed from the reviews: one high (a hung profile confirm blocked the store's close), the mediums, and both lows of the merged-code
review (an admission overtaken by a refusal could lift its marker; a drop could write back across a park or erasure).

## Left undone, and why

- The interval from session to gate ready (0.76 s p50) was not broken down; the budget is met with about 1 s to spare.
- One device, one profile. The direct profile was not rerun.
- With an expired token the margin is 94 ms. Not waiting for the renewal when the admission is recent would remove most of
  the 0.86 s it costs; that changes D15's offline decision and was not done.

## Found for other goals

- The gym card stays scrolled past **Check in** after returning from a check-in result (10 of 30, as G19.app recorded). S5.

## Requests for other lanes' files

Changed because the card names the account gate, the profile read and the sign-out paths; the owners should know:
`apps/mobile/src/data/**` (S8), `shell/ShellProvider.tsx` and `shell/WorkspaceReady.tsx` (S3), `features/auth/**` (S3),
`features/gym/use-my-gym-card.ts` and `features/settings/DeleteAccountScreen.tsx` (S5).

## Decisions forced (for the tracker decision log)

- A recent server admission (at most 7 days, 5 minutes of clock slack) is enough to open the app before the server answers; it
  never admits staff roles, and nothing is sent until the server admits.
- A session that ends without a refusal removes what a start could open (profile, links, cards), not unsent work.

## Traps hit

- The task asked for replay ports 656xx. Ports stop at 65535 and the journey config refuses blocks above 654; block 642 was used.
- A phone script must not wait for host load while holding the phone lock, and its INT/TERM trap must exit. Both fixed in
  `tools/phone-run.sh`, which now logs the lock owner and load every 5 s.
- Host load from other agents made one 30-start run unusable; record load during the run, not only at its start.
- The gym seed needs `JOURNEY_STACK_DIR`; the wrapper sets it.
- Short-lived replay tokens break the harness's own server checks; `tools/fresh-harness-tokens.mjs` renews them.
- `npx prettier` is swallowed by the local command proxy and formats nothing; use `pnpm exec prettier`.
