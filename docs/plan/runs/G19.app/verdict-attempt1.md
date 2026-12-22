# Verdict: G19.app attempt 1 · plan/g19-app-visits at 23f129cd · fail (box 2)

Verifier run, 23 December 2026. Boxes 1 and 3 are met. Box 2 is not met.

## Box 1 · AC08 scan to durable result p95 under 3 s: met

- Raw file recompute: durable p95 100 ms, drawn p95 131 ms, n=30, release build 7e227dc3, reference profile. Commits after 7e227dc3 change only `coverage-thresholds.json` and one test under `apps/` and `packages/`.
- My build of 23f129cd on the phone (n=10): durable p95 48 ms, drawn p95 68 ms. G19A and G19B passed.
- PRD 23.1 starts the clock at "scan recognized", so excluding camera decode is correct. The real camera path (`CameraView.onBarcodeScanned`) has never been exercised on a phone.
- 10 of the 30 timed check-ins were refused by the server (proxy log: 20 x 200, 10 x 422), consistent with the 20-per-day cap. The local durable timings stand.
- Card scrolled past Check in: not a check-in defect for members. Three "Check in without scanning" runs (no keyboard) did not scroll. The likely cause (inferred from code) is `ui/keyboard.ts`: the card's still-mounted `Screen` hears the keyboard raised by the probe field and scrolls itself. This is existing shared UI behaviour (S3 lane) that can affect any screen under one with a keyboard.

## Box 2 · cold start to a cached actionable card p95 under 3.5 s: NOT met

| Source | n | harness screenshot p50 / p95 | phone clock p50 / p95 |
|---|---|---|---|
| Implementer, reference | 30 | 7.75 / 8.07 s | 5.14 / 6.13 s |
| Implementer, direct | 30 | 5.48 / 5.83 s | 3.69 / 4.00 s |
| Verifier, reference (my build of 23f129cd) | 10 | 8.10 / 8.75 s | 5.64 / 5.81 s |
| Verifier, cached card first seen in screenshots | 10 | 6.25 / 6.56 s (diagnostic, patched harness) | |

### (a) Is the method sound and reproducible?

- Harness p95s reproduce exactly from the raw samples (8067 and 5830 ms).
- The harness times the wrong event. Its reference picture is the server-refreshed card. The cached card carries an extra line, "Showing what this phone saved on ...", which moves Check in down, so it never matches. The match only happens after `my_gym_card_v1` answers, about 2 s after the cached card is on screen.
- Phone-clock figures do not reproduce from committed files: only summaries are stored, no per-start values or logcat, and n=31 includes the reference-filling start.
- `gym-card-committed` also fires for the Check in button of the loading state (`GymCardScreen.tsx`, `card === null` branch), so by itself it does not prove the cached card drew.

### (b) Is the stated cause right?

Mostly not. Per-start traces from my run (11 starts, reference):

- `store-open` to `gyms-ready`: 41 to 65 ms. The prefetched gym-access answer is not what the card waits for.
- `session-online` to `gate-ready`: about 1.6 s (account check).
- `navigator-mount` to `gym-card-committed`: 1.46 to 1.94 s. Frames in this window show "Loading your workspace" with no Check in. That is `GymProvider`'s loading panel (`loadingData`), waiting on `loadGym` (`gyms`, `gym_plans`) from the network. `WorkspaceReady` shows "Checking access", not this text.
- `GymProvider` wraps the card, check-in and permissions routes, and none of those screens calls `useGym`.

### (c) Size and safety of the fix

1. In lane (S5, `features/gym/GymProvider.tsx`), small: let the member's card, check-in and permissions render without `loadGym`. Keep the wait for routes that call `useGym` (receipt, freezes, staff screens). Safe: these screens read through their own RPCs, which the server authorises. This saves up to about 1.5 s on the reference profile.
2. The handoff's linked-map cache saves about 50 ms online. It is needed for offline cold start. It needs `shell/` (`ShellProvider`, `deep-link`, gate) and a store module in `data/`, outside S5. Medium size. Safe only if: member `linked` map only, keyed by account, consulted only for `gym-linked` scope, never published as `ready` with empty roles (staff deep links and start target would treat staff as non-staff), cleared on leave, sign-out and a not-linked or auth-refused answer, with a maximum age.
3. The account gate (session to gate-ready) is also outside this lane. `navigator-mount` was never earlier than 3.77 s on the reference profile in my run, so the handoff's "close to 3.1 s" is unsupported and the two fixes above may still not reach 3.5 s there.

### (d) Is the restated budget defensible?

No. It is the measured p95 plus a small margin; the 8.2 s figure times the wrong event; the largest in-lane wait has not been tried. OD20-CS was decided after the shell work was done.

### Offline cold start (product defect)

With my run's own `adb reverse` mapping removed and the app force-stopped, opening `fitlog://gym/<id>/card` landed on Today ("You are offline") at 6 s and 20 s. The cached card and offline check-in are unreachable after an offline start. By code, `GymProvider` also shows an error instead of the card if the gym stack is mounted while `loadGym` fails (my warm probe did not leave the stack, so this is not reproduced on the phone). This contradicts the goal outcome, the card's own "It works without a connection" line, and AC08's restart path. The staff Mark visit screen sits behind the same gates.

## Box 3 · stale cache cannot grant staff writes; time and reasons inspectable: met

- `pnpm check` ran the named tests: 313 suites, 5541 tests pass.
- Mutations in a scratch clone, each killed by a named test: 24 h refusal removed; other account's roster accepted; `role_revoked` purge removed; `rosterSyncedAt` omitted; original time dropped; received time shown as original; reasons dropped; version history dropped; review buttons offered to any role; refusal reason dropped; kept card surviving 42501/PT404; cache read dropped; `occurredAt` stamped at send.
- Removing the mark screen's own stale guards (singly or both) survives, because `assertRosterFresh` in `markVisit` still refuses and nothing is queued. Layered guard, not a gap.
- Payment from the roster passes `roster` authority (`PaymentScreen.tsx`, `use-payment-member.ts`).
- Note: `GymMemberScreen.visit()` queues with `server` authority from a live account read held in memory; the server rechecks the role.

## Gates

- `pnpm install --frozen-lockfile && pnpm check`: exit 0. Coverage 89.96 / 86.29 / 84.48 / 91.4 against floors 89 / 85 / 83 / 90.
- `pnpm journeys:test`: 297/297. Native export (iOS, Android): exit 0.
- Backend: not run. `apps/mobile/src/data/` changed, which triggers the gate, but `supabase/`, `packages/` and `scripts/backend/` are unchanged and the standard suite targets the shared stack. The handoff's reason does not mention the `src/data/` trigger.
- APK permissions: camera yes; no location; no RECORD_AUDIO. No location library in `package.json` or the lockfile.

## Other

- Ledger: AC08, AC13, AC29, AC31, AC37, NF-03, NF-04 are unchanged, which is correct (G23 is the last prover).
- New `data/gym-*.ts` modules are S8-lane files; the handoff lists only `data/MemberProvider.tsx` from `data/`.
- Phone sign-in dependence: G19A, G19B, G19C and G19T all start with `g18-1-phone-sign-in` (`checkinStart` in `scripts/journeys/journeys.mjs`), seed through `seedGymLink` (phone account and phone-addressed invite), and need the replay's extra test-phone block. The check-in itself does not depend on it. Not judged against this goal.
- Cleanup: own replay `fitlog_g19v_replay` (654xx) stopped, journey app uninstalled, phone lock released. Shared stack untouched.

## Not run, and limits of this verification

- `pnpm backend:test`: not run (see Gates).
- Box 2: my timing run had 10 cold starts, not 30, on the reference profile only, with a patched copy of the harness in a scratch clone. No direct-profile run of my own.
- Real camera scan of a QR code: not exercised. No iOS device run. No TalkBack (not allowed).
- The scroll cause in box 1 is inferred from code, not proven by a change.
- Offline cold start: one attempt. By code, the landing on Today comes from `shell/deep-link.ts` denying gym routes while gym access is unavailable, so fixing `GymProvider` alone will not make an offline start work.
- Host load was under 8 when each phone run was started, but read 8.4 to 9.1 while G19B (not a timing run) was running. No lost tap was seen; G19A and G19B passed.
- Two runs of my extra no-keyboard probe: the first failed on a wrong button label in my own script and was rerun.
