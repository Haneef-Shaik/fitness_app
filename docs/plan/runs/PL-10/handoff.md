# Handoff — PL-10 · Product analytics events        attempt 2 · plan/pl-10 · code at e526eeb5

**Outcome claimed.** The server records the PRD 23.3 events as pseudonymous rows with no field that can hold personal data,
every event whose product flow exists is emitted by it, and a checked-in query reads the launch funnel from them.

## Attempt 2: what changed

| Finding | Fix | Evidence |
|---|---|---|
| The column guard passed `alter table only …` | The guard reads `only`, `if exists`, quoted names, `*`, `add` without `column`, and ignores comments and semicolons inside strings | `docs/evidence/PL-10/column-guard.log`: the mutation passed 8/8 before, failed after, 9/9 once removed |
| The duplicate-import query could fail a gym command | Every analytics trigger function now catches its own errors | "no analytics trigger can fail the write it watches …" |
| Accepted `visit.reconcile` and `visit.import` recorded nothing | `visit_saved` for any visit command that wrote a visit row | three `visit_saved:` checks in `analytics-flow-checks.mjs` |
| Linkability not stated | EVENTS.md and "Privacy, for OW-6" below | |

The same rule also stops a count that was wrong: a visit ID sent again under a new command no longer records an event.
`docs/evidence/PL-10/attempt2-red.log` is the new checks failing against the attempt 1 migration.

## Done when

The card's box 1 changed on `main` (12fbbe83, OD23-PL10). This branch's copy of the card is the old one.

| Box | Met | Evidence |
|-----|-----|----------|
| Every §23.3 member event has a recorder with pseudonymous IDs, a version, a timestamp and the operation ID (one test per event), and every event whose product flow exists is emitted by it; `paywall_opened` and `purchase_verified` are emitted by G15.app and G15.api (OD23-PL10) | yes | `scripts/backend/verify-analytics.mjs`, `analytics passed, 43 checks` with AI-3 applied (`docs/evidence/PL-10/with-ai3.log`). Table below |
| A test fails if a name, phone, meal text, weight, image URL or health value enters an event payload | yes | "the event table has no column …" (exact columns of all three tables, event foreign key, every stored row parsed against the strict schema), "nothing a member or a gym typed or measured …"; `analytics.test.ts` "no personal or health value can be added …", "the column guard reads every spelling …", "no later migration gives an analytics table another column" |
| The event catalog is in `docs/operations/EVENTS.md`, and a checked-in query shows the launch funnel from a test sink; the dashboard on staging is OW-19 | yes | `docs/operations/EVENTS.md`; `scripts/analytics/launch-funnel.sql`; "the checked-in query reads the launch funnel from a test sink, with exact numbers" |

### Box 1: event, writers, recorder, check

Writers were read from `pg_proc.prosrc` on a replay with every `main` migration applied, AI-3 and AP-5 included (pattern
search for inserts and updates of each source table); `supabase/functions` on `main` writes none of them directly.

| Event | Writers of the source | Recorder (trigger) | Checks |
|---|---|---|---|
| signup_started, signup_completed | GoTrue on `auth.users` | `analytics_account_created`, `_confirmed` | sign-up request; confirming the address; a row that arrives confirmed; the admin route |
| onboarding_completed | `activate_member`, `update_preferences`, `save_setup_step` | `analytics_profile` | finishing onboarding |
| workout_started, workout_finished | `apply_member_operation_core` (`session.finish` is the only member command that completes one). `import_workout` inserts completed ones: deliberately not recorded | `analytics_member_command` | the start command; finishing |
| set_committed | `apply_member_operation_core`, `apply_set_commit`. `import_workout`: deliberately not recorded | `analytics_member_command` | a set |
| meal_confirmed | `meal_save` (`meal.log`), `meal_copy` (`meal.copy`), `ai_confirm`. `import_meal`: deliberately not recorded | `analytics_member_command`, `analytics_ai_confirmed` | logging a meal; AI-3 itself |
| history_previous_opened | the Previous screen (only entry: History) | `analytics_record_v1` | once per operation id; `history-screens.test.tsx` |
| analysis_started | `ai_accept` (submit and retry) | `analytics_analysis_queued` | queueing; AI-3 itself |
| analysis_ready, analysis_failed | `ai_finish`, `ai_close`, `ai_expire`, the job routines, all through `private.jobs.status` | `analytics_analysis_ended` | finished; failed; AI-3 itself for both |
| analysis_confirmed | `ai_confirm` | `analytics_ai_confirmed` | proposals; AI-3 itself |
| paywall_opened | none yet (G15.app) | `analytics_record_v1` | a phone records it |
| purchase_verified | none yet (G15.api) | `analytics_emit` | the server-only emitter |
| gym_import_completed | `gym_import_command` | `analytics_gym_command` | a register import |
| invite_sent | `gym_invite_command` | `analytics_gym_command` | a real invite |
| gym_linked | `gym_invite_claim`, `gym_join_command` (`gym_unlink` and `gym_lifecycle_command` only clear a link) | `analytics_gym_link` | claiming; a confirmed join request |
| visit_saved | `gym_checkin`, `gym_visit_command` (`record`, accepted `reconcile`, `import`) | `analytics_gym_command` | staff record; member check-in; reconcile; device file; repeated visit ID |
| payment_recorded | `gym_command_core`, directly and as `finance.group` steps | `analytics_gym_command` | a payment; a finance group step |
| freeze_decided | `freeze_action` | `analytics_gym_command` | approve and reject |
| programme_offer_accepted | `gym_offer_accept` | `analytics_programme` | accepting |

`gym_command_core` still has an old `visit.record` branch that nothing reaches: `gym_command` routes every `visit.*` first.

Judged not to be these events (written in EVENTS.md): `freeze.cancel` and `freeze.unfreeze` are not decisions on a request;
previous values shown inline in the logger and exercise page, and the compare screen, are not openings of the Previous
screen. `visit_saved` counts commands, so an imported file is one event.

**History import is not counted (decided).** AP-5 reached `main` during this attempt. Its `import_history_v1` writes
completed workouts, sets and meals straight into the tables and writes no `mutation_outcomes` row, which is what the member
trigger watches, so no event fires. Imported past history is not a workout or meal logged in FitLog, and counting it would
report activation that did not happen.

**Compare is not Previous (decided).** A finished workout opens `/compare` directly. The PRD lists comparison and previous as
separate features (`docs/PRD.md` lines 1228 and 1424), so it records nothing.

## Privacy, for OW-6

The pseudonym is not anonymity. The database owner can link any event to a person through `private.analytics_subjects`, and
`operation_id` joins an event to the command logs and the record the command changed, including the gym member a staff action
was about. No API role can read the tables. OW-6's privacy notice must cover this.

## Acceptance evidence

| Ledger row | Run | Result | Evidence | Row written here? |
|---|---|---|---|---|
| PD-02 (event catalog part) | local disposable replay, 24 Dec 2026 | catalog present | `docs/operations/EVENTS.md` | no: PL-10 is not the last prover (G23) |

## Gates

All on the disposable replay `fitlog_pl10_replay` (port 64801, orbstack). Attempt 2 did not touch the shared stack. In
attempt 1, `verify.mjs` (it accepts only `http://127.0.0.1:55321`) ran on the shared stack once; it was not run again.

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0; 368 suites, 6598 mobile tests; domain 477 pass, lines 98.32%, branches 94.90% |
| replay | `pnpm backend:test:replay-pl10` | all 31 suites, the SQL lint and the contract check passed on a fresh replay |
| with every `main` migration | `verify-analytics.mjs` with AI-3 and AP-5 (79e1398f) added | 43 checks pass; no erasure-registry gap |
| with AI-3 | `main`'s `verify-account.mjs` | 13 checks pass |
| CI scripts | `node --test scripts/ci/*.test.mjs` | 131 pass, 0 fail |
| backend unit tests, SQL sources, plan | `node --test scripts/backend/*.test.mjs`, `check-sql-sources.mjs`, `plan/build.mjs --check` | 332 pass; verified; up to date |

`expo export` was last run in attempt 1 (exit 0); attempt 2 changes no app file.

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| MB-7 | Every table that refers to an account must be in `private.personal_entities` | yes |
| PL-11 | Only one function is open to anonymous callers | yes: nothing anonymous was added |
| AI-3 (on `main`) | Analyses are `ai.food_analysis` jobs; confirmations are rows in `private.ai_confirmations` | yes: 43 checks pass with its migration, the trigger attaches itself, `main`'s `verify-account.mjs` passes |
| G19 | A visit command writes its visit rows, carrying the command ID, before the command row | yes: the `visit_saved` checks |

## Mutation checks

`docs/evidence/PL-10/mutations.log` (`scripts/backend/mutate-pl10.mjs`): 23 guards, all caught in one run, suite green after. New in attempt 2: reconcile and import
dropped from the trigger, the wrote-a-visit rule removed, the gym and member command handlers removed, the confirmed-row
branch removed. A review found that `a-fault-reaches-the-caller` had stopped being caught once the triggers had their own
handlers; the broken-sink check now also calls the recorder directly. By hand in attempt 1, each restored: the funnel query
(cumulative rule, week cutoff, join), a non-strict event schema, the screen hook ignoring an account change.

## Review findings left open

- low · `analytics.test.ts` · the column guard reads migration text, so SQL assembled from fragments would pass it. The exact
  column list in `verify-analytics.mjs` reads the database itself, but runs only on the replay.
- low · `verify-analytics.mjs` · the two "AI-3 itself" checks return early, and read `ok`, where AI-3 is not applied (this
  branch alone). After the rebase they run.
- low · the triggers' `when others` does not catch a cancelled statement (timeout), as in any PL/pgSQL.
- low · `verify-analytics.mjs` · runs only in `backend:test:replay-pl10`, not in `backend:test` or CI (two checks alter a
  table on purpose).
- low · `apps/mobile/src/data/analytics.ts` · offline openings are dropped (documented).
- low · `launch-funnel.sql` · accounts older than the migration have no sign-up or onboarding events (documented).

## Left undone, and why

- The staging dashboard is OW-19. No phone or emulator run: the only app change is one call on the Previous screen.

## Found for other goals

- **G15.app:** call `useScreenEvent('paywall_opened', profile.id)` on the paywall.
- **G15.api:** call `private.analytics_emit('purchase_verified', <user>, <operation id>)` inside the verified purchase command.
- **Integrator:** `main` has moved (AI-3, the PL-10 card, AP-5). `git merge-tree` showed conflicts in
  `packages/domain/src/contract.ts`, `packages/domain/contracts/manifest.json` and `apps/mobile/src/data/database.types.ts`:
  keep both sides, keep 0.30.0 the newest contract and regenerate its snapshot over 0.28.0. The inventory section (below) may
  conflict too. The confirmation trigger attaches because
  AI-3's migration sorts first; a database that somehow got PL-10 before AI-3 needs a migration calling
  `select private.analytics_attach_ai();`.
- **OW-6 / DEC-04:** the notice above; no analytics retention period is set.

## Requests for other lanes' files

Small edits outside S1's lane that the card needs: `apps/mobile/src/data/analytics.ts` (new, S8), `PreviousScreen.tsx` (one
call, S4) and its test, `packages/domain/` (S8: `analytics.ts`, contract 0.30.0), `package.json` (one script) and
`database.types.ts` (the new RPC), and `docs/evidence/QA-9/rpc-test-inventory.md` (S7; one section for
`analytics_record_v1`, as docs/23 requires). AP-5 added its §1.12 at the same place on `main`: keep both.

**Contract order:** 0.30.0 merges after 0.25.0 (AI-3) and 0.28.0 (AP-5), both now on `main`. Not rebased here.

## Decisions forced (for the tracker decision log)

- Analytics is first-party and pseudonymous, with no third party and no separate consent purpose (PRD 23.3).
- Events are recorded by the server from the command logs; only two screen openings are sent by the phone, never queued.
- Events are not in the personal export (PRD 22.3 lists none) and are deleted at erasure.
- Gym events are recorded under whoever acted; the event never names the member acted on.
- `visit_saved` is one per command that saves a visit.
- An imported history file records no events; neither does the compare screen.

## Traps hit

- `private.personal_entities` needed a new erase value, `cascade`.
- `md5(...)::uuid` is not a well-formed UUID for a strict parser; `private.derived_uuid` is.
- A handler added around a caller can silence the mutation of the handler inside it.
