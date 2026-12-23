# AP-6 follow-up: a refused visit mark or check-in can be sent again

Branch `fix/refused-visit-mark-resend`, from `main` at f6f9537a. No status, contract or migration change.

## The finding
A gym send that runs after the account is banned, and before the app learns of it, is refused with no named reason: `PT404`
for a staff visit mark, `42501` for a member's check-in. The entry was kept (and parked and restored) but filed as needing
attention, and could only be removed. A refused check-in could only be removed from the result screen of the same visit to
the check-in screen; later the gym card listed it with no control.

## The fix
- `canResendVisit` / `resendVisit` (`data/gym-outbox.ts`) and `canResendCheckin` / `resendCheckin`
  (`data/gym-checkin-outbox.ts`): only an entry refused with **no named reason**, only for the account that queued it, and
  only that entry. The same command id, visit id, time and payload go out again, so it cannot record a second visit. The
  server judges role, link, roster age and an owner's reconciliation afresh. A check-in's `retries` count starts again.
- "Send again" on the visits screen, on the check-in result, and on the member's gym card, which now also shows the reason
  and "Remove from this phone" (`features/gym/checkin/WaitingCheckin.tsx`). Hindi added (unreviewed, OW-13).
- A refusal that named its reason (role revoked, link ended, old roster, poster, time, unreadable) and a conflict stay
  remove-only (PRD 20.1.1).
- Entries already stuck on a phone get the button too: nothing about the stored shape changed.

## Evidence
- Red first: commit 849846c1, then the fix 3d838e2e. Red run: `Tests: 38 failed, 67 passed, 105 total`.
- `data/__tests__/gym-resend.test.ts` and new cases in the visits, check-in and gym card screen tests.
- Mutation checks, each caught by a named test: owner, reason, status and kind guards of the predicates; the check at write
  time; the retries reset; only the chosen entry re-queued; the send started; the card's reason.
- `pnpm check` and the iOS and Android export: see the results at the end of this file.
- `pnpm backend:test` not run: nothing on the server changed, and this task was not to touch the shared stack. No phone run.

## Reviews
`code-reviewer`, `security-reviewer`, `tdd-guide`: no critical or high. Fixed: the visit mark's refusal code in the comment
and mocks; tests for "only the chosen entry", the immediate send and the card's reason.

## Left open
| Severity | Finding |
|----------|---------|
| medium | **A payment refused in the ban window is still stuck.** The AP-6 handoff says a payment can be sent again from Reconcile; it cannot: `ReconcileScreen` gives a `rejected` payment no action, and `reconcile-screen.test.tsx` pins that. Changing it is a product decision (PRD 20.1.1: staff cannot push a refused payment through). Removing it is still possible. |
| low | Revoked staff who are also a linked member get `42501` with no hint, so they may see "Send again"; the server refuses every time. A `role_revoked` hint in that branch needs a migration. |
| low (predates) | `gym_checkin_v1` carries no owner id, so the server cannot refuse a check-in sent under a session that changed between the app's account check and the request. |
| low (predates) | A mark sent again while a send is running waits for the next one (15 seconds at most). |
| low (predates) | A `42501` check-in refusal also drops the kept gym card, so the result screen says "Gym" in place of its name until the card is read again. |
| low | "Send again" is not rendered in a Hindi or 200% text test. |

## Gate results

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0; mobile 385 suites, 6883 tests passed |
| export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 |
