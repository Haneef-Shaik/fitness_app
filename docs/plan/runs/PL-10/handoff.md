# Handoff — PL-10 · Product analytics events        attempt 1 · plan/pl-10 · code at 26735b8a

**Outcome claimed.** The server records the PRD 23.3 events as pseudonymous rows with no field that can hold personal data,
and a checked-in query reads the launch funnel from them. Two events (`paywall_opened`, `purchase_verified`) have no product
feature to call them yet.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Every §23.3 member event is emitted with pseudonymous IDs, a version, a timestamp and the operation ID (one test per event) | yes, with two call sites missing (see the table below) | `scripts/backend/verify-analytics.mjs`, one named check per event: `analytics passed, 34 checks`. Catalog drift: `packages/domain/src/analytics.test.ts` |
| A test fails if a name, phone, meal text, weight, image URL or health value enters an event payload | yes | Checks "the event table has no column …" (exact column list of all three tables, event name foreign key, every stored row parsed against the strict schema) and "nothing a member or a gym typed or measured …"; `analytics.test.ts` "no personal or health value can be added …" and "no later migration gives an analytics table another column" (runs in `pnpm check`). Mutations `a-free-text-column`, `events-readable` |
| The event catalog is in `docs/operations/EVENTS.md`, and a checked-in query shows the launch funnel from a test sink; the dashboard on staging is OW-19 | yes | `docs/operations/EVENTS.md`; `scripts/analytics/launch-funnel.sql`; check "the checked-in query reads the launch funnel from a test sink, with exact numbers" (16 exact rows, an empty percent for an empty base, then an empty sink) |

### Box 1, event by event

"Real" means the check drives the product's own command or route.

| Event | Driven by | Live call site |
|---|---|---|
| signup_started, signup_completed | GoTrue `/auth/v1/signup`, then admin confirm | yes |
| onboarding_completed | `complete_onboarding_v1` | yes |
| workout_started, set_committed, workout_finished, meal_confirmed | `apply_operation_v1` | yes |
| history_previous_opened | `analytics_record_v1`; the Previous screen calls it (`history-screens.test.tsx`) | yes |
| analysis_started, analysis_ready, analysis_failed | rows in `private.jobs` of kind `ai.food_analysis`; started and ready also through AI-3's `ai_submit_v1` and `ai_finish` (failed only from a job row) | after PL-10 merges over AI-3 |
| analysis_confirmed (and meal_confirmed from a proposal) | AI-3's `ai_confirm_v1`, two items confirmed twice: one event of each (`docs/evidence/PL-10/with-ai3.log`). On this branch alone, only a stand-in table with the two columns the trigger reads | after PL-10 merges over AI-3 |
| paywall_opened | `analytics_record_v1` | **no: no paywall screen exists (G15.app)** |
| purchase_verified | `private.analytics_emit` | **no: no purchase command exists (G15.api)** |
| payment_recorded, visit_saved (staff and self), freeze_decided, gym_import_completed, invite_sent, gym_linked, programme_offer_accepted | the gym commands, a claimed invite and an accepted offer | yes |

## Acceptance evidence

| Ledger row | Run | Result | Evidence | Row written here? |
|---|---|---|---|---|
| PD-02 (event catalog part) | local disposable replay, 23 Dec 2026 | catalog present | `docs/operations/EVENTS.md` | no: PL-10 is not the last prover (G23) |

## Gates

PL-10's checks ran on the disposable replay `fitlog_pl10_replay` (port 64801, orbstack). One exception: `verify.mjs`
ignores its arguments and accepts only `http://127.0.0.1:55321`, so it ran on the **shared** stack. It passed; it creates and
removes its own synthetic fixtures; that stack does not have this migration, so the run says nothing about PL-10.
`pnpm backend:test` as a whole was not run against the shared stack.

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0; 368 suites, 6598 mobile tests; domain 476 pass, lines 98.23%, branches 94.90% |
| replay | `pnpm backend:test:replay-pl10` | all 31 suites, the SQL lint and the contract check passed on a fresh replay |
| other backend suites | each `verify-*.mjs` named in `backend:test`, plus the G18-G22, push, manage, relink and erasure-status suites; on a replay, except `verify.mjs` (above) | all pass. `verify-ai-function` and `verify-ai-replay` (not in `backend:test`) need the AI-1 replay and refuse this one |
| lint and contract | `backend-ci.mjs lint`, `verify-contracts` on the replay | no warning or error; contract 0.30.0 matches |
| export | `expo export --platform ios --platform android` | exit 0 |
| CI scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| backend unit tests, SQL sources | `node --test scripts/backend/*.test.mjs`, `check-sql-sources.mjs`, `plan/build.mjs --check` | 332 pass; verified; up to date |

The suite failed against the replay before the migration existed (all database checks red), then passed.
After the full replay, `verify-analytics.mjs` gained one check and dates its logged meal in the past (noon today is ahead
of a morning run). Only that suite was rerun, with and without AI-3, plus the CI and backend unit tests (131 and 332 pass).

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| MB-7 | Every table that refers to an account must be in `private.personal_entities` | yes: the sweep caught the new tables; `verify-account` also requires an owner column for anything not kept |
| PL-11 | Only one function is open to anonymous callers | yes: nothing anonymous was added |
| AI-3 (merged into `main` while this ran) | Analyses are `ai.food_analysis` jobs; confirmations are rows in `private.ai_confirmations(owner_id, operation_id, …)` | yes: run with AI-3's migration from `main` (78349e58); 34 checks pass, the trigger attaches itself, the erasure registry has no gaps and `main`'s `verify-account.mjs` passes (13 checks) |

## Mutation checks

`docs/evidence/PL-10/mutations.log` (`scripts/backend/mutate-pl10.mjs`, 17 guards, all caught: 15 in the first run, the
other two after the suite was fixed). By hand, each restored afterwards:

- funnel query without the cumulative-step rule, without the week cutoff, and with the earlier-step join turned into a cross
  join → the funnel check failed each time;
- `analyticsEventRecordSchema` made non-strict → "no personal or health value can be added …" failed;
- the screen hook ignoring an account change → "a screen records once per opening, under the account that opened it" failed.

## Review findings left open

- low · `verify-analytics.mjs` · runs only in `backend:test:replay-pl10`, not in `backend:test` or CI. Two checks alter a table
  on purpose (broken sink, funnel sink), which must never touch a shared stack; PL-11 set the same precedent. The column guard
  also runs in `pnpm check` through `analytics.test.ts`.
- low · `apps/mobile/src/data/analytics.ts` · offline openings are dropped, so history retrieval is under-counted offline
  (documented). No queue means nothing to clear at sign-out or erasure.
- low · `scripts/analytics/launch-funnel.sql` · accounts older than the migration have no sign-up or onboarding events
  (documented). No backfill: events are not invented.
- note · tests and code landed in the same commits.

## Left undone, and why

- `paywall_opened` and `purchase_verified` call sites: the features do not exist.
- The staging dashboard is OW-19. No phone or emulator run: the only app change is one call on the Previous screen.

## Found for other goals

- **G15.app:** call `useScreenEvent('paywall_opened', profile.id)` on the paywall.
- **G15.api:** call `private.analytics_emit('purchase_verified', <user>, <operation id>)` inside the verified purchase command.
- **AI-3 / integrator:** merge AI-3 **before** PL-10. The confirmation trigger is attached when `20270107090000` runs and only
  if `private.ai_confirmations` exists. On a fresh build AI-3's `20270102090000` sorts first, so it works. A database that got
  PL-10 before AI-3 needs a later migration calling `select private.analytics_attach_ai();`. AI-3 is on `main` now, so the
  order holds there. After the rebase the suite drives a real confirmation through AI-3's RPCs.
- **Integrator:** `main` moved after this branch was cut (AI-3). `git merge-tree` shows conflicts in
  `packages/domain/src/contract.ts`, `packages/domain/contracts/manifest.json` and `apps/mobile/src/data/database.types.ts`:
  keep both sides, keep 0.30.0 the newest contract and regenerate its snapshot.
- **OW-6 / DEC-04:** the privacy notice must disclose these measurements; no analytics retention period is set.

## Requests for other lanes' files

Small edits made outside S1's lane, because the card needs them: `apps/mobile/src/data/analytics.ts` (new, S8),
`PreviousScreen.tsx` (one call, S4) and its test, `packages/domain/` (S8: `analytics.ts`, contract 0.30.0), and the shared
`package.json` (one script) and `database.types.ts` (the four lines of the new RPC; the file is identical to the
prettier-formatted `supabase gen types` output of a replay of this branch).

**Contract order:** 0.30.0 must merge after 0.25.0 (AI-3) and 0.28.0 (AP-5); `manifest.json` versions must strictly increase,
so the integrator regenerates the snapshot after rebasing.

## Decisions forced (for the tracker decision log)

- Analytics is first-party and pseudonymous, in FitLog's own database, with no third party and no separate consent purpose
  (the PRD defines none; 23.3 names a disclosed pilot-measurement purpose).
- Events are recorded by the server from the command logs; only two screen openings are sent by the phone, never queued.
- Events are not in the personal export (PRD 22.3 lists none) and are deleted at erasure.
- The seven gym events in 23.3 are recorded too, under whoever acted; they never name the member acted on.

## Traps hit

- `private.personal_entities` needed a new erase value, `cascade`, for rows that leave with another purged row.
- `md5(...)::uuid` is not a well-formed UUID for a strict parser; `private.derived_uuid` is.
- Accounts made through the sign-up route are not tracked by the test harness, so the suite deletes them itself.
