# Handoff — G15.app · Paywall and guarded Pro flows        attempt 1 · plan/g15-app · HEAD: the branch tip

**Outcome claimed.** The paywall and Pro screens (P-01…P-04) show the plan the server holds, take price and product words only
from the store product, say purchase is not available because no store is chosen, and guard every personal AI entry point.
No sandbox purchase was made (OW-23, OD23-G15). **The Figma frames were not seen** (this session had no Figma tools); the
screens were built from the card, PRD §§18 and 19.2 and the app's Momentum components.

Branch: rebased onto `main` `0ae8c292` (G15.api is in it). Last code change: `03113c07`; later commits add evidence and this
file only.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Every personal AI entry point checks the server-backed entitlement and permission (one test per entry point) | yes | [ai-entry-points.test.tsx](../../../../apps/mobile/src/features/food/ai/__tests__/ai-entry-points.test.tsx): the same cases run for describe a meal, photograph a meal and try a failed analysis again (locked without Pro, asks without permission, asks the server once, nothing starts before the answer, reads again after the paywall), plus a `PRO_REQUIRED` refusal for each. These are the app's only three calls that start AI work (`client.submit` twice, `client.retry` once; checked across `apps/mobile/src` with `grep -rnE "useFoodAiClient|[Cc]lient\??\.(submit|retry)\("`, tests excluded, and `ai_submit_v1` and `ai_retry_v1` appear only in `data/food-ai.ts`). K-08 (allow AI) is covered too. The server refusal itself is `verify-pro`'s `AC12:` checks |
| The paywall and Pro states (Free, locked, pending, verifying, restore, manage, conflict) have tests and Android phone captures in `docs/evidence/G15.app/`; the price comes only from the store product, and with no store configured it says purchase is not available. Sandbox purchase and restore are OW-23 (OD23-G15) | yes | Tests in [features/pro/__tests__](../../../../apps/mobile/src/features/pro/__tests__/) and `data/__tests__/pro.test.ts`. Captures per state in the table below. "with no store it says purchase is not available and shows no price, buy or restore"; "words, price, period and renewal are the store's" |
| After Pro ends, a ready proposal can still be confirmed without a new AI call, and nothing is evicted (AC44 Pro part, test) | yes | `verify-pro.mjs` "AC44: after Pro ends, a ready proposal is confirmed with no new AI call, and nothing is evicted": `verify-pro passed, 17 checks`. App side: "AC44: after Pro ends a ready proposal is still confirmed, with no new AI call" |
| Opening the paywall records the `paywall_opened` analytics event (test through the screen) | yes | `pro-screen.test.tsx` "opening the paywall records it once, for this account, whatever is pressed after", "a member who has Pro sees their plan, and no paywall is recorded", "the paywall is recorded once though the screen leaves it and comes back". On the phone the server held `paywallOpened` 4 after the four openings of the offer (captures 01, 11, 12, 14); plan and pending views added none |

### Captures

OnePlus CPH2381, Android 14, app `com.fitlog.app.journeys` (release journey build) against a disposable replay, synthetic
members. Status and navigation bars are cropped. In [captures](../../../evidence/G15.app/captures/).

| State | Captures | Build and source of the state |
|-------|----------|-------------------------------|
| Free, no store configured | 01, 02, 05, 06 | the branch's own code (`26a607f9`) |
| Locked AI (P-04) | 03, 04 | same |
| Pending payment | 07 | same; the state applied with the service-role `store_apply_v1` |
| Trial, active, grace, ended, refunded | 08-12, 14 (Hindi) | same |
| Settings row | 13 | same |
| Offer with a store product, trial sheet | 15 (`a619afb9`), 16 (`03113c07`) | **stand-in store** |
| Restore with nothing held, restored | 17 (`a619afb9`), 21 (`03113c07`) | **stand-in store** |
| Verifying, conflict, manage with the store's link | 18, 19, 20 (`03113c07`) | **stand-in store** |

The stand-in captures come from a throwaway clone in which `features/pro/store-adapter.ts` returned
[stand-in-store.ts](../../../evidence/G15.app/tools/stand-in-store.ts) and the replay's copy of the server adapter was
[stand-in-server.ts](../../../evidence/G15.app/tools/stand-in-server.ts). Neither is in shipped code. Their price reads
`STAND-IN 0.00`. The code changes after `26a607f9` touch only the offer card (a store is needed to see it) and the trial
sheet's words, so captures 01-14 still match the tip.

## Acceptance evidence

G15.app is not the last goal in "Proved by" for AC12, AC27, AC44, DEC-06 or PD-06, so no ledger row was written.

## Gates

| Gate | Command | Result |
|------|---------|--------|
| `pnpm check` | fresh clone of `03e02180` outside the main checkout (`pnpm install --frozen-lockfile`, then `pnpm check`) | exit 0; mobile `Test Suites: 412 passed, 412 total`, `Tests: 7292 passed, 7292 total`; coverage 91.97 / 88.26 / 87.46 / 93.39; coverage ratchet verified |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native`, same clone | `Exported: .expo/export-native` |
| `verify-pro` | `node scripts/backend/verify-pro.mjs <replay> http://127.0.0.1:65301` | `verify-pro passed, 17 checks` |
| `pnpm backend:test` | not run | It uses the shared 55321 stack, which this run may not touch. No migration or contract changed; of the backend suites only `verify-pro.mjs` did, and it ran on the replay |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| G15.api | the app reads `pro_status_v1` and buys and restores through `store-v1/verify` | yes |
| G15.api | 503 `STORE_NOT_CONFIGURED`, 409 `PURCHASE_IN_USE`, 503 `TRY_AGAIN` | yes; each has its own message |
| G15.api | account deletion should remind a subscriber to cancel in the store | yes, already on main (`setConsequenceStore`) |
| G15.api | `docs/evidence/AI-3/tools/device-seed.mjs` still calls the dropped `ai_tester_set_v1` | yes; it now gives a one-day `pro_grant_v1` |

No Maestro flow under `journeys/` starts an AI call, so none needed an entitled user.

## Mutation checks

Each guard was broken on purpose and put back; a named test failed. 25 app guards
([mutate-app.mjs](../../../evidence/G15.app/tools/mutate-app.mjs)) and 2 database guards, the two new entries of
`scripts/backend/mutate-g15.mjs`, applied on this goal's replay (the script itself was not run here). Output:
[mutation-checks.txt](../../../evidence/G15.app/mutation-checks.txt).

## Review findings left open

Reviews: `code-reviewer`, `security-reviewer`, `tdd-guide`. No critical finding; the high ones are fixed (an old purchase
could clear the Verifying mark; Restore while verifying could lead to a second charge; two test gaps). Left, all reachable
only once a real store adapter exists:

- `features/pro/use-pro.ts`: held purchases are confirmed only when the FitLog Pro screen is open, not at app start. A store
  refunds a purchase that is not finished in time.
- `store-v1/verify` answers with the account's state, not the specific purchase's (the pending flag is account-wide).
- A purchase the store names no account for is bound to whoever verifies it (G15.api's rule).
- A held token the store permanently does not know stays "Checking your purchase".
- No rate limit on `store-v1/verify` (already on the OW-23 card).

## Left undone, and why

- Sandbox purchase and restore: OW-23.
- The frames of P-01…P-04 were not compared.
- Hindi is written but unreviewed (OW-13).
- There are no published terms or privacy pages (OW-6); "Terms and privacy" opens About.

## Found for other goals

- **OW-23**: return the store's adapter from `apps/mobile/src/features/pro/store-adapter.ts` (interface in `store.ts`;
  `finish` must do nothing for a pending purchase). Add the store SDK's native module, reconcile held purchases at app start
  and foreground, and settle the server items under "Review findings".
- **Mobile tooling**: `native-floors.test.ts` still fails in a worktree nested in the main checkout (found by G15.api).

## Requests for other lanes' files

Nothing is waiting. These edits outside S6 are **in the diff**, because the feature cannot work without them; their lanes
should know:

- S4 `lib/i18n/en.ts`, `hi.ts` (spread the new `pro-copy.ts`).
- S3 `shell/routes.ts` (`/pro` is a personal route).
- S5 `features/settings/SettingsScreen.tsx` (FitLog Pro row), `AiPermissionScreen.tsx` (paywall button), two of their tests.
- S5 `features/gym/calls/__tests__/no-automated-call.test.ts`: **a guard changed**. It allowed one module to open a link; it
  now also allows `features/pro/store-link.ts`, which opens only `https://play.google.com` and `https://apps.apple.com`
  (tested, and broken on purpose).
- S8 `data/pro.ts` (new) and one entry in `data/__tests__/offline-cache-inventory.test.ts`.

## Decisions forced (for the tracker decision log)

- The store sits behind a client adapter that returns none; with none, the app shows no price, buy or restore.
- The phone keeps only a mark of an unfinished purchase (no token, no price); Pro is shown only when the server says so.
- "Manage subscription" shows whenever the store gives a page, also when Pro comes from a grant.
- `paywall_opened` is recorded once per opening of the screen.

## Traps hit

- A replay made without `--stand-in` answers 503 `STORE_NOT_CONFIGURED`.
- A secondary button on a lime card reads as disabled on the phone; the product card is plain.
- The phone's `com.fitlog.app.journeys` install is the stand-in build of `03113c07` (it needs `adb reverse` to reach any
  server). The next run should install its own build.
