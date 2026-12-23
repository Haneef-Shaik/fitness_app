# Handoff: PL-9 · Monitoring, alerts, feature flags and the runbook        attempt 1 · plan/pl-9-monitoring-flags-runbook · code head `17c85b0b` (this handoff is committed on top)

**Outcome claimed.** The alert rules, three server-side feature flags, redacted correlated function logs and the runbook are
built and tested on a disposable local project; nothing is live, and delivery to a person is OW-19.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| Alerts for the §23.2 signals are defined as checked-in rules, each with a threshold and a route, and one is seen to fire into a local test sink (`docs/evidence/PL-9/`); wiring them to a live monitoring service is OW-19. The signals: errors, latency, outbox age, job failures, AI cost, webhook lag, receipt numbering, deletion and export deadlines, and backup success | yes | [alert-rules.json](../../../operations/alert-rules.json) (22 rules); `scripts/backend/ops-alerts.test.mjs` ("every signal the card names has a rule", threshold and route checks); fired: [drill transcript](../../../evidence/PL-9/drill-provider-outage.txt), line `sink received /page {"id":"ai-failures",...}`; each database signal has a seeded fault in `scripts/backend/verify-ops.mjs` |
| Feature flags disable AI, messaging and the gym layer while workout logging keeps working (tested) | yes | `verify-ops.mjs` on the replay: `PL-9 ops passed, 16 checks`. It includes a workout started, logged, finished and read with all three off and again with the flags table renamed away |
| `docs/operations/RUNBOOK.md` covers provider outage, tenant leak, billing mismatch, failed deletion, backup restore and incident or breach, and one is exercised as a drill | yes | [RUNBOOK.md](../../../operations/RUNBOOK.md); provider outage drilled by `drill-provider-outage.mjs` (`PL-9 drill passed, 5 checks`), transcript above |
| Logs are redacted and correlated by request and operation ID (a test asserts no phone, meal text or token appears in a log line) | yes | `scripts/backend/function-logs.test.mjs` (all five functions go through `_shared/log.ts`; a phone, meal text, JWT and push token appear in no line). Request ID is on every line; operation ID on `ai.job` lines, and on request lines only when a caller sends `x-operation-id`, which the app does not yet |

What the first box does **not** give: `api-error-rate` and `api-latency-p95` read Edge Function log lines only (not the
database API), and `writes-rejected` has no producer until platform logs exist, so it reports `no_data`.

## Acceptance evidence

PL-9 is not the last prover of any of its ledger rows, so no row was edited.

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC32 (flags part) | disposable replay, 24 Dec 2026 | workout logging works with AI, messaging and gym off | `verify-ops.mjs` | no |
| NF-05 | local, 24 Dec 2026 | rule only; no latency measurement claimed | `alert-rules.json` | no |
| NF-06 | local, 24 Dec 2026 | alert and runbook only; no availability measurement claimed | `alert-rules.json` | no |
| PD-05 | disposable replay, 24 Dec 2026 | logs carry no phone, meal text or token; signals are counts and ages | `function-logs.test.mjs`, `verify-ops.mjs` | no |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| check | `pnpm check` | exit 0; coverage ratchet and touched format verified; mobile `6654 passed, 6654 total`; node `pass 475, fail 0` |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0 |
| script tests | `node --test scripts/ci/*.test.mjs scripts/backend/*.test.mjs scripts/staging/*.test.mjs` | `tests 580, pass 580, fail 0` |
| SQL sources, auth config | `node scripts/backend/check-sql-sources.mjs`, `check-auth-config.mjs` | both passed |
| database suites | `node scripts/backend/<suite>.mjs <replay> <url>` for each `verify-*` suite, one by one on a fresh replay. **Not run:** `verify.mjs` (in `backend:test`, but fixed to the shared stack), and, outside `backend:test`, `verify-ai-replay`, `verify-catalogue`, `verify-catalogue-guards`, `verify-identity-providers`, `verify-worker-crash` | all that ran passed except `verify-push` (its list of functions that read the push tables did not include `private.ops_signals`, which reads only the queue's age); the list was updated and `push passed, 13 checks` |
| contract and fixtures | `verifyContracts`, `verifyFixtures`, `verifyBodyFixtures` against the replay | passed |
| SQL lint | `scripts/ci/backend-ci.mjs lint` and `supabase db lint --schema gate` on the replay | no warning or error |
| replay command | `node scripts/backend/replay-pl9.mjs verify` | `all 9 suites, the SQL lint and the contract check passed on a fresh fitlog_pl9_replay`; replay stopped |

`pnpm backend:test` was **not** run as one command: it targets the shared stack, which does not have this migration and was
not to be changed. Its `verify-*` suites ran one by one on a fresh replay instead, except `verify.mjs`, which only the shared
stack can run and **is still to be run** once the migration is there (this migration puts a hook in front of every API
request). `pnpm check` ran at `ce6cb510`; the later commits touch scripts, evidence and docs, and the script tests and the
format check were run again after them.

With `gym` off, the calls left open read past the new row policy: every function under them that reads a public gym table is,
or is called by, a `security definer` function (checked statically over the migrations, including account deletion).

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| PL-2 (Done) | staging exists | not used: no cloud service was called or changed |
| AI-3 | a refused reservation becomes `503 AI_UNAVAILABLE` with nothing written | yes (`verify-ops.mjs`) |
| MB-7 | the personal-entity sweep reads any `_by` column as an account | yes; it caught `changed_by`, renamed to `operator_label` |

## Mutation checks

- Database guards, on the replay (`scripts/backend/mutate-pl9.mjs`): 19 of 19 caught.
  [Output](../../../evidence/PL-9/mutation-database.txt).
- Database-free guards, on a throwaway copy (`scripts/backend/mutate-pl9-units.mjs`): 28 of 28 caught.
  [Output](../../../evidence/PL-9/mutation-units.txt).

## Reviews

`code-reviewer`, `security-reviewer` and `tdd-guide` ran on the diff. No critical findings. Fixed:

- High: with `gym` off, gym rows could still be read by embedding them through `/profiles` (reproduced on the replay). Now a
  restrictive policy on all 19 public gym tables closes it. Percent-encoded paths were probed and were already refused.
- High: the runbook, the migration and the test said a gym could be handed over while `gym` is off. It cannot; the claims are
  corrected (see Decisions).
- High (tests): eight database signals, erasure deadlines, healthy receipt series, the three gym sweeps and the worker's log
  wiring had no test that could fail. All have one now.
- Medium: a replaced failed export paged for ever; a flag held work tripped queue alerts; logs with no request lines read as
  healthy; rule windows were ignored; missing indexes; refusal codes were not logged; runbook claims about logs.
- Low: phone formats written with 91, 0 or a space escaped the error-report scrubber; a hung sink had no timeout.

## Review findings left open

| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| medium | `GymPermissionsScreen.tsx`, `JoinGymFlow` | With `gym` off the app's gym screens cannot load, so leave, stop messages and withdraw are reachable only at the API | needs app screens and EN+HI copy (other lanes); runbook says so |
| medium | `_shared/ai/worker.ts` | A job whose `finish` throws writes no `ai.job` line (the request line still does) | pre-existing control flow; small follow-up |
| medium | app | No client sends `x-operation-id` or `x-request-id` | app change |
| low | `message_claim`, `push_claim_v1` | A send in flight when `messaging` goes off is marked held or retried only once sending resumes | runbook says so |
| low | `verify-ops.mjs` | Not tested: a call already in flight keeping its successful result with AI off; flag-reason length boundaries; an unknown heartbeat name; `restore_drill` not silencing `backup-stale`; most thresholds not pinned to their value | minor |
| low | `gym_lifecycle_command_v1` | While `gym` is off it still accepts `export.request` and `erasure.request`, not only close | the hook sees the route, not the command kind |
| low | `private.ops_signals` | A failed export the member never requests again keeps `deadline-missed` firing; there is no way to acknowledge it | needs an operator action; follow-up |
| low | `ops-alerts.test.mjs` | The runbook test checks that the sections exist, not what they say | prose |
| low | CI | The drill is not run by CI (only by `replay-pl9.mjs verify` and by hand) | it is a drill |
| low | `verify-ops.mjs` | On the shared local stack it runs only its 2 read-only checks of 16; the rest need a replay or CI | the flags are global |
| low | commit history | `verify-ops.mjs` was committed together with its migration; its red run (all checks failing without it) is not kept as evidence | history is not rewritten; the mutation checks show the tests can fail |
| low | `ai-check-v1` | While AI is off it answers `LEDGER_UNAVAILABLE`, not `AI_UNAVAILABLE`; it makes no call | cosmetic |
| low | `ops-alerts.mjs` | Every run re-sends what is still firing; a sink URL given as an argument shows in the process list | OW-19 wires the real service |

## Left undone, and why

- Delivery to a person, the backup heartbeat job and platform-log signals: OW-19 (no production project, no new account).
- Contract version 0.32.0 was not used: no contract schema changed. `database.types.ts` was regenerated (four new RPCs).

## Found for other goals

- OW-19: schedule the evaluator, dedupe repeats, read API errors, latency and rejected writes from platform logs, report
  `backup` through `ops_heartbeat_v1`, pass sink secrets by environment.
- PL-5: the measured point-in-time restore drill; `restore_drill` heartbeat.
- G15.api: there is no entitlement webhook for `webhook-lag` to watch for store subscriptions.
- Architecture 003 §3.11 names a public `health-v1` endpoint. No Done-when box asks for it and it is not built.

## Requests for other lanes' files

- App (gym screens): a "gym features are switched off" state for `503` with hint `FEATURE_DISABLED`, EN and HI, that still
  offers leave, stop messages and withdraw.
- App: send `x-operation-id` on function calls.

Files outside this lane that the diff touches: `package.json` (one script, one step in `backend:test`),
`apps/mobile/src/data/database.types.ts` (generated), `apps/mobile/src/lib/monitoring.ts` and its test (redaction), two gym
outbox tests (added cases only), `docs/evidence/QA-9/rpc-test-inventory.md`, and the target constant in
`mutate-ai1.mjs`, `mutate-ai3.mjs`, `mutate-g18.mjs`, `mutate-g20.mjs` (the bodies they mutate moved to `*_open`; those
scripts were not re-run).

## Decisions forced (for the tracker decision log)

1. AI off answers `503` with hint `AI_UNAVAILABLE` (the app already has copy for it), not `FEATURE_DISABLED` as 003 §3.11
   words it. Gym off answers `FEATURE_DISABLED`.
2. The `messaging` flag covers pushes as well as gym messages.
3. With `gym` off, these stay open: leave, stop messages, withdraw a join request, the gym lifecycle call (close), the
   offboard and deletion previews, and the member's list of accepted programmes. Handing a gym to another owner and
   downloading its export wait: a sole owner who wants to delete their account waits or closes the gym.
4. Queued gym messages are not expired by the switch.

## Traps hit

- `private.personal_entity_gaps` treats any `*_by` column as an account.
- A PostgREST pre-request hook sees only the path: it cannot stop embedded reads. Do not rely on it alone.
- One mutant closes the flag call itself, so the gym flag stayed off and later mutants looked like survivors. The runner now
  switches every flag on before and after each case.
- The first red run of `verify-ops.mjs` ignored its arguments and ran against the shared stack. Only the read-only checks
  ran; their transaction failed on the missing table and the synthetic account was removed. Nothing on that stack changed.
- A cleanup command with `rm` on a variable path was refused by the harness; it was not worked around, and the run script
  uses new directories instead.

## For the integrator

- Apply `20270109090000_pl9_flags_signals.sql` to the shared stack before `pnpm backend:test` there, and check
  `verify.mjs` in that run (not run on this branch). The migration sets
  `pgrst.db_pre_request` on `authenticator` (one hook per project) and reloads PostgREST; a hosted deploy must carry it.
- `private.ai_spend_reserve`, `ai_dispatch`, `ai_finish`, `ai_claim` and `message_claim` are now flag checks around
  `*_open`; `public.push_claim_v1` is redefined. A later migration that replaces one of those five names would drop its check.
- A goal merged alongside this one that adds a client-readable gym table needs the `pl9_gym_layer` policy, and a new
  client RPC that reads gym data needs a `gym_`, `my_gym_` or `freeze_` name; `verify-ops.mjs` fails otherwise.
