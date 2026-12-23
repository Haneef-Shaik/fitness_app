# Handoff: G19.app · Check-in, visits and offline operational review · attempt 2 · plan/g19-app-visits

**Outcome claimed.** Member check-in, staff offline marking, the staff visits screen and the device-file import are built and tested (attempt 1). Attempt 2 removed the gym workspace load from the member's card, check-in and permissions routes and added an offline cold start to the card. **Two of three boxes are met. Box 2 is still missed on the reference profile** (p95 3.98 s against 3.5 s, down from 6.13 s); it is under budget on the direct profile by the phone's clock (2.87 s). The app code was built and measured at `30587079`; later commits are evidence and this handoff.

## Done when

| Box | Met | Evidence |
| --- | --- | -------- |
| AC08: scan to durable result p95 is under 3 s on the reference device with the fixed 3G profile (`docs/evidence/G19.app/`) | yes | 30 check-ins on the final build, reference profile: durable p95 95 ms, result on screen p95 115 ms, 0 failed (`docs/evidence/G19.app/phone/a2-reference/`). The clock starts at the decoded scan (probe-build text field), so camera decode is not included; the camera scan path has never been exercised on the phone. |
| Gym cold start to a cached, actionable gym card has p95 under 3.5 s over at least 30 cold starts | **no** | 30 starts each, 0 failures. Reference: **p95 3980 ms** phone clock (launch to kept card committed with Check in), 4797 ms host screenshot. Direct: **2871 ms** phone clock, 4771 ms host (to the server's card). Per-start stages and log lines in `phone/a2-reference/`, `phone/a2-direct/`; breakdown in `docs/evidence/G19.app/README.md`. |
| A stale cache cannot grant staff writes, and the original time and eligibility reasons can be inspected (tests) | yes | As attempt 1 (`gym-outbox.test.ts`, `mark-visit.test.ts`, `gym-checkin-outbox.test.ts`, `gym-visits-screen.test.tsx`), plus this attempt: `deep-link.test.ts` "links kept on this phone" (every staff and either-role route stays closed), `shell-gate.test.tsx`, `gym-layout.test.tsx`. |

BOXES: 2 of 3 met.

## Cause (correcting attempt 1)

Attempt 1 said the gym access answer was the wait. It was not (41 to 65 ms). `GymProvider`'s `loadGym` held "Loading your workspace" over every route under `/gym/<id>`; the rest is the account gate and the profile read before the gym screens exist.

## What was done

- `GymProvider` is split into `GymLoader` (holds state, loads only once a screen that needs the gym is open) and `GymScreenGate` per route. `card`, `checkin` and `permissions` open for a linked member without it.
- **Outside this lane, by orchestrator decision:** a kept map of the member's gym links (`data/gym-linked-cache.ts`; `shell/ShellProvider.tsx`, `deep-link.ts`, `ShellGate.tsx`, `linked-member.ts`, `GymTabScreen.tsx`). It holds links only (no role), in the account's own encrypted store, checked against the account, at most 7 days old (5 minutes of clock slack). It is offered as `cachedLinked`, never as `gyms: ready`, only while the live answer is loading or unreadable, and read for `gym-linked` routes only. It is removed on leave, sign-out from Settings, a live answer without the link, an auth refusal, and a card read or check-in refusal saying the link is gone; a server refusal or erasure drops it with the other drafts (`park`/`clear`).
- Offline card: Check in sits above the failed-read warning; receipts and freeze requests say they need a connection; the Gym tab offers the card and a retry; a card read that answers asks for the gym access again.
- Offline on the phone (journey G19O, passed on the final build): proxy refusing everything, force-stop, card opened by its link, check-in saved, listed as "Saved on this phone", delivered after the network returned and counted once with the scan's time (`phone/a2-offline/`).

## The decision box 2 needs

What is left on the reference profile is two server waits outside this goal's lane: the account gate (p50 1.48 s) and the profile read in `openMemberStore` (p50 0.64 s). Gym-screen work is about 0.14 s. Without the two waits the same starts would be p95 1.65 s (arithmetic on the traces, not measured).

- **Recommended:** a follow-up goal for the auth and data lanes to open the workspace from the phone's copy for an activated account and confirm it behind the screen. It needs a security decision, and it would speed every cold start, not only the gym card.
- **Otherwise restate the budget** (as OD20-CS did for Today) on this build: phone clock p95 at most 4.1 s reference and 3.0 s direct.

## Acceptance evidence

| Ledger row | Run | Result | Evidence | Row written here? |
| ---------- | --- | ------ | -------- | ----------------- |
| AC08, NF-03 | phone, release build 30587079, 2026-12-23 | durable p95 95 ms (< 3 s) | `docs/evidence/G19.app/phone/a2-reference/` | no (G23 last) |
| AC13 offline | phone, same build | G19O passed | `phone/a2-offline/` | no |
| NF-04 | phone, same build | reference p95 3.98 s: missed; direct 2.87 s | `phone/a2-reference/`, `a2-direct/` | no |
| AC13 (Hindi), AC29, AC31, AC37 | jest | pass | tests named above and in attempt 1 | no. Hindi is unreviewed (OW-13); no TalkBack drive (owner decision). |

## Gates (at `30587079`)

| Gate | Command | Result |
| ---- | ------- | ------ |
| all | `pnpm check` | exit 0; 316 suites, 5641 tests; coverage 90.01 / 86.44 / 84.5 / 91.47 against floors 89 / 85 / 83 / 90 |
| native bundle | `expo export --platform ios --platform android` | exit 0 |
| journeys | `pnpm journeys:test` | 303 pass, 0 fail |
| backend | `pnpm backend:test` | **not run.** `apps/mobile/src/data/` changed, which triggers the gate, but the standard suite targets the shared stack this goal may not touch, and `supabase/`, `packages/domain/` and `scripts/backend/` are unchanged. |

## Mutation checks

`docs/evidence/G19.app/mutation-checks.txt`, attempt 2 sections: 27 more guards broken one at a time, each killed by a named test. RED output: `red-30`, `red-31`, `red-32`.

## Reviews (code, security, test audit), attempt 2

No critical. Two high (no test for `ShellGate` passing the kept links or for the gym layout): tests added. Also fixed: offline rows throwing the member to Today, no retry on the Gym tab, upper-case gym ids, a not-linked answer on Permissions not removing the copies, a queued save surviving a clear or forget, expiry not rechecked while the app stays open.

## Review findings left open

- LOW: a gym access request still in flight during sign-out could keep the links again for that account (encrypted, per account); sign-out after account deletion and from onboarding or eligibility does not clear them itself (deletion erases the store).
- LOW: the kept card copy has no age limit of its own and stays on the phone (unreachable without a link) when only the link is dropped by sign-out, an auth refusal or a live answer.
- LOW: the mobile `ShellProvider` check of the 7 days happens at each new look (app return or retry), not on a timer.
- Attempt 1's open LOWs stand (strict check-in entry parse, synced entries never pruned, `visit-file.ts` date and time columns, probe env in a production profile, the listed missing tests).

## Left undone, and why

- Box 2 on the reference profile (above).
- The host reading for the direct run is to the server's card (no proxy to hold the read).
- Staff `GymMembersScreen.visit()` still queues with the server authority (optional cleanup).

## Found for other goals

- Auth and data lanes: the two cold-start server waits above.
- UI lane: the card stays scrolled past Check in after a check-in (`ui/keyboard.ts`: the still-mounted card `Screen` hears the next screen's keyboard). The timing step recovers by restarting the app (9 of 30 runs).
- The journeys sign in by phone code; the owner removed phone sign-in on `main` (21 Dec), so the integrator must expect these journeys to need another sign-in after rebase.
- G19.api follow-ups from attempt 1 stand: no gym location in the backend (every app check-in is Unverified); `gym_checkin_v1` fingerprints `clientNow`.
- A server refusal (`park`) drops pending check-ins with the other drafts.

## Requests for other lanes' files

Changed outside the gym-app lane: the kept-links files above, `features/settings/SettingsScreen.tsx` (clear on sign-out), `data/gym-*.ts` (S8 lane: `gym-checkin-outbox`, `gym-card-cache`, `gym-visits-api`, `gym-sync-loop`, `gym-outbox`, `gym-linked-cache`), `app/gym/[gymId]/_layout.tsx`, `lib/i18n/gym-visit-copy.ts`, `scripts/journeys/*` (proxy `hold` mode, per-start traces, G19O). Attempt 1's list stands (`package.json`, `app.config.ts` camera, `shell/routes.ts`, `staff-actions.ts`, `tabs.ts`, coverage thresholds raised).

## Decisions forced (for the tracker decision log)

1. NF-04: follow-up goal or restated budget (above).
2. The member's gym links are kept on the phone for up to 7 days (orchestrator decision, attempt 2).
3. Check-in is "Self check-in"/"Unverified", never "verified".
4. Probe builds only for measurement; the clock starts at the decoded scan.

## Traps hit

- Starting a command with `&` inside a background task left it running unseen; two chains then drove the phone at once. Both were stopped, their results deleted, and one clean chain run. No reported number comes from the overlapped runs.
- `uptime` load from other agents' replays: each run waited for a load under 6.
- P1-P5 and P3b passed before the security review. Phone lock released, journey app uninstalled, replay `fitlog_g19app_replay` removed.
