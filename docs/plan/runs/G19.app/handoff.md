# Handoff: G19.app · Check-in, visits and offline operational review · attempt 2 · plan/g19-app-visits

**Outcome claimed.** Member check-in, staff offline marking, the staff visits screen and the device-file import are built and tested (attempt 1). Attempt 2 removed the gym workspace load from the member's card, check-in and permissions routes and added an offline cold start to the card. **Two of three boxes are met. Box 2 is still missed on the reference profile** (p95 3.98 s against 3.5 s, down from 6.13 s); it is under budget on the direct profile by the phone's clock (2.87 s). The app code was built and measured at `30587079`; later commits are evidence and this handoff.

## Done when

| Box | Met | Evidence |
| --- | --- | -------- |
| AC08: scan to durable result p95 is under 3 s on the reference device with the fixed 3G profile (`docs/evidence/G19.app/`) | yes | 30 check-ins on the final build, reference profile: durable p95 95 ms, result on screen p95 115 ms, 0 failed (`docs/evidence/G19.app/phone/a2-reference/`). The clock starts at the decoded scan (probe-build text field), so camera decode is not included; the camera scan path has never been exercised on the phone. |
| Gym cold start to a cached, actionable gym card has p95 under 3.5 s over at least 30 cold starts | **no** | 30 starts each, 0 failures. Reference: **p95 3980 ms** phone clock (launch to kept card committed with Check in), 4797 ms host screenshot. Direct: **2871 ms** phone clock, 4771 ms host (to the server's card). Per-start stages and log lines in `phone/a2-reference/`, `phone/a2-direct/`; breakdown in `docs/evidence/G19.app/README.md`. |
| A stale cache cannot grant staff writes, and the original time and eligibility reasons can be inspected (tests) | yes | `data/__tests__/gym-outbox.test.ts` (roster authority refused with no roster), `features/gym/visits/__tests__/mark-visit.test.ts` ("a stale cache cannot grant a staff write": 24 h + 1 ms, exactly 24 h, no roster, other account, role revoked), `gym-checkin-outbox.test.ts` ("the original time is kept"), `features/gym/__tests__/gym-visits-screen.test.tsx` (original and received time, reasons, version history). Added this attempt: `deep-link.test.ts` "links kept on this phone" (every staff and either-role route stays closed), `shell-gate.test.tsx`, `gym-layout.test.tsx`. |

BOXES: 2 of 3 met.

## Cause (correcting attempt 1)

Attempt 1 said the gym access answer was the wait. It was not (41 to 65 ms). `GymProvider`'s `loadGym` held "Loading your workspace" over every route under `/gym/<id>`; the rest is the account gate and the profile read before the gym screens exist.

## What was done

- `GymProvider` is split into `GymLoader` (holds state, loads only once a screen that needs the gym is open) and `GymScreenGate` per route. `card`, `checkin` and `permissions` open for a linked member without it.
- **Outside this lane, by orchestrator decision:** a kept map of the member's gym links (`data/gym-linked-cache.ts`; `shell/ShellProvider.tsx`, `deep-link.ts`, `ShellGate.tsx`, `linked-member.ts`, `GymTabScreen.tsx`). It holds links only (no role), in the account's own encrypted store, checked against the account, at most 7 days old (5 minutes of clock slack). It is offered as `cachedLinked`, never as `gyms: ready`, only while the live answer is loading or unreadable, and read for `gym-linked` routes only. It is removed on leave, sign-out from Settings, a live answer without the link, an auth refusal, and a card read or check-in refusal saying the link is gone; a server refusal or erasure drops it with the other drafts (`park`/`clear`).
- Offline card: Check in sits above the failed-read warning; receipts and freeze requests say they need a connection; the Gym tab offers the card and a retry; a card read that answers asks for the gym access again.
- Offline on the phone (journey G19O, passed on the final build): proxy refusing everything, force-stop, card opened by its link, check-in saved, listed as "Saved on this phone", delivered after the network returned and counted once with the scan's time (`phone/a2-offline/`).

## The decision box 2 needs

PRD §23.1: "p95 <3.5 s process start→cached actionable own gym card, ≥30 cold starts; fresh-login network flow measured separately". It names no network profile; the reference profile misses (3.98 s), the direct one meets it by the phone clock (2.87 s). The box is left at "no".

What is left is mostly two steps outside this goal's lane: the account gate (`OnboardingGate` reads the account from the server; p50 1.48 s reference, 0.92 s direct) and `openMemberStore` asking the server for the profile (p50 0.64 s, 0.32 s). Gym-screen work is about 0.14 s. About 0.9 s of those two steps changes with the network (the whole gap between the profiles); the rest is not broken down. With both steps removed entirely the reference starts would be p95 1.65 s: a floor by arithmetic, not a measurement.

- **Recommended:** a follow-up goal for the auth and data lanes to open the workspace from the phone's copy for an activated account and confirm it behind the screen. It needs a security decision, and it would speed every cold start, not only the gym card.
- **Otherwise restate the budget** (as OD20-CS did for Today): phone clock p95 at most 4.1 s on the reference profile and 3.0 s direct, on this build.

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

## Inherited and used

| From | Claim | Held? |
| ---- | ----- | ----- |
| G19.api | `gym_checkin_v1`, `gym_my_visits_v1`, `gym_visits_v1`, `gym_poster_v1`, import preview, `visit.*` commands, contract 0.16.0 | yes, except the two follow-ups above |
| G18.app | gym card, join, shell routes, journey sign-in and join flows | yes (card and layout changed here) |
| QA-3.cold | screen probe, cold-start loop, reference profile, start-up trace | yes; extended with named bands and marks |
| Attempt 1 verifier | the card's added wait was `loadGym`, not the gym access answer | yes: removing it took the reference phone p95 from 6.13 s to 3.98 s |

## Mutation checks

`docs/evidence/G19.app/mutation-checks.txt`, attempt 2 sections: 27 more guards broken one at a time, each killed by a named test. RED output: `red-30`, `red-31`, `red-32`.

## Reviews (code, security, test audit), attempt 2

All three reviewed `23f129cd..ce388421`. No critical. Two high (no test for `ShellGate` passing the kept links or for the gym layout): tests added. Also fixed: offline rows throwing the member to Today, no retry on the Gym tab, upper-case gym ids, a not-linked answer on Permissions not removing the copies, a queued save surviving a clear or forget, expiry not rechecked while the app stays open. These fixes are commit `30587079`; a second security review of `ce388421..30587079` found nothing critical, high or medium, and four LOW items (the first four below). The code and test reviews did not see that commit.

## Review findings left open

- LOW, `data/gym-card-cache.ts` `clearCachedCard`: it still returns early when the snapshot is empty, so a card save still queued can outlive a `PT404` answer (the link is forgotten, so the card is not shown). Fix: always write through `mutateDraft`.
- LOW, `shell/ShellProvider.tsx` success handler: an access read sent before Leave or sign-out can answer after the clear and keep the old link again (the server still refuses access). Fix: a removal counter that makes older reads skip the save.
- LOW, `features/settings/DeleteAccountScreen.tsx` `signOutThisDevice`: does not clear the kept links itself.
- LOW, `shell/ShellProvider.tsx`: the 7 days is checked at each new look (app return, retry, cache change), not on a timer.
- LOW: sign-out from onboarding or eligibility does not clear the links. The kept card copy has no age limit of its own and stays on the phone (unreachable without a link) when only the link is dropped by sign-out, an auth refusal or a live answer.
- From attempt 1: `data/gym-checkin-outbox.ts`: one stored entry that no longer matches the strict schema throws on read (kept strict for the privacy test); synced entries and their poster text are never pruned.
- From attempt 1: `features/gym/visits/visit-file.ts`: separate Date and Time columns read as invalid; the coordinate-header guard also refuses names such as "Platform"; picker size is trusted before reading (10 MB cap applies after).
- From attempt 1 (design note): the 24 h and 72 h roster limits rest on the device clock (the server checks the live role); staff marks send no `clientNow`.
- From attempt 1: nothing in `app.config.ts` refuses `EXPO_PUBLIC_G19_PROBE=1` in a production EAS profile.
- From attempt 1, tests missing: empty roster with `rows: []`, DST and other zones in `visit-file.test.ts`, `pick-visit-file.ts` branches, `invalid_input`/`other` hint copy. `visit-file.ts`, `gym-sync-loop` and the unlink-clear test have no RED capture.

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

Changed outside the gym-app lane, over both attempts:

- The kept-links files above, and `features/settings/SettingsScreen.tsx` (clear on sign-out).
- `data/gym-*.ts` (S8 lane: `gym-checkin-outbox`, `gym-card-cache`, `gym-visits-api`, `gym-sync-loop`, `gym-outbox`, `gym-linked-cache`), `data/MemberProvider.tsx` (sync loop).
- `app/gym/[gymId]/_layout.tsx`, `lib/i18n/gym-visit-copy.ts`, `en.ts` and `hi.ts` (the new copy file spread in).
- `apps/mobile/package.json` and `pnpm-lock.yaml` (expo-camera), `app.config.ts` (camera plugin, no microphone, no location), `docs/architecture/004-minimum-os-and-native-versions.md`.
- `shell/routes.ts`, `shell/staff-actions.ts` (`visit.import` owner and manager only; new `visit.review`), `shell/tabs.ts` and their tests.
- `scripts/journeys/*` and `journeys/flows/g19-*` (probe build flag, G19 journeys, proxy `hold` mode, per-start traces, device allowlist shapes), `apps/mobile/coverage-thresholds.json` (raised in attempt 1).

## Decisions forced (for the tracker decision log)

1. NF-04: follow-up goal or restated budget (above).
2. The member's gym links are kept on the phone for up to 7 days (orchestrator decision, attempt 2).
3. Check-in is "Self check-in"/"Unverified", never "verified".
4. Probe builds only for measurement; the clock starts at the decoded scan.

## Traps hit

- Starting a command with `&` inside a background task left it running unseen; two chains then drove the phone at once. Both were stopped, their results deleted, and one clean chain run. No reported number comes from the overlapped runs.
- `uptime` load from other agents' replays: each run waited for a load under 6.
- P1-P5 and P3b passed before the security review. Phone lock released, journey app uninstalled, replay `fitlog_g19app_replay` removed.
