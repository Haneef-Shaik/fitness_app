# Handoff — G15.api · Pro entitlements and the AI allowance lifecycle        attempt 1 · plan/g15-api · HEAD: the branch tip

**Outcome claimed.** Personal AI needs a verified trial or Pro (or an operator's expiring grant) and current AI permission; a
member has 20 text and 10 photo analyses a UTC day, two at once, reserved, consumed or released once in the day they were
reserved. No billing provider is chosen and no price or SKU exists; the real store is OW-23's.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| AC12: a free user calling an AI route gets `PRO_REQUIRED` and the provider is called zero times (the test counts calls) | yes | `verify-pro.mjs` "AC12: a free member gets PRO_REQUIRED on every AI route and the provider is called zero times" and "AC12: after Pro ends ..." |
| AC27: pending, success, cancel, restore, replayed and out-of-order webhooks, and refunds all leave the entitlement equal to the verified store state (tests against a stand-in store verifier behind one adapter; the real store is proven in OW-23, OD23-G15) | yes | `verify-pro.mjs`, the `AC27:` checks; `pro-store.test.mjs` for the handler |
| AC40: cancel, permission withdrawal and expiry races reserve, consume or release exactly once in the original bucket (concurrency tests) | yes | `verify-pro-allowance.mjs`, the `AC40:` checks. Cancel, withdrawal, revocation and store refund/expiry notifications against dispatch run in both orders, queued on a held row lock |
| The contract is published (SP3), and no legacy 20-total AI quota remains | yes | `packages/domain/contracts/0.34.0.json`, `manifest.json`, `private.contracts` check on the replay. A search of `supabase`, `apps`, `packages`, `scripts` and `docs` found no 20-total quota; AI-3's 60-an-hour anti-abuse limit stays |
| A verified purchase emits the `purchase_verified` analytics event once through `private.analytics_emit` (test through the command) | yes | `verify-pro.mjs` "purchase_verified is emitted once ..." |

## Acceptance evidence

G15.api is not the last goal in "Proved by" for AC12, AC27, AC28, AC40 or AC44 (each also lists QA-4), so no ledger row was
written. What this goal proves toward them is in the boxes above; AC44's Pro part is in the `AC12: after Pro ends` check
(existing records and photo storage stay usable).

## Gates

| Gate | Command | Result |
|------|---------|--------|
| GATES-TO-FILL | | |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| AI-3 | `private.ai_allowance` is the one seam for the allowance; `ai_get` takes no locks | yes; the seam is replaced, `ai_get` is untouched |
| AI-3 | a cancel after an unbilled dispatch gives the place back | no: it stayed used. `ai_close` now returns it when no try can have been billed (PRD 10.3) |
| AI-1 | the spend ledger's release marks a dispatch unbilled | yes |
| PL-9 | flag checks wrap `ai_spend_reserve`, `ai_dispatch`, `ai_finish`, `ai_claim`, `message_claim`, `push_claim` | yes; none is redefined; `verify-ops` passes |
| PL-10 | `purchase_verified` is in the catalog, server only | yes |

## Mutation checks

MUTATIONS-TO-FILL

## Review findings left open

Reviews: `code-reviewer`, `security-reviewer`, `tdd-guide` (no critical finding; two high test gaps, both closed: the daily
reset and a concurrent expiry race). Fixed from them: tie between pending and paid, a later read counted as a change, repeated
conflicts growing the event table, a store-named inactive account's purchase claimable by another, one read method for both a
member's token and a public reference, an unknown notified purchase acknowledged, an Auth outage answered as signed out, a
weaker member check than `member_active`, the body limit applied after buffering, one function for webhook and member (003
4.11). Left, all behind the adapter that does not exist yet unless said:

- medium · `_shared/store/handler.ts` · no rate limit on `store-v1/verify`, which costs a store call. 003 4.12's per-user
  write limit is not built for any command yet. OW-23 should not turn the adapter on without a limit.
- medium-low · migration, `private.store_apply` · a late notification for an erased account creates an unowned purchase row
  holding the store's purchase ID (no account). It is kept because it stops an older answer being applied later. No
  retention purge exists for unowned rows. `private.store_events` keeps only a hash, which is a pseudonym of that ID.
- low · migration · no operator rebind of a purchase bound to the wrong account.
- low · migration · no scheduled reconciliation; a restore reconciles, and a missed refund holds until the paid period ends.
  A period ended by the clock writes no event row.
- low · test audit · not covered: two members verifying one unowned purchase at the same instant (the purchase lock and
  "owner set once" cover it), a provider failure's effect on `used` (the ledger's `release` is covered).
- residual, not a defect · PRD 10.3 gives the place back for a failed call even if the provider billed it, so 20/10 does not
  bound billed calls; the hourly limit and the spend cap do.

## Left undone, and why

- `pnpm backend:test` was not run: it uses the shared 55321 stack, which this run may not touch. The same suites ran on the
  disposable G15 replay. One command, `node scripts/backend/verify-contracts.mjs` with no arguments, defaulted to 55321 and
  ran one read-only `SELECT` there; nothing was written.
- `mutate-ai3.mjs` was updated for the new entitlement text but not run (it needs the AI-3 replay). Its
  `anyone-is-entitled` break was applied by hand on the G15 replay and `verify-ai-jobs` failed as expected.

## Found for other goals

- **OW-23** (real store): add the adapter in `supabase/functions/_shared/store/adapter.ts`. It must: sign-check the raw body,
  sender and freshness; accept in `verifyToken` only proof of possession; check app, product and environment (the database
  cannot: the answer carries none); keep `purchaseId` stable across upgrades and resubscribes; set `asOf` to the store's
  ordering time or the time the read was sent; report auto-renew off as `active` with `willRenew:false`; return `accountId`
  as a UUID or null. Add the rate limit above. Point the store's notifications at `billing-webhook-v1`.
- **G15.app**: read `pro_status_v1` (`proStatusSchema`); buy and restore with `POST /functions/v1/store-v1/verify`
  `{provider, token}`; 503 `STORE_NOT_CONFIGURED` means purchases are not available, 409 `PURCHASE_IN_USE`, 503 `TRY_AGAIN`.
  Account deletion should remind a subscriber to cancel in the store.
- **OW-18, OW-20, OW-22** (staging testers): entitle with the service-role `pro_grant_v1(p_user, p_expires_at, p_reason,
  p_operator)` (at most 366 days) and end with `pro_revoke_v1(p_user, p_reason, p_operator)`. `ai_tester_set_v1` is gone;
  `docs/evidence/AI-3/tools/device-seed.mjs` still calls it.

## Requests for other lanes' files

- **S1, `supabase/config.toml`** (needed before OW-23; without it the gateway answers 401 to every store notification, so it
  fails closed):

  ```toml
  [functions.billing-webhook-v1]
  verify_jwt = false
  ```

- **S1, deploy scripts and `docs/operations/`**: two new functions, `store-v1` and `billing-webhook-v1`; the operator RPCs
  above.
- Shared files touched: `package.json` (two suites in `backend:test`, `backend:test:replay-g15`),
  `packages/domain/src/index.ts`, `apps/mobile/src/data/database.types.ts` (regenerated).

## Decisions forced (for the tracker decision log)

- The entitlement is derived when read, from the verified purchases and the newest operator grant; there is no stored
  "current entitlement" row and no expiry sweep (003 3.8 names a table; 3.6 a sweep).
- A store notification is processed in the request, not by a job (003 4.11 says a job): it only re-reads the store's state,
  and any failure answers 5xx so the store delivers it again.
- A purchase is bound once: to the account the store names while that account exists, else to the member who verifies it.
- An operator grant lasts at most 366 days, states a reason and an operator, and is append-only.
- Grants, purchases and allowance events are in the member's export and are erased with the account.
- A dispatched analysis that is cancelled gives its place back only when every try was released unbilled.
- No stand-in store exists in deployed code; the stand-in lives in `scripts/backend`.

## Traps hit

- A replay port above 65535 fails late; the G15 replay uses 652xx.
- `private.store_events` is append-only and survives between suite runs, so test event IDs must be unique per run.
- A guard that a table `CHECK` also enforces makes its mutation look missed; break it so the constraint still passes.
