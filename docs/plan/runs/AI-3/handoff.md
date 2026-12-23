# Handoff — AI-3 · Food AI: text and photo to confirmed meals        attempt 1 · plan/ai-3 · code at db716fe4 (later commits are this handoff and evidence)

Base: `main` at `69b0bc0b`. `main` has moved since (AP-3, AP-4, AP-11, G19.cold). Not rebased. A trial merge
(`git merge-tree`, against `ddc76c0c`) conflicts in `package.json`, `packages/domain/contracts/manifest.json` and
`packages/domain/src/contract.ts`; see "Requests for other lanes' files".

**Outcome claimed.** A listed test account can describe or photograph a meal, review and correct what comes back and
confirm the rows it chooses; nothing counts before that, and every failure keeps the input and a manual way. Built and
proven against the fake provider only: no key, no spending, nothing registered, no member data to a real provider.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| AC04, AI part: proposals never change totals, corrected confirmed values count exactly once, and raw output stays unchanged (tests) | yes | `verify-ai-jobs.mjs` "AC04: a described meal becomes a proposal that changes no total, then counts once with the corrections" and "a proposal that names a food of the member is computed from that food"; `verify-ai-jobs-replay.mjs` "stored proposals and raw output refuse updates and truncation"; `packages/domain/src/foodAi.test.ts`; mutations below. |
| AC28: malformed output, timeouts and a hit cap keep the input and the manual path, and double confirmation gives one result (tests) | yes | `verify-ai-jobs.mjs` "AC28: a malformed, truncated, refused or non-food answer ends failed with the input kept", "a timeout or a 429 is retried after 5, 30 and 120 seconds", "AC28: a hit cap, or a cap of zero, refuses the request with nothing written", "AC28: confirmations sent at once create each item exactly once", "AC28: a retry under a hit cap is refused and keeps the failed analysis"; `food-ai-screens.test.tsx` (kept words, kept picture, same ids on a resend, lost confirmation, manual way). |
| Uploads are private, size-checked and consent-gated, and accepted status under 1 s server time is asserted (NF-09, `docs/evidence/AI-3/`); ready and terminal timings on staging are OW-20 | yes | `verify-ai-jobs.mjs` "a photo is private, size-checked and analysed from its stored bytes", "food AI needs a listed account and AI permission", "another member and a signed-out caller reach nothing", "NF-09: 40 requests are each accepted in under 1000 ms"; `docs/evidence/AI-3/nf09.json` (p50 14.7, p95 22.4, max 24.6 ms, loopback on the development Mac). |
| The AI screens pass through the UI on an Android release build against a local replay with the fake provider; the real-provider run is OW-20 | yes | `docs/evidence/AI-3/README.md`: OnePlus CPH2381, Android 14, release APK from `627fadda` (sha256 `2d147b82…`), four Maestro flows, captures and server checks; the locked and describe flows were run again end to end on a fresh replay. Commits after `627fadda` change no app behaviour (a lint-comment reason, formatting, three zod rules given names, tests). |

## Acceptance evidence

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC04 | disposable replay, 23 Dec 2026 | AI part holds | suites above | no (QA-4 is the last prover) |
| AC28 | disposable replay, jest, 23 Dec 2026 | AI part holds | suites above | no (G15.api, QA-4 follow) |
| NF-09 | disposable replay, 23 Dec 2026 | accept under 1 s holds; ready and terminal not measured | `docs/evidence/AI-3/nf09.json` | no (QA-4 follows; OW-20) |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0: mobile 352 suites, 6308 tests, coverage 90.82 / 87.02 / 85.69 / 92.28 (floors 89 / 85 / 83 / 90); domain 358 tests pass; ratchet, format, types, lint and `plan:build --check` pass |
| scripts | `node --test scripts/ci/*.test.mjs scripts/backend/*.test.mjs scripts/staging/*.test.mjs` | 546 pass, 0 fail, 0 skipped, at the final code |
| sources | `check-sql-sources.mjs`, `check-auth-config.mjs` | pass |
| AI-3 replay | `node scripts/backend/replay-ai3.mjs verify` (its suites, lint and contract check) | at the final code: 19 + 7 + 11 + 3 checks, lint clean, `private.contracts` matches 0.25.0 (sha256 `de061f46…`) |
| database suites | every `verify-*.mjs` on disposable replays, not `backend:test` (that targets the shared stack, which lacks this migration and was not changed) | `docs/evidence/AI-3/regression-replay.txt`: all pass but the two catalogue suites (see "Left undone"); identity providers passes through `replay-project.mjs verify` |
| AI-1 replay | `node scripts/backend/replay-ai1.mjs verify` | 3 suites, lint and contract check pass |
| export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| AI-1 | The gateway, ledger, spend cap and fake provider work | yes; `replay-ai1.mjs verify` passes all 3 suites with this migration applied |
| AI-1 | The gateway reserves spend at call time; the PRD reserves when a job is accepted | yes; adapted: money is reserved in `ai_submit`, and the gateway's `ledger.reserve` is the dispatch commit (`ai_dispatch_v1`) |
| SC-4 | The diary and add sheet have no AI entry | yes; its test now asserts the two AI ways, and still no "Snap" or "Pro" |
| MB-7 | Every table that refers to an account is in the personal-entity registry | yes; five AI tables added, `verify-account.mjs` seeds and exports them |

## Mutation checks

`node scripts/backend/mutate-ai3.mjs <replay>` on the disposable replay: 17 of 17 guard breaks were each caught by a named
check (the unit suite for the worker's two source guards, else `verify-ai-jobs.mjs` or `verify-ai-jobs-replay.mjs`), and
every guard was restored. Each break and the line it failed: `docs/evidence/AI-3/mutations.txt`. The shared stack was
never touched.

## Review findings left open

Reviews: security (no critical or high), code (0 critical, 3 high, all fixed), tdd-guide. Fixes are in `cd028804`.

| Severity | Where | Finding | Why it is left |
|----------|-------|---------|----------------|
| medium | `apps/mobile/src/features/food/MealItemSheet.tsx` | Editing a logged AI item with no catalogue food resets the amount to 1 serving and the source to quick add | Existing quick-edit behaviour of the food lane, not changed here |
| medium | `apps/mobile/src/features/settings/AiPermissionScreen.tsx` | Still says food AI is not in this version and has no withdraw control (withdrawal is on the food AI history screen) | S5's file; request below |
| low | `supabase/migrations/20270102090000_ai3_food_analysis.sql` (`ai_submit`, `ai_retry`) | `PRO_REQUIRED` is not the first check (003 §4.14) and carries no paywall data | G15.api replaces the entitlement and owns the paywall payload |
| low | same (`ai_set_consent`) | The consent notice version `ai-food-2026-12-23` is fixed in SQL | No notice publishing route for AI yet |
| low | same (`ai_wake`) | The database wakes the worker with the service-role key | A dedicated worker secret would be better; needs a deploy-time secret (OW-20) |
| low | same (`ai_delete`) | A retried analysis keeps its own copy of the text when the first one is deleted | Each analysis is deleted on its own |
| low | same (`ai_reserve`) | No per-member money cap, only 60 requests an hour and the shared spend cap | The daily allowance is G15.api's (`private.ai_allowance`) |
| low | `FoodAiHistoryScreen.tsx` | History loads when the screen opens only | Small |
| low | `FoodAiAnalysisScreen.tsx` | The review draft stays on the device after the whole proposal is confirmed | Small; it is removed when the analysis is deleted |

Test gaps the TDD review named and that were not added: `ACCOUNT_UNAVAILABLE` for a suspended account; server input
boundaries (date two days ahead, 2001 characters, unknown keys, a batch with one bad row, a unit the food lacks, 40 and
41 rows); a picture of exactly 5 MiB. Two it named were added after the mutation run and not mutation-checked on their
own: the cap on retry (same guard as `the-cap-is-not-named`) and another member's `foodId` (the food lane's
`food_snapshot` ownership rule).

## Left undone, and why

- The shared stack needs `20270102090000` applied before `pnpm backend:test` passes against it.
- Real provider run, staging timings (ready within 60 s p95, terminal within five minutes): OW-20. DEC-08 is unsettled,
  and `worker-v1` refuses member input unless `AI_PROVIDER=test` or `AI_MEMBER_INPUT_APPROVED=DEC-08`.
- Entitlement and daily allowance: G15.api. Until then `private.ai_testers` (set by `ai_tester_set_v1`, service role)
  is the only entitlement and `private.ai_allowance` answers "ok".
- Hindi strings are written but unreviewed (OW-13).
- For OW-20: function secrets `AI_PROVIDER`, `AI_PROVIDER_API_KEY`, `AI_MEMBER_INPUT_APPROVED=DEC-08` (only after DEC-08
  is settled); Vault secrets `ai_worker_url` and `ai_worker_key`; a spend cap; `ai_tester_set_v1` for test accounts.
- `verify-catalogue.mjs` and `verify-catalogue-guards.mjs` ran on the AI-3 replay and failed: it has no loaded catalogue
  ("only 0 distinct catalogue records are loaded; at least 500 are required"). Not run on a catalogue replay; this diff
  touches no catalogue table or function.

## Found for other goals

- `verify-worker-crash.mjs` "AC32 erasure" fails when it runs after many other suites on one database (one tombstone
  count), and passes on a fresh replay in the order `replay-account.mjs` uses.
- The cron run history (`cron.job_run_details`) grows without a purge; the AI tick adds a row every 30 seconds.

## Requests for other lanes' files

- S5, `AiPermissionScreen.tsx`: say that food AI exists and offer withdrawal there (K-08).
- Integrator: on merging with AP-3, regenerate the contract snapshot 0.25.0 so it includes 0.23.0 (see the last trap
  for how), then `database.types.ts`.
- Any later migration that replaces `private.job_claim`: keep the `ai.%` exclusion this one patches in through
  `pg_get_functiondef`.
- Shared files touched here (smallest change each): `package.json`, `packages/domain/src/index.ts` and `account.ts`,
  `apps/mobile/src/data/database.types.ts`, `supabase/config.toml` (`functions.worker-v1`, `verify_jwt`),
  `supabase/functions/_shared/push/payload.ts` (the `food/analysis/<id>` destination),
  `scripts/backend/verify-account.mjs`, the SC-4 diary test.

## Decisions forced (for the tracker decision log)

- Food photos use the `personal-images` bucket with purpose `food_photo`, not 003's `ai-inputs` bucket.
- The most a call can cost is reserved when the job is accepted; a lost call is never sent again (`PROVIDER_UNCERTAIN`).
- Retries follow the PRD (5, 30 and 120 s, each with its own reservation).
- A "not food" answer keeps the allowance used; other provider failures give it back.
- A refusal for missing permission uses the hint `CONSENT_REQUIRED`.
- A member may submit at most 60 analyses an hour.
- Every AI photo expires after 30 days; there is no "save this photo to the diary".

## Traps hit

- A stable SQL function that calls a volatile one passes creation and fails `db lint`.
- Gradle needs `JAVA_HOME=/opt/homebrew/opt/openjdk@17`.
- A new member on the phone stops in the setup wizard unless the seed answers `SETUP_STEPS`.
- `touched-format` checks whole files: an added line in a file touched for the first time can fail `pnpm check`.
- The account suite wants every exported registry entity seeded with at least one row.
- The full domain test was not run until `pnpm check`, and it failed: a trim or refine in an unexported schema is
  refused. The three rules are now exported with accept and reject vectors, so snapshot 0.25.0 was regenerated once
  (`db716fe4`). It was never on `main`, and `snapshot-contract` refuses to rewrite a snapshot recorded at HEAD, so I
  removed my own file and manifest line and ran it with `FITLOG_CONTRACT_BASELINE` set to the merge base (as G20.api did
  for 0.17.0). Three schemas added; nothing changed or removed; the persisted section is the same.
