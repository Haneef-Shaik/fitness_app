# Handoff — PL-11 · Tell an erased account it was erased        attempt 1 · plan/pl-11 · 7067a995 (code head)

**Outcome claimed.** One sessionless RPC says `erased` only for a register-confirmed erasure and `unknown` for every other
id, and the app tells an erased member so while a revoked session is asked to sign in again.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A versioned RPC `account_erasure_status_v1(p_user)` that works without a session returns `erased` only for an account whose erasure the tombstone register has confirmed, and `unknown` for every other id (live, revoked, never existing) with the same reply shape, is rate-limited and returns nothing else; integration tests on a disposable replay cover a live account, a revoked token, a never-existing id and an erased one | yes | `supabase/migrations/20261229090000_pl11_erasure_status.sql`; `scripts/backend/verify-erasure-status.mjs`, "verify-erasure-status passed, 14 checks on http://127.0.0.1:65001" (`docs/evidence/PL-11/fresh-replay-run.txt`); 15 of 15 guard mutations caught (`docs/evidence/PL-11/mutation-checks.txt`) |
| It ships with the contract version bump and snapshot, regenerated `database.types.ts` and a row in `docs/evidence/QA-9/rpc-test-inventory.md`, and the retention rule (the signal lasts as long as the tombstone) is written in the architecture record | yes | contract 0.21.0 (`packages/domain/contracts/0.21.0.json`, sha256 17bd67c2f780e795f116ad4f8bfc70d6683e8520e80ef5b1ac355ca619b4e232); one added line in `database.types.ts`, generated from the replay with `--schema public`; inventory §1.11; architecture 003 §3.3 "Erasure signal", §4.11, §4.12, revision row |
| The app tells an erased member so in plain words, and a merely revoked session still asks them to sign in again (screen tests) | yes | `apps/mobile/src/data/__tests__/erasure-notice.test.tsx` (real `MemberProvider`, gate, `forgetAccount` and status call; network and storage faked), with `erasure-signal.test.ts` and `features/auth/__tests__/erasure-pending.test.ts`; 19 of 19 mutations caught (`docs/evidence/PL-11/mutation-checks-app.txt`, rerun with `python3 -I docs/evidence/PL-11/mutate-app.py`). No device run, as the task required |

## What the app does
- A refusal that does not itself say the account is gone parks the unsent sets as before, shows the existing "sign in again"
  notice, and asks the RPC with a plain request (publishable key, no session). Only a 200 that parses to exactly
  `{status:'erased'}` deletes anything; the notice then changes to the erased one.
- The account id stays on a pending list until `erased` is confirmed and the clear succeeded. Each later start asks once.
  A re-admitted account is dropped from the list without asking.
- The onboarding gate now sends a refused session to the same notice. **Behaviour change:** before, a 42501/403 found by the
  gate showed the generic connection error with Retry. No existing test had to change.

## Acceptance evidence
`status.mjs show PL-11` lists no ledger rows. None written.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0; mobile 327 suites, 5871 tests; statements 90.3, branches 86.71, functions 84.98, lines 91.71 |
| backend, fresh replay | `node scripts/backend/replay-pl11.mjs verify` | "all 29 suites, the SQL lint and the contract check passed on a fresh fitlog_pl11_replay"; replay stopped |
| `pnpm backend:test`, part by part | **not run as one command** | it targets the shared 55321 stack, which does not have this migration and must not be changed. Its parts ran on disposable PL-11 replays: the suites in the row above, and in the row below; `check-sql-sources` and `check-auth-config` passed on the checkout. **Not run at all: `verify.mjs`**, which is hard-wired to 55321 |
| backend, the other `backend:test` suites | `verify-freeze-projection`, `-gym-owner`, `-auth-email`, `-ac16`, `-set-merge`, `-push`, `-fixtures`, `-body-fixtures`, each pointed at a fresh replay | "all 8 passed; the replay was stopped" (`docs/evidence/PL-11/remaining-suites-run.txt`) |
| not in `backend:test`, not run | `verify-gym-messages`, `-link`, `-visits` and the other G18 to G22 suites, `verify-relink` | not run; this goal changes no gym table or route |
| scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| scripts | `node --test scripts/backend/*.test.mjs` | 315 pass, 0 fail |
| export | `expo export --platform ios --platform android` | exported |

The fresh replay ran before the app fixes; nothing under `supabase/`, `scripts/backend/` or `packages/domain/` changed after it.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-7 | `actors.erased_at` is set only after the register receipt, or by `restore_tombstones` | yes (read, and covered by the new suite) |
| MB-7 | a deleted account's refresh reads `refresh_token_not_found`, like a revoked one | yes |
| AR-1 | `private.rate_windows` exists for traffic limits | **no**: it was never built, so this goal adds its own small counter table |

## Mutation checks
Database (`mutate-pl11.mjs`, replay only): every id erased; a mere request counted as erased; never says erased; no
per-address limit; erased ids not limited; first `X-Forwarded-For` entry trusted; no overall ceiling; no pruning; counters
readable; `anon` given usage on `private`; a second anonymous function; and, for both standing guards, a second anonymous
function and the route granted to `PUBLIC`. App: see `mutation-checks-app.txt`.

The first red run (`red.txt`) stops at "psql exited 1" because the table did not exist, so it shows little; the mutation
runs are the proof that the checks can fail.

## Review findings
The three reviewers ran before `a1069ed3`, so the pending list, the retry and the gate change were checked by tests and
mutations but not by those sub-agents.

Fixed: (high) the phone asked only once, so an early or failed answer lost the erasure; a sign-out could drop a confirmed
erasure; a failed clear counted as done; the gate could apply one account's answer to another; a revoked session at the
gate was not asked to sign in; the erased copy claimed more than had happened; audit gaps in the app tests.

Left open:
- low · `20261229090000`: the per-address limit is keyed on the full address, so IPv6 rotation spreads it; about 20
  addresses can fill the overall window. The effect is delay only (the phone asks again at its next start).
- low · `20261229090000:38`: the address hash is unsalted, and the last windows stay until the next call prunes them.
- low · `20261229090000:28`: trust in `cf-connecting-ip` assumes the hosted edge overwrites it; not confirmed. The overall
  ceiling does not depend on it.
- low · 003 §4.11: gym staff who kept a `linked_user_id` can learn that the account was erased (recorded as a residual).
- low · `forget-refused.ts`: a refusal does not cancel local workout reminders or export files, as before this goal.
- low · `verify-erasure-status.mjs`: the GET check asserts only "not 200"; no check that the limit lifts in the next
  window, that a malformed id is rejected, or that a banned account is `unknown`; no mutation of `cf-connecting-ip`
  precedence or of the address hashing (the no-clear-address assertion covers the latter).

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
(`backend:test:replay-pl11`), `auth-copy.ts` (three strings, English and Hindi; the Hindi is unreviewed, OW-15).

## For the integrator
**Merge order:** if PL-11 merges first, G18.join's `20261228...` migrations would sort before the merged
`20261229090000` and need renaming to come after it (as G22.api did after PL-6).

G18.join takes contract 0.20.0 and may merge first. If so: keep its `manifest.json` entry before 0.21.0, regenerate the
0.21.0 snapshot over it (delete this branch's `0.21.0.json` and manifest entry, then `pnpm --filter @fitlog/domain
contract:snapshot`), regenerate `database.types.ts`, and rerun the replay. If PL-11 merges first, 0.19.0 to 0.21.0 is valid
on its own, and G18.join must then take a version above 0.21.0.

## Decisions forced (for the tracker decision log)
- The one sessionless route is a `security definer` in `public`, so `anon` keeps no usage on `private`.
- Limits: 30 a minute per address, 600 a minute overall.
- The signal reads the in-database tombstone and lasts exactly as long as it does.

## Traps hit
- `mutate()` applies changes with `String.replace`, so `$'` in the new text expands; write `$$`.
- Test files that import `features/auth/__tests__/support` pull in the theme and need the AsyncStorage mock.
