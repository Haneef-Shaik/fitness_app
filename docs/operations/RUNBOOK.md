# FitLog operations runbook

What to do when an alert fires or something goes wrong (PRD 22, 23.2). One person runs FitLog, so "on call" means the owner.

**Not live yet.** There is no production project. The alert rules, the signals and the log format exist; nothing delivers
an alert to a person until OW-19 wires a monitoring service. The hosted backup job, the point-in-time restore drill (PL-5)
and the real tombstone register store are not set up. Each section says where this matters.

Never paste a service-role key, a member's data or a token into a ticket, chat or commit. Run SQL in the SQL editor of the
affected project, after checking the project name. Never run a command from this page against production to "try it".

## First five minutes

1. Note the time, the alert and what a member would see.
2. If members or gyms can be harmed by continuing (wrong data shown, money wrong, runaway cost), switch the part off:
   [Feature flags](#feature-flags). Workout logging keeps working.
3. Read the signals: `select public.ops_signals_v1();` (counts and ages only, no member data).
4. Read the function logs for the time. Each line is JSON with `fn`, `status`, `code` and `requestId`; no line holds a
   phone number, meal text or token. Follow one request by its `requestId` (the `x-request-id` response header). AI job
   lines (`event: ai.job`) also carry the member action's `operationId`; request lines carry one only when the caller
   sends `x-operation-id`, which the app does not yet.
5. Go to the section the alert names.

## Feature flags

| Flag | Off stops | Keeps working |
|------|-----------|---------------|
| `ai` | New food analyses and AI retries (`503 AI_UNAVAILABLE`); the operator AI check makes no call. A queued analysis ends as failed with its money and allowance given back. | Workouts, manual food, confirming a result already there, deleting photos |
| `messaging` | Sending gym messages and pushes. They stay queued. | The in-app inbox, sign-in emails |
| `gym` | Every gym screen and call for members and staff (`503 FEATURE_DISABLED`), gym jobs, sweeps and gym messages | Workouts, food, body, the member's own export and account deletion; at the API, leaving a gym, stopping its messages and closing a gym |

```sql
select public.feature_flags_v1();
select public.feature_flag_set_v1('ai', false, 'provider outage, incident 3', 'your name');
select public.feature_flag_set_v1('ai', true, 'provider recovered, incident 3', 'your name');
```

What `gym` off also means, until the app has a screen for it:

- The app's gym screens cannot load, so the buttons to leave a gym or stop its messages are not reachable there. If a
  member asks, that waits for the flag or is done for them.
- A gym cannot be handed to another owner and its export cannot be downloaded. A sole owner who wants to delete their
  account waits for the flag, or closes the gym (which cannot be undone).

While a flag is off, the work it holds is not counted as late by the queue-age signals. Every change is kept in
`private.feature_flag_changes`. Turning a flag on again:

- `messaging`: queued pushes older than a day expire instead of being sent. A scheduled renewal reminder past its window
  is suppressed; other queued **gym messages do not expire** and there is no call to cancel one. Look before switching on:
  `select purpose, count(*), min(created_at) from private.message_dispatches where status='queued' group by 1;`
- A send that was in flight when the flag went off is only marked held or retried once sending resumes.
- `gym`: phones send the payments and visits they queued while it was off.

Sign-in, logging, sync, the food diary and account export and deletion have no switch.

## Provider outage

Alerts: `api-error-rate`, `ai-failures`, `ai-duration`.

1. Find which provider: the function log `code` (`PROVIDER_UNAVAILABLE` on `ai.job` lines, `PUSH_NOT_CONFIGURED` on a
   `push-dispatch-v1` request line), and the provider's and Supabase's status pages.
2. AI provider: `ai` off. Members keep manual food entry. Failed analyses already gave back their allowance.
3. Message or push provider: `messaging` off. Do not resend by hand: a held message is reconciled by its key
   ([Messaging](#messaging)).
4. Supabase itself: nothing to switch. Phones keep logging locally and sync when it returns; say so to gyms.
5. Recovered: switch the flag on, then run `ai-check-v1` with a built-in sample (service role; it is refused while the
   flag is off). If it fails, switch off again. Watch `ai.failed_1h` for an hour.

Drill: `node scripts/backend/drill-provider-outage.mjs` on a disposable replay (see [Drills](#drills)).

## Slow API

Alert: `api-latency-p95`. It and `api-error-rate` read the Edge Functions' log lines only; errors and latency of the
database API (most of the app's traffic) are seen in the Supabase dashboard until OW-19. Check the database dashboard for long queries and locks, and whether a deploy or a migration
just ran. The budget leaves out AI calls and file transfer.

## Sync and writes

Alerts: `outbox-age`, `writes-rejected`.

- A high lag with normal requests usually means members were offline; it is not a fault by itself. It becomes one when it
  comes with errors.
- Rejected writes: look for one `code` in the API logs. A release that sends a shape the server refuses needs a fix or a
  rollback of the app. Queued work stays on the phones: never ask a member to reinstall or sign out, which would lose it.

## Jobs and queues

Alerts: `job-failures`, `job-queue-age`, `ai-stuck`.

1. `select kind, status, last_error_code, count(*) from private.jobs where updated_at > now() - interval '1 day' group by 1,2,3 order by 4 desc;`
2. A job due but not taken: the worker or its scheduler is down. Check the function is deployed and the two Vault secrets
   `ai_worker_url` and `ai_worker_key` exist (`node scripts/staging/deletion-setup.mjs status --env-file .env.ops`; run `wake`
   again after the service-role key is rotated). For AI, check the `ai-food-tick` cron job is running.
3. A lost lease returns to the queue by itself. A `needs_attention` gym job means its requester lost the role: an owner
   requests it again.

## AI cost

Alerts: `ai-spend-day`, `ai-spend-month`.

`select public.ai_spend_summary_v1();`. The cap stops calls by itself. If spend is not explained by real use, `ai` off,
then lower the cap (`public.ai_spend_cap_set_v1`) and look for one account with many analyses.

## Messaging

Alerts: `message-held`, `message-queue-age`, `message-cost`, `push-queue-age`.

- Held: ask the provider about the idempotency key and record the answer with `public.message_reconcile_v1`. Never set it
  back to queued by hand.
- Cost: `messaging` off, then find the gym and purpose in `private.message_dispatches`.
- Push queue: the database calls `push-dispatch-v1` when a push is queued and each minute while one is due (cron `push-tick`), with
  the Vault secrets of `worker-v1`. Check those, then the function's push settings ([PUSH-MESSAGES.md](PUSH-MESSAGES.md)).

## Billing mismatch

Alerts: `receipt-gaps`, `webhook-lag`; also a gym or member saying a balance or receipt is wrong.

1. Money records are append-only. **Never update or delete a charge, payment, receipt or counter.** A wrong entry is fixed
   with a correction group by the gym's owner or manager, which keeps both entries.
2. Receipt gap: find the series with
   `select gym_id, year, kind, last from public.gym_receipt_counters c where last <> (select count(*) from public.gym_receipts r where r.gym_id=c.gym_id and r.kind=c.kind and r.number like '%/'||c.year||'/%');`
   Compare the receipts with `public.gym_audit` for that gym. A missing number with no audit entry is treated as
   [Incident or breach](#incident-or-breach).
3. Balance disputed: export the gym's ledger (owner), and check principal events and allocations for the member.
4. Webhook lag: provider events are applied once each, in any order; a late event needs no replay by hand.
5. Store subscriptions: there is no entitlement webhook yet (G15.api).

## Tenant leak

Anyone sees another gym's or another member's data.

1. Gym data: `gym` off now. It closes the gym routes and hides every gym table from members and staff, embedded reads
   included. The exit calls (leave, stop messages, withdraw, close) and the training screens' own list of accepted gym
   programmes stay open; if the leak is in one of those, revoke it too. Personal data: there is no flag; take the
   affected route or function down (undeploy the function, or `revoke execute` on the RPC) before investigating.
2. Keep evidence: the reporter's screenshots, request IDs, the time window, the deployed migration head.
3. Find the rule that failed (a policy, a definer function or a storage path). Fix it with a new migration and a test
   that fails without it.
4. Work out who saw what, from API logs and `public.gym_audit`.
5. Continue with [Incident or breach](#incident-or-breach). Switch the flag on only after the test passes on the fix.

## Failed deletion

Alerts: `deadline-missed`, `deadline-near`, `lifecycle-alerts`. An export is due within 24 hours; an erasure by the date
the member was shown.

1. `select public.account_lifecycle_overdue_v1();` lists late jobs by ID.
2. `select kind, job_id, error_code, created_at from private.ops_alerts order by created_at desc limit 20;`
3. Erasure progress: `public.account_erasure_status_v1` for that account. Each step is recorded and safe to repeat:
   run the account worker again; do not delete rows by hand.
4. The tombstone step failing means the register is unreachable. Nothing is purged until it confirms, on purpose. The
   real register is not provisioned yet: [DELETION-REGISTER.md](DELETION-REGISTER.md) has the steps.
5. A deadline that will be missed: tell the member, record why, and treat a legal deadline as an incident.

## Backup restore

Alert: `backup-stale`. Nothing reports `backup` until the hosted backup job exists, so this alert fires until OW-19 wires
it. After each successful backup the job calls `public.ops_heartbeat_v1('backup')`.

Targets: lose at most 15 minutes of data, serve again within 4 hours (PRD 23.1). The measured drill is PL-5.

1. Decide the point in time, just before the damage. Turn every flag off on the damaged project.
2. Restore into a **new, isolated** project. No client or worker points at it yet.
3. Replay erasures before anyone connects, as `postgres`:
   `select private.restore_tombstones('<register entries as JSON>'::jsonb, false);` then delete the listed accounts'
   objects through the Storage API, and require `select private.restore_check('<entries>'::jsonb);` to answer `[]`.
4. Check: migration head, row counts against the last known, receipt gaps (`ops_signals_v1`), a sign-in and a workout.
5. Storage objects are not in a database backup: check photos separately.
6. Switch clients to the restored project, then flags on. Call `public.ops_heartbeat_v1('restore_drill')` after a drill.

## Incident or breach

A security event, personal data exposed or lost, or a key in the wrong hands.

1. Contain: flags off as needed; rotate the service-role key, secret keys, provider keys and the database password in the
   dashboards; end sessions (`auth.sessions`) if tokens may be taken.
2. Record from the start: times, what was seen, what was done, who decided. Keep logs before they age out.
3. Scope: which members and gyms, which data, from when to when.
4. Notify as the law requires (DPDP Act: the Data Protection Board and affected members; CERT-In: within 6 hours of
   noticing a reportable cyber incident). Confirm the current rules and wording with counsel; do not guess them in the
   moment.
5. Fix, test, release. Within a week write what happened, why, and the check that now stops it.

## Drills

`node scripts/backend/replay-pl9.mjs verify` builds a disposable local project, runs the flag and signal suites and the
provider outage drill on it, and removes it. The drill breaks a fake AI provider, lets the real signals cross a rule,
posts the alert to a local sink, switches AI off as above, logs a workout, and switches back. Its transcript is in
`docs/evidence/PL-9/`. Never run a drill that switches flags on a shared or hosted project.

## Checking alerts by hand

```bash
node scripts/backend/ops-sink.mjs 8799
node scripts/backend/ops-alerts.mjs --local --page http://127.0.0.1:8799/page --ticket http://127.0.0.1:8799/ticket
```

Thresholds and routes are in [`alert-rules.json`](alert-rules.json). `page` means act within 15 minutes; `ticket` means
the next working day. A signal that is missing is reported as `no_data`. `--logs <file>` reads saved function log lines, each rule over its
own window ending now. A database signal of `null` means there was nothing to measure, and is quiet (except backup).
