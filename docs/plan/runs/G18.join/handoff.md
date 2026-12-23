# Handoff — G18.join · Gym linking for accounts without a verified phone        attempt 1 · plan/g18-join · HEAD is in the final block

**Outcome claimed.** An account with no verified phone asks to join with an invite code, shows a 6-digit code, and is linked only when an owner or manager types that code; owner and manager can unlink a wrong link; the verified-phone route is unchanged.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| An account with no verified phone can ask to join with an invite code and is linked only after a staff confirmation (or an equally strong proof); the wrong person, a minor, a replayed or expired code, a duplicate identity and an already-linked claim are refused or routed idempotently (tests, mutation-checked), and nothing private is shown to staff | yes | `scripts/backend/verify-gym-join.mjs` (33 checks) on a disposable replay; mutation checks `docs/evidence/G18.join/mutation-checks.txt` (server) and `mutation-checks-app.txt` (18 app guards, 0 missed) |
| The member and staff screens work on an Android release build signed in by email (journey), and the contract is published (SP3) | yes | Contract 0.20.0 (`packages/domain/contracts/0.20.0.json`, sha256 `432b36a9…`, regenerated on top of G22.api's 0.19.0; `private.contracts` matches). Journeys on a release APK (`com.fitlog.app.journeys`, gym pilot, commit `de23c2eb` before the rebase, now `5edf1efc`, sha256 `96af0d82…`), OnePlus CPH2381 Android 14, 23 Dec 2026, replay 648xx: 7 passed, 0 failed. G18E (English) and G18H (Hindi) member by email, G18O owner by email confirms on screen, G18D decline, G18M minor refused, G18P phone route, G19A check-in after the email join. `docs/evidence/G18.join/phone/run-1/2026-12-23/061804Z-phone-CPH2381-android14/summary.json` and its captures |

## How this route compares to the phone check
The phone route proves control of the number on the register (sign-in code) and possession of the invite code. This route proves possession of the invite code and of an email account, and that an owner or manager saw the requester's 6-digit code. It does **not** prove control of the register number. It binds the account to whoever read the code to the staff member, so its strength rests on staff identifying that person. Staff see name, member number, masked register phone, join date, request date, tries left, and the email only if the member switched sharing on.

**Proposed decision row (owner's to accept):** "An account without a verified phone is linked after an owner or manager types the member's 6-digit code. Staff confirm only a person they have identified, in person or by calling the register number. This is accepted as weaker than the phone check for members who are not present."

## Server rules worth checking
- One pending request per invite, per register row and per account and gym; it expires with the invite.
- Five wrong codes decline the request and revoke the invite; the count carries over to a later request on the same invite. One account can ask five times on one invite.
- Refusals share the claim budget (10 in 15 minutes, 429 `claim_rate_limited`).
- An account with a verified phone is answered `use_verified_phone`; a mismatching number never falls through to staff.
- Staff cannot confirm their own request. Command IDs replay the stored answer.
- Requests are voided when the invite is revoked, expired or claimed, or the row is archived. Rows are registered for account erasure. The email is not stored.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | exit 0 on 23 Dec after the rebase onto main `0b570bcd` (G22.app) |
| Backend | `node scripts/backend/replay-g18join.mjs verify` (fresh replay 648xx; never the shared stack) | all 44 suites passed on a fresh `fitlog_g18join_replay` (includes G22.api's four), join suite 33 checks, `private.contracts` matches 0.20.0; replay stopped |
| Export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android` | exit 0 |
| Journey unit tests | `pnpm journeys:test` | 304 pass, 0 fail |

The rebase from main `9be48a9f` onto `0b570bcd` added G22.app under this branch, with one conflict in `more-entries.test.ts` (`joinRequests`, `challenges` and `referrals` all kept); only `pnpm check` and `node --test scripts/ci/*.test.mjs` (131 pass) were rerun, so the other results here predate it, as do the commit hashes cited above (`5edf1efc` is now `9f376ed8`).

## Mutation checks
Server: `scripts/backend/mutate-g18join.mjs <replay dir>`, 63 of 63 caught before the G22 rebase (`docs/evidence/G18.join/mutation-checks.txt`; the G18.join migration did not change in the rebase), and 3 of 3 selected rerun after it (`mutation-checks-rebased.txt`, includes a new read-policy mutation for the privacy check). Each line names the check that failed. Two checks were MISSED on the first run (counted refusals of a real code; the offboarded clause) and were strengthened. App: `docs/evidence/G18.join/tools/mutate-app.mjs`, 18 of 18 caught.

Not caught on their own because an earlier guard answers first: the archived-row check inside confirm (the archive trigger closes the request), and the one-pending-per-invite index (the gym lock serialises asks). Both are defence in depth.

Test order: the server suite was red against a naive skeleton (`red-backend.txt`), and the review fixes were red first (`red-review.txt`, `red-review-app.txt`). Several app tests landed in the same commit as their screens.

## Review findings
security-reviewer, code-reviewer and tdd-guide ran (sonnet). P1 to P5 and P3b passed (P3 and P3b run as in-worktree `git grep main`). Fixed: G18O seed expected the wrong status (high); cross-gym unlink untested (high); email sharing could not be turned off on a retry; unlimited ask and withdraw; wrong-code count reset by a new request; closed or banned accounts listed to staff; restored request hid a linked invite or an older pending one; withdraw after a staff decision; stale waiting note; unlink reported failure when only the refresh failed; the privacy check now seeds body, meal and workout records, asserts the link and reads them as their owner.

## Review findings left open
- low · migration `gym_join_command` · confirm does not re-check that the requester still has no verified phone (checked at request time).
- low · migration `member.unlink` · `gym_member_prefs` (utility messages choice) stays on the register row for the next account; self-unlink already does this.
- low · `gym-join-api.ts` · decline and unlink use a new command ID per press, so a retry after a lost answer gets a 409, not the stored answer.
- low · `JoinRequestsScreen.tsx` · a `request_closed` or `request_expired` card stays until the screen is reloaded.
- low · `JoinGymFlow.tsx` · `use_verified_phone` reuses the "different number" refusal text.
- medium (tdd-guide) · no check confirms an archived row (`member_archived`); the archive trigger closes the request first, so the clause is not reachable in a test.
- medium (tdd-guide) · the "revoked invite" confirm case only expires the invite; revocation is covered by the voiding check.
- medium (tdd-guide) · the adult boundary is tested one day past 18 and three days short, not on the birthday in the profile's time zone.

## Shared files edited (integrator)
- `packages/domain`: `contract.ts`, `index.ts`, `contracts/manifest.json`, `fixtures/gym-permissions.v1.json`. Already rebased on G22.api's 0.19.0.
- `apps/mobile/src/data/database.types.ts` (five RPCs only), `shell/routes.ts` and its pin test.
- `scripts/backend`: `gym-fixtures.mjs`, `verify-gym-tenancy.mjs` (profiles readers and command list), `verify-account.mjs` (actor references 51 to 53).
- `package.json` (`backend:test:replay-g18join`; its suite list is G21's, G22's own and `verify-gym-join`). `verify-gym-join` is not in plain `backend:test`, it needs the replay's test numbers.
- `scripts/journeys/*` and `journeys/flows/g19-1-card.yaml` (comment only).

## G19.app journeys
G19A, B, C, O and T now start with email sign-in, ask, staff confirmation through the RPC (`steps/gym-join-confirm.mjs`), then the card. They need no phone sign-in; `seedGymLink` still takes a register phone from the replay's test block, so a journey replay keeps the phone block in its own config copy.

## Acceptance evidence
| Ledger row | Run | Result | Evidence | Row written here? |
|------------|-----|--------|----------|-------------------|
| AC07, AC23 | disposable replay, 23 Dec | partial, this route only | as above | no (G23 is the last prover) |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G18.api | invite send, claim, rate gate, card | yes, its suite runs in the replay verify |
| G18.app | join screens and journeys by phone | yes; phone route kept as G18P and G18W |

## Left undone, and why
G19B, C, O and T were moved to the email route and checked by the journey unit test and by hand, not run on the phone; they share their first five steps with G19A, which passed. From the APK commit to the last rebase the only app source changes were the regenerated types and the removal of one redundant line in `JoinGymFlow.tsx` (`git diff --stat de23c2eb 64ce49d1 -- apps/mobile`; the rest is `.env.example` from PL-6); HEAD now also has G22.app's app code, which the APK did not contain. Hindi strings are unreviewed. The review findings above.

## Found for other goals
- The app has no screen where staff send an invite (`gym_invite_command_v1` is unused), and no SMS provider exists, so how a member receives the code is still open.
- When phone sign-in is removed (branch `ui/auth-redesign`), journeys G18P and G18W and `g18-1-phone-sign-in.yaml` stop working and should be dropped.

## Requests for other lanes' files
None beyond the shared files above.

## Decisions forced
The proposed decision row above.

## Traps hit
- A request made by someone else on the same invite is answered `contact_gym`, not "pending".
- `gym_roles` rows cannot be deleted; revoke them.
- The first ask answers `requested`; only a repeat answers `pending`.
