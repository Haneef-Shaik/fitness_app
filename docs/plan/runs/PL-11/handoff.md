# Handoff — PL-11 · Tell an erased account it was erased        attempt 3 · plan/pl-11 · e09b2a25 (code head)

**Outcome claimed.** One sessionless RPC says `erased` only for a register-confirmed erasure and `unknown` for every other
id, and the app tells an erased member so while a revoked session is asked to sign in again. Attempt 1 failed boxes 1
and 3 (`verdict-attempt1.md`), attempt 2 failed box 3 (`verdict-attempt2.md`); all are fixed.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A versioned RPC `account_erasure_status_v1(p_user)` that works without a session returns `erased` only for an account whose erasure the tombstone register has confirmed, and `unknown` for every other id (live, revoked, never existing) with the same reply shape, is rate-limited and returns nothing else; integration tests on a disposable replay cover a live account, a revoked token, a never-existing id and an erased one | yes | `supabase/migrations/20261229090000_pl11_erasure_status.sql`; `scripts/backend/verify-erasure-status.mjs`, "verify-erasure-status passed, 17 checks" (`docs/evidence/PL-11/fresh-replay-run.txt`); 18 of 18 guard mutations caught (`docs/evidence/PL-11/mutation-checks.txt`) |
| It ships with the contract version bump and snapshot, regenerated `database.types.ts` and a row in `docs/evidence/QA-9/rpc-test-inventory.md`, and the retention rule (the signal lasts as long as the tombstone) is written in the architecture record | yes | contract 0.21.0 (`packages/domain/contracts/0.21.0.json`, sha256 17bd67c2f780e795f116ad4f8bfc70d6683e8520e80ef5b1ac355ca619b4e232); one added line in `database.types.ts`, generated from the replay with `--schema public`; inventory §1.11; architecture 003 §3.3 "Erasure signal", §4.11, §4.12, revision row. Unchanged in attempt 2 except the §4.11/§4.12 and inventory wording for the limit |
| The app tells an erased member so in plain words, and a merely revoked session still asks them to sign in again (screen tests) | yes | `apps/mobile/src/data/__tests__/erasure-notice.test.tsx` (real `MemberProvider`, gate, `forgetAccount` and status call; network and storage faked), with `erasure-signal.test.ts`, `features/auth/__tests__/erasure-pending.test.ts` and `forget-refused.test.ts`; 47 of 47 mutations caught (`docs/evidence/PL-11/mutation-checks-app.txt`, rerun with `python3 -I docs/evidence/PL-11/mutate-app.py`). No device run, as the task required |

## Fixed in attempt 3 (box 3)
- **A late notice does not call the account theirs.** Every notice told after the one that follows the refusal goes
  through one function and now reads "An account used on this phone was erased", with no "your account" and no
  instruction to create one (English and Hindi). "Your account was erased" appears only on the notice that directly
  follows the refusal. The verifier's sequence is a screen test.
- **An old record never touches a live account.** The record is dropped when the gate, or the status check of an account
  opened offline, reads the account as `active` (the status check also needs a readable profile). A start that holds the account's sign-in (open, offline or not admitted)
  does not clear it on the record alone. A late `active` answer cannot remove what a newer refusal wrote.
- 003 §3.3 says what the phone really keeps. Red run: `red-attempt3.txt` (13 failures before the fix).

## Fixed in attempt 2
- **Limit per /64.** IPv6 callers are keyed by their /64 before hashing; IPv4 by the full address, including IPv4-mapped
  IPv6; a header that does not read as an address goes into one shared bucket and never raises. Three new checks failed
  on the old SQL first (`red-attempt2.txt`). What remains (callers spread over many networks, or one subscriber holding
  a /56 or /48, can still fill the overall window) is in 003 §4.12.
- **A confirmed erasure is kept until it has been shown.** The phone keeps a short record per refused account (erased,
  cleared, told). The confirmation is written before anything is cleared, so a killed app still tells at its next start.
  A late `erased` shows the notice when the app is signed out. Red runs: `red-attempt2-app.txt`,
  `red-attempt2-review.txt`.

## What the app does
- A refusal that does not itself say the account is gone parks the unsent sets as before, shows the existing "sign in
  again" notice, and asks the RPC with a plain request (publishable key, no session). Only a 200 that parses to exactly
  `{status:'erased'}` deletes anything; the notice then changes to the erased one.
- A still-unconfirmed account is asked about once at each later start. A re-admitted account is dropped without asking.
- A record goes once the account is cleared and the notice has been drawn with the app in front, or when the server
  answers for the account as active.
- A notice still owed waits while another account is open, and shows at a later start that is signed out. It is looked
  for once per start, not at every sign-out.
- The onboarding gate sends a refused session to the same notice. **Behaviour change:** before, a 42501/403 found by the
  gate showed the generic connection error with Retry. No existing test had to change.

## Acceptance evidence
`status.mjs show PL-11` lists no ledger rows. None written.

## Gates
`check`, the CI script tests and the export ran on `e09b2a25`. The backend rows are from attempt 2: nothing under `supabase/`,
`scripts/` or `packages/` changed since.

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0; mobile 328 suites, 5904 tests; statements 90.37, branches 86.79, functions 85.1, lines 91.75 |
| backend, fresh replay | `pnpm backend:test:replay-pl11` | exit 0; "all 29 suites, the SQL lint and the contract check passed on a fresh fitlog_pl11_replay"; replay stopped |
| `pnpm backend:test`, part by part | **not run as one command** | it targets the shared 55321 stack, which does not have this migration and must not be changed. Its parts ran on disposable PL-11 replays (the rows above and below); `check-sql-sources` and `check-auth-config` passed on the checkout. **Not run at all: `verify.mjs`**, which is hard-wired to 55321 |
| backend, the other `backend:test` suites | `verify-freeze-projection`, `-gym-owner`, `-auth-email`, `-ac16`, `-set-merge`, `-push`, `-fixtures`, `-body-fixtures`, each pointed at a fresh replay | "all 8 passed; the replay was stopped" (`docs/evidence/PL-11/remaining-suites-run.txt`) |
| not in `backend:test`, not run | `verify-gym-messages`, `-link`, `-visits` and the other G18 to G22 suites, `verify-relink` | not run; this goal changes no gym table or route |
| scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| scripts | `node --test scripts/backend/*.test.mjs` | 315 pass, 0 fail |
| export | `expo export --platform ios --platform android` | exported |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-7 | `actors.erased_at` is set only after the register receipt, or by `restore_tombstones` | yes (read, and covered by the new suite) |
| MB-7 | a deleted account's refresh reads `refresh_token_not_found`, like a revoked one | yes |
| AR-1 | `private.rate_windows` exists for traffic limits | **no**: it was never built, so this goal adds its own small counter table |

## Mutation checks
Database (`mutate-pl11.mjs`, replay only): every id erased; a mere request counted as erased; never says erased; no
per-caller limit; erased ids not limited; first `X-Forwarded-For` entry trusted; IPv6 keyed on the full address;
IPv4-mapped left as IPv6; an unreadable value keyed on itself; no overall ceiling; no pruning; counters readable; `anon`
given usage on `private`; a second anonymous function; and, for both standing guards, a second anonymous function and
the route granted to `PUBLIC`. App: see `mutation-checks-app.txt`.

The first red run (`red.txt`) stops at "psql exited 1" because the table did not exist, so it shows little; the mutation
runs are the proof that the checks can fail.

## Review findings
Attempt 2: `code-reviewer`, `security-reviewer` and `tdd-guide` found no critical or high; two medium and one low were
fixed. Attempt 3: `code-reviewer` on the box 3 diff found the offline and not-admitted gaps (fixed in `164e884f`), and a
second pass on that fix found the late `active` answer (fixed in `56110171`, with a test that fails without it). The
status check was then also made to require a profile, as the gate does (`e09b2a25`, with a test and a mutation).
**Those last two fixes, a few lines each, were not reviewed again.**

Left open, all low:
- `20261229090000`: the address hash is unsalted, and the last windows stay until the next call prunes them.
- `20261229090000`: trust in `cf-connecting-ip` assumes the hosted edge overwrites it; not confirmed. The overall ceiling
  does not depend on it.
- 003 §4.11: gym staff who kept a `linked_user_id` can learn that the account was erased (recorded as a residual).
- On a shared phone the late notice may be read by someone else, and then counts as told, so the erased account's owner
  may not see it on that phone. It names no one.
- An unconfirmed record is dropped at the next start if the refused marker could not be saved.
- A gate `user_not_found` landing just after a sign-out shows the notice without `forgetRefused`.
- An erased account refused again while the status call fails shows "sign in again".
- The record holds 20 accounts, so a 21st could push out an untold one; two untold accounts at once are not tested.
- `forget-refused.ts`: a refusal does not cancel local workout reminders or export files, as before this goal.
- `verify-erasure-status.mjs`: the GET check asserts only "not 200"; no check that the limit lifts in the next window,
  that a malformed id is rejected or that a banned account is `unknown`; none with no address header at all; no mutation
  of `cf-connecting-ip` precedence.

## Left undone, and why
- No device or emulator run (the task excluded it).
- A phone that is never started again keeps its parked sets, encrypted and hidden.
- A refusal made before this build has no pending entry, so those phones are not asked about.

## Found for other goals
- Gym roles can read `gym_members.linked_user_id` (all columns are granted); a link state would be enough (G18 lane).
- `verify-account.mjs` is still absent from the G18 to G22 replay lists (noted earlier by G22.api).

## Requests for other lanes' files
None outstanding. Edited shared files, each needed by the card: `scripts/backend/sql/plans-guards.sql` and
`food-guards.sql` (exempt exactly `public.account_erasure_status_v1(uuid)`, from the `anon` clause only), `package.json`
(`backend:test:replay-pl11`), `auth-copy.ts` (five strings, English and Hindi; the Hindi is unreviewed, OW-15).

## For the integrator
G18.join (contract 0.20.0, `20261228...`) is on `main` (2df99d67 when this was written), so PL-11's 0.21.0 and
`20261229090000` come after it as planned. A trial merge conflicts in two files only:
- `packages/domain/src/contract.ts`: keep 0.21.0.
- `packages/domain/contracts/manifest.json`: keep `main`'s 0.20.0 entry; then delete this branch's `0.21.0.json` and its
  manifest entry and run `pnpm --filter @fitlog/domain contract:snapshot`, so the 0.21.0 snapshot includes G18.join.

Then regenerate `database.types.ts` and rerun `pnpm backend:test:replay-pl11`.

## Decisions forced (for the tracker decision log)
- The one sessionless route is a `security definer` in `public`, so `anon` keeps no usage on `private`.
- Limits: 30 a minute per caller (an IPv4 address or an IPv6 /64), 600 a minute overall.
- The signal reads the in-database tombstone and lasts exactly as long as it does.
- An erased notice still owed waits until the phone is signed out; it never covers another open account.
- A late notice says an account used on this phone was erased, never that the reader's account was.

## Traps hit
- `mutate()` applies changes with `String.replace`, so `$'` in the new text expands; write `$$`.
- Test files that import `features/auth/__tests__/support` pull in the theme and need the AsyncStorage mock.
- `jest.spyOn` and `mockRestore` on `AppState.addEventListener` broke later gate tests; swap the function by hand.
