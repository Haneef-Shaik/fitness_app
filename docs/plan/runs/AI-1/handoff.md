# Handoff — AI-1 · Production AI provider, guarded        attempt 1 · plan/ai-1 · HEAD: the branch tip

**Outcome claimed.** An AI gateway calls a pinned real model through one reserve-call-settle path with a database spend cap, and
a deployed configuration cannot start with the test provider; no key exists, so the real provider has never been called.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A test shows a deployed configuration with the test provider refuses to start | yes | `node --test scripts/backend/ai-gateway.test.mjs`: "a deployed configuration with the test provider refuses to start, before anything is reserved or fetched"; "anything that is not a local stack address counts as deployed"; "the deployed function entry refuses to start with the test provider and serves nothing" (imports `ai-check-v1/index.ts` as the runtime would, with a positive control). Real Edge runtime without the setting: `docs/evidence/AI-1/boot-refusal.txt` |
| The model ID is checked against the provider's current list and pinned in config, and the gateway enforces a monetary spend cap (tested with a tiny cap) | yes | Pin: `supabase/functions/_shared/ai/models.ts` (`claude-opus-5-6`, prices). List check: `docs/evidence/AI-1/model-check.md` (provider's public pages, 23 Dec 2026) and the runtime `GET /v1/models/{id}` test "the model is checked against the provider list once, and an unlisted model is never called or reserved for". Cap: `pnpm backend:test:replay-ai1` (`docs/evidence/AI-1/replay.txt`): "a tiny cap stops the gateway before the provider is called" (cap 1 micro-USD, zero provider calls), "with room for one call the first runs… and the second is refused", "a second reservation made while the first is uncommitted waits for it and is refused", "a tiny cap makes the deployed check answer CAP_EXCEEDED and spend nothing" |

**Limit of box 2:** the list check against the live, authenticated model list has not run (no key). OW-18 runs it.

## What was built
- `supabase/functions/_shared/ai/`: `config.ts` (no default provider; test provider only on an `http://` local-stack host),
  `models.ts` (pin, prices, input and output limits), `gateway.ts` (bound input, check model, reserve the worst case, call once,
  settle; release only when certainly unbilled), `anthropic.ts` (official SDK; fixed address, no retries, no logging or
  tracing), `test-provider.ts`, `ledger.ts`, `check.ts`, `sample.ts`.
- `supabase/functions/ai-check-v1/`: operator-only (service role), sends one of two built-in synthetic samples through the gateway
  and answers usage and cost. OW-18 calls it: `POST /functions/v1/ai-check-v1` with `{"sample":"text"}` then `{"sample":"photo"}`.
- `supabase/migrations/20261230090000_ai1_spend_ledger.sql`: append-only `private.ai_spend_caps` and `private.ai_spend_events`,
  service-role RPCs `ai_spend_{reserve,settle,release,summary,cap_set}_v1`. Whole micro-USD. Daily and monthly platform caps
  per UTC; no row or zero refuses everything. No account column.
- Shared files, smallest diff: `package.json` (dev dependency `@anthropic-ai/sdk` 1.24.0, `verify-ai.mjs` added to
  `backend:test`, script `backend:test:replay-ai1`), `pnpm-lock.yaml`, `apps/mobile/src/data/database.types.ts` (regenerated
  from the replay with `--schema public`; only the five RPCs added), `supabase/functions/.env.example` (`AI_PROVIDER`).
- **Contract:** no change. No Zod schema was added, so **contract 0.22.0 is unused**.

**OW-18 needs, before the first sample:** secrets `AI_PROVIDER=anthropic` and `AI_PROVIDER_API_KEY` on staging, then a cap
(`ai_spend_cap_set_v1` with the service key; one call reserves 160,000 micro-USD = US$0.16, so a cap below that refuses every
call). Until both secrets are set the deployed function does not start, which is intended.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| DEC-08 | replay, 23 Dec 2026 | partial: provisional model pin and enforced spend caps; vendor DPA and measured quality open | `docs/evidence/AI-1/` | No (AI-2 is the last prover) |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | exit 0: mobile 329 suites, 5958 tests; coverage floors unchanged |
| Backend unit tests and guards | `node --test scripts/backend/*.test.mjs`, `check-sql-sources.mjs`, `check-auth-config.mjs` | 346 of 346, 0 skipped; SQL sources and auth config verified |
| CI script tests | `node --test scripts/ci/*.test.mjs` | 131 of 131, 0 skipped |
| Staging script tests | `node --test scripts/staging/*.test.mjs` | 70 of 70, 0 skipped |
| Backend on a replay (653xx) | `pnpm backend:test:replay-ai1` (ledger, replay-only ledger, deployed function, SQL lint, contracts) | exit 0: 11 + 3 + 3 checks, lint clean, contract 0.19.0 matches |
| Every other database suite of `backend:test`, on fresh replays | `verify-push.mjs`, the 28 suites of `replay-account.mjs` `REPLAY_SUITES`, then `verify-freeze-projection`, `verify-gym-owner`, `verify-auth-email`, `verify-ac16`, `verify-set-merge`, `verify-fixtures`, `verify-body-fixtures` | 29 of 29 and 7 of 7 passed (`docs/evidence/AI-1/regression-replay.txt`) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android` | exit 0, iOS and Android bundled |
| `pnpm backend:test` | not run as one command | the chain targets the shared 55321 stack, which does not have this migration; each of its steps ran on replays or from the unit tests, as the rows above list |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| PL-2 | Edge functions deploy from `supabase/functions/`; server monitoring is shared | yes (imports used in the replay's Edge runtime; no deploy run) |
| PL-6 | Service-role-only Edge function pattern with `serviceRpc` | yes (`serviceRpc` reused from `_shared/push/handler.ts`) |
| MB-7 | `personal_entity_gaps` catches an unregistered personal table | yes (the gap check is empty with the new tables) |

## Mutation checks
`node scripts/backend/mutate-ai1.mjs <replay dir>`: 28 of 28 caught, database guards restored
(`docs/evidence/AI-1/mutations.txt`; after that run the sample and check tests moved to
`ai-check.test.mjs`, and `any-caller-may-check` was rerun and caught). Red first: `red-gateway.txt` (module missing), `red-database.txt` (12 of 13 failing
before the migration). Tests added after review were seen to fail through their mutations, except the SDK-reload and
reservation-literal tests, which have none.

## Review findings
`code-reviewer`, `security-reviewer`, `tdd-guide`, on sonnet. No critical. Fixed: tdd-guide's three highs (pinned model and
output ceiling sent, reservation size, monthly window) and medium (409, logging, timeout); the medium on the shared stack
(checks that disable triggers moved to a replay-only suite); SDK tracing turned off; picture limit set to the provider's 10 MB of
base64; SDK reload and one test that could not fail. The fixes were not re-reviewed.

## Review findings left open
- low · `supabase/config.toml` · no `[functions.ai-check-v1] verify_jwt = true` block. The default is on and the replay refuses a
  forged token; the file is S1's, so it is a request below.
- low · `supabase/functions/_shared/ai/config.ts` · a self-hosted deployment reached at `http://kong:8000` would count as local.
  Hosted Supabase is always HTTPS.
- low · `supabase/functions/_shared/ai/models.ts` · "one token a character" can be beaten by unusual Unicode; a cost above the
  reservation is still recorded and counted.
- low · `scripts/backend/verify-ai.mjs` · on a shared stack it appends ledger and cap rows that cannot be removed, and counts
  toward that local stack's caps.

## Merge order
The migration is `20261230`; G18.join (`20261228`) and PL-11 (`20261229`) are unmerged. `scripts/staging/deploy.mjs` runs
`db push` without `--include-all`, so if AI-1 reaches staging first, an earlier-dated migration merged later would be refused
as out of order. Merge AI-1 after those two, or handle the order deliberately.

## Left undone, and why
- No call to the real provider, and no live model-list request: no key (OW-18).
- No per-member money cap (PRD 10.3 "user/platform caps"): the ledger is platform-wide and records no account. The member
  allowance bounds it (30 analyses a day); a money cap per member belongs with the job (AI-3 / G15.api).
- No worker, jobs, consent, entitlement, photo sanitising or retry (AI-3, G15.api).
- No alert on spend or on reservations left open; `ai_spend_summary_v1` gives the numbers.

## Found for other goals
- **AI-3:** PRD 10.3 reserves money when a job is accepted; the gateway reserves at dispatch and refuses a dispatch ID it has
  seen. To reserve at accept, AI-3 must hand the gateway a ledger whose `reserve` confirms the job's own reservation exactly
  once (or add an RPC that does). Each retry needs a new dispatch ID. A reservation with no settle or release stays counted
  until reconciled.
- **AI-3:** `testProvider` answers one fixed item list; extend it for the proposal schema. `analyse` takes the caller's JSON
  Schema and parser, so the proposal contract stays in `@fitlog/domain`.
- **AI-2:** the pin is provisional. `claude-haiku-5-5` costs about 1/40 and `claude-sonnet-5-6` half as much (model-check.md).
- **DEC-08:** the pinned model requires 30-day data retention at the provider unless zero data retention is agreed; settle it
  before member food text or photos are sent.

## Requests for other lanes' files
- S1, `supabase/config.toml`: add `[functions.ai-check-v1]` with `verify_jwt = true`, as the other service-role functions have.
- Architecture 003 §3.9: record that `ai-check-v1` is an operator-only exception to "only `worker-v1` calls a provider".

## Decisions forced (for the tracker decision log)
- Provider Anthropic, model `claude-opus-5-6`, pinned provisionally until AI-2 measures (R-6 / DEC-08 stays open). Chosen under
  AUTH-01 with the current default model; one-line change.
- No server-side model fallback: it would answer with a model that is not pinned, at another price.
- Spend caps live in the database (not in function settings): an Edge function's memory cannot enforce them.
- `ai-check-v1` exists so OW-18 can prove the real provider before `worker-v1` does.
- SDK 1.24.0: 1.25.0 was younger than the repository's `minimumReleaseAge`.

## Traps hit
- The SDK sends the key as `authorization: Bearer` with API version 2026-10-21, not `x-api-key`.
- A suite that re-enables a table's triggers hides a "disabled trigger" mutation; the mutation drops the trigger instead.
