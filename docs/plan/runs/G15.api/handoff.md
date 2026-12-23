# Handoff — G15.api · Pro entitlements and the AI allowance lifecycle        attempt 1 · plan/g15-api · HEAD: the branch tip

**Outcome claimed.** Personal AI needs a verified trial or Pro (or an operator's expiring grant) and current AI permission; a
member has 20 text and 10 photo analyses a UTC day, two at once, reserved, consumed or released once in the day they were
reserved. No billing provider is chosen and no price or SKU exists; the real store is OW-23's.

## After verification: rebased onto main `87ce516c` (AP-10, AP-8)

The verified tip was `6ce1f1ab` (kept as the local branch `plan/g15-api-verified-6ce1f1ab`). The nine commits were rebased;
`contract.ts`, `manifest.json` and `package.json` conflicted. Both sides are kept: contract 0.33.0 is unchanged and 0.34.0 was
generated again over it (sha256 `5685e2e09202837ff789859dee9a5f7948e17876e541d1213279f0f6db170cdf`; against 0.33.0 it only
adds the nine Pro schemas). The mutation and upgrade records below were made before the rebase, except that the upgrade check
was run again after it; the migration and the store code are unchanged.

One change beyond the conflicts, asked for by the coordinator: `supabase/config.toml` (S1) turns the gateway check off for
`billing-webhook-v1`. With it:

- PL-2's guard in `scripts/backend/server-monitoring.test.mjs` said no function turns the check off. It now requires the list
  of such functions to be exactly `billing-webhook-v1` (003 4.11 also allows a messaging webhook and `health-v1`; each gets
  added when it exists). Checked by turning it off for `worker-v1`: the test fails.
- The replay no longer adds the block itself and `verify-pro` requires 503 for a token-less notification, so removing the
  block from the repository fails `replay-g15.test.mjs`.

| Gate after the rebase | Result |
|------|--------|
| `node scripts/backend/replay-g15.mjs verify` | all 11 suites, the SQL lint and the contract check (0.34.0, `5685e2e0...`) passed on a fresh replay |
| `verify-health-weight.mjs`, `verify-body.mjs` on a second fresh replay (AP-10's suites; `verify-account` and the contract check are in the line above) | `health-weight passed, 8 checks`, `body passed, 9 checks` |
| `supabase gen types` on that replay | the `public` schema equals the committed `database.types.ts` |
| Upgrade check, now from AP-10's last migration (`20270111090000`) | `upgrade check passed` |
| `pnpm check` in a fresh clone of `488ec3c9` outside the main checkout | exit 0; mobile `Test Suites: 406 passed, 406 total`, `Tests: 7163 passed, 7163 total` |
| Native export, same clone | `Exported: .expo/export-native` |

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| AC12: a free user calling an AI route gets `PRO_REQUIRED` and the provider is called zero times (the test counts calls) | yes | `verify-pro.mjs` "AC12: a free member is refused PRO_REQUIRED on every AI route and the provider is called zero times" and "AC12: after Pro ends, a retry is refused and a queued analysis ends without a call, its allowance given back". Result: `verify-pro passed, 16 checks` |
| AC27: pending, success, cancel, restore, replayed and out-of-order webhooks, and refunds all leave the entitlement equal to the verified store state (tests against a stand-in store verifier behind one adapter; the real store is proven in OW-23, OD23-G15) | yes | the `AC27:` checks of `verify-pro.mjs` (same run). Ordering of answers is proven by "store answers read at different moments and applied in any order leave the newest one". `node --test scripts/backend/pro-store.test.mjs` covers the handler |
| AC40: cancel, permission withdrawal and expiry races reserve, consume or release exactly once in the original bucket (concurrency tests) | yes | the `AC40:` checks of `verify-pro-allowance.mjs`: `verify-pro-allowance passed, 12 checks`. Cancel, withdrawal, operator revocation and store refund and expiry notifications each run against dispatch in both orders, queued on a held row lock. Expiry by the clock alone takes no lock, so it is checked in both sequences |
| The contract is published (SP3), and no legacy 20-total AI quota remains | yes | `packages/domain/contracts/0.34.0.json` and `manifest.json`; replay line `private.contracts matches the persisted section of contract 0.34.0 (... sha256 5685e2e09202837ff789859dee9a5f7948e17876e541d1213279f0f6db170cdf ...)` after the rebase`. A search of `supabase`, `apps`, `packages`, `scripts` and `docs` found no 20-total quota; AI-3's 60-an-hour anti-abuse limit stays |
| A verified purchase emits the `purchase_verified` analytics event once through `private.analytics_emit` (test through the command) | yes | `verify-pro.mjs` "purchase_verified is emitted once for each verified purchase, never for pending, restore, renewal or a grant" |

## Acceptance evidence

G15.api is not the last goal in "Proved by" for AC12, AC27, AC28, AC40 or AC44 (each also lists QA-4), so no ledger row was
written. What this goal proves toward them is in the boxes above. Of AC44's Pro part it shows only that, after Pro ends, a member's
analyses are still readable (`AC12: after Pro ends`); keeping stored photos, exporting and deleting them after expiry is not
exercised here.

## Gates

All on 24 Dec 2026, on a disposable Supabase project (`fitlog_g15_replay`, API 65201) built from this branch's migrations,
never the shared stack. Every replay was stopped afterwards and no G15 container or volume is left.

| Gate | Command | Result |
|------|---------|--------|
| G15 replay, fresh | `node scripts/backend/replay-g15.mjs verify` (`pnpm backend:test:replay-g15`) | `G15 replay: all 11 suites, the SQL lint and the contract check passed on a fresh fitlog_g15_replay` (verify-pro 16, pro-allowance 12, ai-jobs 20, ai-jobs-replay 7, ai 11, ai-function 3, ops 16, analytics 43, account 13, erasure 11, photos 14) |
| The rest of the `backend:test` chain | each remaining `scripts/backend/verify*.mjs` with `<replay> http://127.0.0.1:65201`, on a second fresh replay | 33 suites, all `exit 0` (gym tenancy 370 checks, progression 101, identity 37 and so on), plus the `training.v1` and `body-goals.v1` SQL fixture checks with no problems |
| Upgrade over AI-3 data | `bash docs/evidence/G15.api/tools/upgrade-check.sh <replay>` | `upgrade check passed` ([output](../../../evidence/G15.api/upgrade-check.txt)) |
| Mutations | `node scripts/backend/mutate-g15.mjs <replay>` | `39 of 39 mutations caught; database guards restored` |
| `pnpm check` | in a fresh clone of `d8efac4f` outside the main checkout (`pnpm install --frozen-lockfile`, then `pnpm check`) | exit 0; mobile `Test Suites: 384 passed, 384 total`, `Tests: 6840 passed, 6840 total`; coverage ratchet verified |
| `pnpm check`, in the nested worktree | `pnpm check` | exit 1: 2 tests of `native-floors.test.ts`, because the package walk leaves the worktree (see "Found for other goals"). The same command passed there earlier in this run; the main checkout's `node_modules` holds `expo-widgets` now |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `Exported: .expo/export-native` (run before the review fixes; `apps/mobile` has not changed since) |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| AI-3 | `private.ai_allowance` is the one seam for the allowance; `ai_get` takes no locks | yes; the seam is replaced, `ai_get` is untouched |
| AI-3 | a cancel after an unbilled dispatch gives the place back | no: it stayed used. `ai_close` now returns it when no try can have been billed (PRD 10.3) |
| AI-1 | the spend ledger's release marks a dispatch unbilled | yes |
| PL-9 | flag checks wrap `ai_spend_reserve`, `ai_dispatch`, `ai_finish`, `ai_claim`, `message_claim`, `push_claim` | yes; none is redefined; `verify-ops` passes |
| PL-10 | `purchase_verified` is in the catalog, server only | yes |
| G18 | `private.webhook_events` deduplicates provider callbacks | yes; store notifications use it too |

## Mutation checks

Each guard was broken on purpose and put back; the named check failed. Also in
[mutation-checks.txt](../../../evidence/G15.api/mutation-checks.txt).

```text
baseline green: unit
baseline green: scripts/backend/verify-pro.mjs
baseline green: scripts/backend/verify-pro-allowance.mjs
CAUGHT  anyone-is-entitled: not ok - AC12: a free member is refused PRO_REQUIRED on every AI route and the provider is called zero times
CAUGHT  grace-never-ends: not ok - AC27: pending, success, renewal cancel, grace, expiry and a cancelled purchase follow the verified store state
CAUGHT  pending-counts-as-paid: not ok - AC27: pending, success, renewal cancel, grace, expiry and a cancelled purchase follow the verified store state
CAUGHT  a-paid-period-never-ends: not ok - AC27: pending, success, renewal cancel, grace, expiry and a cancelled purchase follow the verified store state
CAUGHT  an-older-answer-wins: not ok - AC27: store answers read at different moments and applied in any order leave the newest one
CAUGHT  a-tie-keeps-the-purchase: not ok - AC27: store answers read at different moments and applied in any order leave the newest one
CAUGHT  a-tie-keeps-pending: not ok - AC27: a paid answer stamped like the pending one wins, and asking again adds no record
CAUGHT  a-later-read-is-a-change: not ok - AC27: a paid answer stamped like the pending one wins, and asking again adds no record
CAUGHT  every-conflict-is-recorded: not ok - AC27: a paid answer stamped like the pending one wins, and asking again adds no record
CAUGHT  an-inactive-owner-loses-it: not ok - an inactive or banned account takes no purchase; one the store names stays with it
CAUGHT  a-refund-leaves-the-queue: not ok - AC27: a refund notification ends a queued analysis and releases it
CAUGHT  used-on-any-day: not ok - yesterday's used allowance does not count today
CAUGHT  a-time-ahead-is-taken: not ok - AC27: store answers read at different moments and applied in any order leave the newest one
CAUGHT  a-replay-is-applied-again: not ok - AC27: replayed and out-of-order webhooks in every order end at the verified store state
CAUGHT  a-second-account-takes-it: not ok - AC27: a refund revokes at once; a restore is idempotent and can never attach a purchase to a second account
CAUGHT  the-conflict-is-silent: not ok - AC27: a refund revokes at once; a restore is idempotent and can never attach a purchase to a second account
CAUGHT  the-caller-beats-the-store: not ok - AC27: a webhook binds by the account the store names, or waits for that member to verify
CAUGHT  every-delivery-is-a-purchase: not ok - purchase_verified is emitted once for each verified purchase, never for pending, restore, renewal or a grant
CAUGHT  pending-is-a-verified-purchase: not ok - purchase_verified is emitted once for each verified purchase, never for pending, restore, renewal or a grant
CAUGHT  a-grant-never-expires: not ok - an operator grant expires, states a reason, is audited and is closed to members
CAUGHT  a-grant-has-no-limit: not ok - an operator grant expires, states a reason, is audited and is closed to members
CAUGHT  a-grant-needs-no-reason: not ok - an operator grant expires, states a reason, is audited and is closed to members
CAUGHT  a-member-grants-itself: not ok - an operator grant expires, states a reason, is audited and is closed to members
CAUGHT  the-store-record-can-be-edited: not ok - an operator grant expires, states a reason, is audited and is closed to members
CAUGHT  a-revocation-leaves-the-queue: not ok - AC12: after Pro ends, a retry is refused and a queued analysis ends without a call, its allowance given back
CAUGHT  a-revocation-ends-a-sent-call: not ok - AC40: Pro revocation against dispatch ends once, whichever wins
CAUGHT  the-allowance-is-unlimited: not ok - 20 text and 10 photo analyses a UTC day, counted apart; the next one is refused and costs nothing
CAUGHT  one-more-than-the-limit: not ok - 20 text and 10 photo analyses a UTC day, counted apart; the next one is refused and costs nothing
CAUGHT  a-release-lands-today: not ok - AC40: a reservation stays in the day it was made, and releasing it gives nothing back today
CAUGHT  an-unbilled-cancel-keeps-the-place: not ok - AC40: a call cancelled after dispatch is given back only when nothing was billed
CAUGHT  an-unknown-bill-gives-it-back: not ok - AC40: a call cancelled after dispatch is given back only when nothing was billed
CAUGHT  a-billed-try-is-forgotten: not ok - AC40: a call cancelled after dispatch is given back only when nothing was billed
CAUGHT  anyone-verifies: not ok - verify takes the account from the session alone
CAUGHT  the-body-names-the-account: not ok - verify takes the account from the session alone
CAUGHT  an-unsigned-notification-is-read: not ok - an unsigned or altered notification is refused before anything is read
CAUGHT  any-size-is-read: not ok - a body that declares no length is cut off at the limit, not read to its end
CAUGHT  a-notification-for-nothing-is-acknowledged: not ok - a notified purchase the store does not know yet is sent again; a member is told it is unknown
CAUGHT  an-outage-is-a-sign-out: not ok - the session is checked with Auth and by the member gate every command uses
CAUGHT  the-member-gate-is-skipped: not ok - the session is checked with Auth and by the member gate every command uses
39 of 39 mutations caught; database guards restored
```

## Review findings left open

Reviews: `code-reviewer`, `security-reviewer`, `tdd-guide` (no critical finding; two high test gaps, both closed: the daily
reset and a concurrent expiry race). Fixed from them: tie between pending and paid, a later read counted as a change, repeated
conflicts growing the event table, a store-named inactive account's purchase claimable by another, one read method for both a
member's token and a public reference, an unknown notified purchase acknowledged, an Auth outage answered as signed out, a
weaker member check than `member_active`, the body limit applied after buffering, one function for webhook and member (003
4.11). Left, all behind the adapter that does not exist yet unless said:

- medium · `_shared/store/handler.ts` · no rate limit on `store-v1/verify`, which costs a store call. 003 4.12's per-user
  write limit is not built for any command yet. OW-23 should not turn the adapter on without a limit (main's `87ce516c`
  puts this on the OW-23 card).
- medium-low · migration, `private.store_apply` · a late notification for an erased account creates an unowned purchase row
  holding the store's purchase ID (no account). It is kept because it stops an older answer being applied later. No
  retention purge exists for unowned rows. `private.store_events` keeps only a hash, which is a pseudonym of that ID.
- low · migration · no operator rebind of a purchase bound to the wrong account.
- low · migration · no scheduled reconciliation; a restore reconciles, and a missed refund holds until the paid period ends.
  A period ended by the clock writes no event row.
- low · test audit · not covered: two members verifying one unowned purchase at the same instant (the purchase lock and
  "owner set once" cover it); a provider failure's effect on `used` (the ledger's `release` is covered); revoking a grant
  while a store purchase is active; a deleted analysis keeping its place used.
- low · `verify-pro.mjs`, "replayed and out-of-order webhooks" · the store is already in its final state before any
  delivery, so this check proves deduplication and re-reading, not ordering. Ordering is proven by the direct
  `store_apply_v1` check.
- low · `verify-pro-allowance.mjs` · `inOrder` counts every lock waiter in the database, not only its own two; the
  last-place race relies on `Promise.all` overlapping; a run that crosses UTC midnight can fail a day comparison.
- low · `pro-harness.mjs` · `claim()` does not check that the job it got is the one under test.
- residual, not a defect · PRD 10.3 gives the place back for a failed call even if the provider billed it, so 20/10 does not
  bound billed calls; the hourly limit and the spend cap do.

## Left undone, and why

- `pnpm backend:test` itself was not run: it uses the shared 55321 stack, which this run may not touch. Its `verify*`
  suites ran on the disposable replay instead (see Gates); the integrator should run it. Before running it on 55321, apply
  `20270112090000` and restart that stack from the merged checkout, so it serves the new functions and config: a 401 or 404
  in `verify-pro`'s "deployed store function" check means a stale stack, not a code defect. One command, `node scripts/backend/verify-contracts.mjs` with no arguments, defaulted to 55321 and
  ran one read-only `SELECT` there; nothing was written.
- `mutate-ai3.mjs` was updated for the new entitlement text but not run (it needs the AI-3 replay). Its
  `anyone-is-entitled` break was applied by hand on the G15 replay and `verify-ai-jobs` failed as expected.

## Found for other goals

- **OW-23** (real store): add the adapter in `supabase/functions/_shared/store/adapter.ts`. It must: sign-check the raw body,
  sender and freshness; accept in `verifyToken` only proof of possession; check app, product and environment (the database
  cannot: the answer carries none); keep `purchaseId` stable across upgrades and resubscribes; set `asOf` to the store's
  ordering time or the time the read was sent; report auto-renew off as `active` with `willRenew:false`; return `accountId`
  as a UUID or null. Add the rate limit above. Point the store's notifications at `billing-webhook-v1`. A signed
  notification about no purchase (a store's test ping) must be acknowledged by the adapter or handler: today every signed
  notification whose purchase is unknown answers 503, so the store would keep sending it.
- **Mobile tooling** (DS-5's `apps/mobile/scripts/native-versions.cjs`): its package walk leaves the repository. In a
  worktree nested in the main checkout it picks up the main checkout's `node_modules` (through `babel-preset-expo`'s
  optional peer `expo-widgets`), lists 22 packages twice and fails `native-floors.test.ts`. It should stop at the
  workspace root.
- **G15.app**: read `pro_status_v1` (`proStatusSchema`); buy and restore with `POST /functions/v1/store-v1/verify`
  `{provider, token}`; 503 `STORE_NOT_CONFIGURED` means purchases are not available, 409 `PURCHASE_IN_USE`, 503 `TRY_AGAIN`.
  Account deletion should remind a subscriber to cancel in the store.
- **OW-18, OW-20, OW-22** (staging testers): entitle with the service-role `pro_grant_v1(p_user, p_expires_at, p_reason,
  p_operator)` (at most 366 days) and end with `pro_revoke_v1(p_user, p_reason, p_operator)`. `ai_tester_set_v1` is gone;
  `docs/evidence/AI-3/tools/device-seed.mjs` still calls it.

## Requests for other lanes' files

- **S1, `supabase/config.toml`**: done on this branch after verification (see the top). Nothing left to request there.
- **S1, deploy scripts and `docs/operations/`**: two new functions, `store-v1` and `billing-webhook-v1`; the operator RPCs
  above.
- Shared files touched: `package.json` (two suites in `backend:test`, `backend:test:replay-g15`),
  `packages/domain/src/index.ts`, `apps/mobile/src/data/database.types.ts` (regenerated).

## Decisions forced (for the tracker decision log)

- The entitlement is derived when read, from the verified purchases and the newest operator grant; there is no stored
  "current entitlement" row and no expiry sweep (003 3.8 names a table; 3.6 a sweep).
- The store webhook is its own function, `billing-webhook-v1` (003 4.11); purchase and restore are `store-v1/verify` with
  the gateway's token check on.
- A store notification is processed in the request, not by a job (003 4.11 says a job): it only re-reads the store's state,
  and any failure answers 5xx so the store delivers it again.
- A purchase is bound once: to the account the store names while that account exists, else to the member who verifies it.
- An operator grant lasts at most 366 days, states a reason and an operator, and is append-only.
- Grants, purchases and allowance events are in the member's export and are erased with the account.
- A dispatched analysis that is cancelled gives its place back only when every try was released unbilled.
- No stand-in store exists in deployed code; the stand-in lives in `scripts/backend`.

## Traps hit

- A replay port above 65535 fails late; the G15 replay uses 652xx.
- The store's notification test must send no header at all: the harness's own calls add the API key.
- `pnpm check` in a nested worktree can fail `native-floors.test.ts` for the reason under "Found for other goals".
- `private.store_events` is append-only and survives between suite runs, so test event IDs must be unique per run.
- A guard that a table `CHECK` also enforces makes its mutation look missed; break it so the constraint still passes.
