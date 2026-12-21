# Handoff: G19.app · Check-in, visits and offline operational review attempt 1 · plan/g19-app-visits

**Outcome claimed.** Member check-in (poster scan, durable local record first, truthful pending/unverified/Needs attention states), staff offline marking from the downloaded roster (24 h), the staff visits screen with evidence and review (O-12), and the device-file import (O-13) are built and tested. **Two of three boxes are met; box 2 (gym cold start p95 under 3.5 s) is measured and missed.** The branch is `plan/g19-app-visits` (the claim recorded `plan/g19-app`).

## Done when

| Box                                                                                                                        | Met             | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AC08: scan to durable result p95 is under 3 s on the reference device with the fixed 3G profile (`docs/evidence/G19.app/`) | **yes**         | 30 check-ins on the OnePlus CPH2381, release build `7e227dc3`, reference profile (1024/256 kbit/s, 300 ms RTT): scan to durable **p95 100 ms**, scan to result on screen **p95 131 ms**, 0 failed runs. `docs/evidence/G19.app/phone/final-checkins/**/G19C/g19-checkin-timing.json`, method in `docs/evidence/G19.app/README.md`. The clock starts at the decoded scan (a probe-build text field stands in for the camera), so camera decode time is not included. Journeys G19A (online) and G19B (offline, delivered later, original time kept, one counting visit) passed on the phone: `phone/final-reference/`.    |
| Gym cold start to a cached, actionable gym card has p95 under 3.5 s over at least 30 cold starts                           | **no (missed)** | 30 cold starts each, 0 failures, card opened by its link, Check in button drawn from the saved copy. Reference profile: **p95 8067 ms** (harness screenshot, about 0.8 s of it tooling), **p95 6134 ms** on the phone's own clock (start-up trace). Direct, no proxy: **p95 5830 ms** harness, **p95 4004 ms** phone clock. `phone/final-reference-2/` and `phone/final-direct/`.                                                                                                                                                                                                                                        |
| A stale cache cannot grant staff writes, and the original time and eligibility reasons can be inspected (tests)            | **yes**         | Tests: `data/__tests__/gym-outbox.test.ts` (new: roster authority refused with no roster), `features/gym/visits/__tests__/mark-visit.test.ts` ("a stale cache cannot grant a staff write": 24 h + 1 ms, exactly 24 h, no roster, other account, role revoked then purge), `gym-checkin-outbox.test.ts` ("the original time is kept": occurredAt = scan, clientNow = send), `features/gym/__tests__/gym-visits-screen.test.tsx` and `VisitDetail` tests (original and received time, reasons, version history). Mutation checks in `docs/evidence/G19.app/mutation-checks.txt` (every guard broken, a named test failed). |

BOXES: 2 of 3 met.

## NF-04 result and the decision it forces

The shell decides whether a member may open `/gym/<id>/card` from `loadGymAccess` on the network (`WorkspaceReady` shows "Loading your workspace" until it answers), so the saved card cannot draw before a network round trip: the cache makes the card's content instant but not the cold start. Together with device JavaScript start-up (QA-3.cold: about 1.1 s to fonts) this puts every measure over 3.5 s. QA-3.cold's Today was 4.41 s on the reference profile; the card is slower still on that profile because the access answer crosses the 256 kbit/s uplink.

**Proposed restated budget** (to be recorded like OD20-CS), measured on the same final build: gym card drawn (harness screenshot) p95 at most **8.2 s** on the reference profile and at most **5.9 s** direct; Check in committed on the phone's own clock p95 at most **6.2 s** reference and **4.1 s** direct. **Better, a follow-up goal** (shell lane, needs a security decision): keep the last good linked-gym map of the account on the phone so the member's own card route opens from it while the roles refresh (staff roles must still fail closed, so only the member `linked` map would be kept). That removes the network from the card's cold start; expected result is close to Today's device-only 3.1 s.

## Acceptance evidence

| Ledger row                     | Run                                                                               | Result                                                               | Evidence                 | Row written here?                                                                                                               |
| ------------------------------ | --------------------------------------------------------------------------------- | -------------------------------------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| AC08, NF-03                    | phone, release build 7e227dc3, 2026-12-21                                         | scan to durable p95 100 ms (< 3 s); G19A, G19B pass                  | `docs/evidence/G19.app/` | no (G23 is the last prover)                                                                                                     |
| NF-04                          | phone, same build                                                                 | p95 8.07 s / 5.83 s (harness), 6.13 s / 4.00 s (phone clock): missed | `docs/evidence/G19.app/` | no                                                                                                                              |
| AC13 (Hindi), AC29, AC31, AC37 | tests (en/hi key parity, queue never crosses accounts, 24 h roster, role revoked) | pass in jest                                                         | tests named above        | no (G23 last). AC13 Hindi text is written by the implementer and unreviewed (OW-13); no TalkBack drive (owner decision 20 Dec). |

## Gates

| Gate          | Command                                                                                                            | Result                                                                                                                      |
| ------------- | ------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------- |
| all           | `pnpm check` (includes coverage ratchet, typecheck, lint, jest, plan build)                                        | exit 0                                                                                                                      |
| coverage      | `pnpm exec jest --coverage` in apps/mobile after raising the floors                                                | 313 suites, 5541 tests pass; thresholds raised 88/84/82/89 to 89/85/83/90 (measured 89.9/86.2/84.4/91.3 on the earlier run) |
| native bundle | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0                                                                                                                      |
| journeys      | `pnpm journeys:test`                                                                                               | exit 0, all pass                                                                                                            |
| backend       | `pnpm backend:test`                                                                                                | not run: no migration, domain, scripts/backend or contract file changed                                                     |

## Inherited and used

| From      | Claim                                                                                                                          | Held?                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| G19.api   | `gym_checkin_v1`, `gym_my_visits_v1`, `gym_visits_v1`, `gym_poster_v1`, import preview and `visit.*` commands, contract 0.16.0 | Held, except the two defects below     |
| G18.app   | gym card, join, shell routes, journey sign-in/join flows                                                                       | Held (reused unchanged)                |
| QA-3.cold | screen probe, cold-start loop, reference profile                                                                               | Held; extended with a named extra band |

## Mutation checks

`docs/evidence/G19.app/mutation-checks.txt`: 20 guards broken, each killed by a named test: retryId on a reused command id, occurredAt at send time, clientNow at queue time, strict entry schema, command-id dedupe, roster freshness in `queueGymCommand` and in `markVisit`, purge on `role_revoked`, kept card cleared on leave and on a not-linked answer, self check-in never "Staff verified", strict card cache, front desk denied `visit.import`, no location in the app config, scanner duplicate, review decision id, probe field only in probe builds, wire wrapper parses the command. Two findings from the first run led to new tests (queueGymCommand guard, card-cache inner schema).

## Review findings left open

- LOW, `data/gym-checkin-outbox.ts` `checkinEntries`/`settle`: one stored entry that no longer matches the strict schema throws on read (the card would not render). Kept strict on purpose (privacy test); a per-entry `safeParse` read is a follow-up. Synced entries and their poster text are never pruned.
- LOW, `features/gym/visits/visit-file.ts`: separate Date and Time columns are read as invalid; the coordinate-header guard also refuses harmless names such as "Platform". Picker size is trusted before reading (10 MB cap applies after).
- LOW (design note): the 24 h / 72 h roster limits rest on the device clock; they are a UX limit, the server checks the live role. Staff marks send no `clientNow`.
- LOW, `app.config.ts`: nothing refuses `EXPO_PUBLIC_G19_PROBE=1` in a production EAS profile.
- Tests missing (tdd-guide): empty roster with `rows: []`, DST/other zone cases in `visit-file.test.ts`, `pick-visit-file.ts` branches, `invalid_input`/`other` hint copy tests. `44855c19` shipped `visit-file.ts` with its tests (no red capture for that file); `gym-sync-loop` and the unlink-clear test have no red capture.
- Reviewer finding fixed: logcat allowlist now `*:S`, adb error text no longer carries the serial or poster text.

## Left undone, and why

- Box 2 not met (above).
- Staff `GymMembersScreen.visit()` still queues with the server authority; the staff offline path is the new Mark visit screen. Optional cleanup.

## Found for other goals

- **Backend defect (G19.api follow-up, migration needed):** the `gyms` table and RPCs hold no gym location or radius, so the phone has nothing to measure against. `locationBand` is always `unknown`, `self_verified` is unreachable and every app check-in is Unverified. The app therefore has no `expo-location`, no location permission and no coordinate anywhere (a test pins it).
- **Backend defect:** `gym_checkin_v1` fingerprints the whole command including `payload.clientNow`, which must change on every attempt, so a retry after a lost answer gets 22023 "Command ID reused". The app works around it (a new command id with the same `visitId`, at most 3 times; the server de-duplicates on the visit id). A migration should leave `clientNow` out of the fingerprint.
- Card cold start: follow-up goal for the linked-map cache (above).

## Requests for other lanes' files

Changed outside the gym-app lane, each needed by the goal: `apps/mobile/package.json` and `pnpm-lock.yaml` (expo-camera ~57.0.6), `apps/mobile/app.config.ts` (camera plugin, no microphone, no location), `docs/architecture/004-minimum-os-and-native-versions.md` (expo-camera row), `shell/routes.ts`, `shell/staff-actions.ts` (`visit.import` is owner/manager only, as the server and `packages/domain` say; it was wrongly front desk too; new `visit.review`), `shell/tabs.ts` and their tests, `data/MemberProvider.tsx` (sync loop), `lib/i18n/en.ts` and `hi.ts` (new copy file spread in), `scripts/journeys/*` and `journeys/flows/g19-*` (probe build flag, G19A/B/C/T journeys, device allowlist shapes, timing step), `apps/mobile/coverage-thresholds.json` (raised). Existing tests adapted without weakening an assertion: `my-gym-card`, `workspace-switcher`, `h1-member-screens`, `gym-permissions` (stable-snapshot MemberProvider mock), `gym-staff-screens` (Visits describe now reads `gym_visits_v1`, same assertions), `matrix-parity`, `tabs`, `route-permissions`.

## Decisions forced (for the tracker decision log)

1. NF-04 restated budget (above).
2. Check-in is "Self check-in"/"Unverified", never "verified" (phone-asserted band plus a static poster, PRD 15.1).
3. Measurement seam: probe builds (`EXPO_PUBLIC_G19_PROBE=1`) only; the clock starts at the decoded scan.

## Traps hit

- Sentry: events carry no request, breadcrumb console or extras (checked in `lib/monitoring.ts`), so nothing of a check-in leaves the phone that way.
- The card scrolls past its Check in button after a few check-ins; the timing step stops the app and reopens the card (counted as `recovered`: 9 of 30 runs; timings kept).
- A run on a loaded host stayed on "Loading your workspace" and was discarded (kept, labelled).
- `uiautomator` and logcat reads go through the adb allowlist; new shapes were added with tests.
- Prettier rewrites unrelated files (`auth/callback.tsx`, `freeze-api.ts`); checked `git status` each time.
- P1-P5 and P3b passed (P3 and P3b run from the worktree, the harness refuses git outside it). Phone lock released, journey app uninstalled, replay `fitlog_g19app_replay` containers removed (no volumes left).
