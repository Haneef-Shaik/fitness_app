# Handoff — MB-7 · Account lifecycle: export, erasure, notifications and support        attempt 1 · plan/mb-7-account-lifecycle · see HEAD in the final message

**Outcome claimed.** A member can request an export, which a worker builds within its 24-hour deadline. The bundle's manifest is checked against the PRD 22.3 entity list and a catalogue sweep. Erasure runs the PRD 22.3 / 003 3.3 order through an external tombstone register. Restoring a pre-erasure snapshot and replaying the register does not bring the user back. The inbox keeps read/unread state with direct destinations. Reminders follow the chosen days, time and opt-out, and no missed-workout reminder or push kind exists. The public deletion page's endpoint is tested. Support was not built (see "Left undone").

**Fakes, said plainly.**
- No push provider or email service is called. A notice writes a capture row to `private.push_outbox` (`provider='capture'`, generic copy key, destination only), and nothing is sent.
- The tombstone register is a local append-only file register (`fileRegister` in `scripts/backend/account-worker.mjs`). The real store is R-2/R-3/R-4 and belongs to PL-5.
- The worker is the Node reference driver in the same file. PL-2's worker-v1 is what deploys.
- Reminders run behind a notifier port with an in-memory fake (`memoryNotifier`). `expo-notifications` is not installed, and was not added.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| An export job produces a complete manifest of every personal entity within 24 hours (a test checks the manifest against the entity list) | yes | **Migration:** `20261215090200_mb7_export.sql`. Its registry `private.personal_entities` classifies every table that refers to an account: export, or exclude with a reason. The job is `account.export`, with a deadline of exactly request + 24 h and up to 5 attempts.<br>**Suite:** `scripts/backend/verify-account.mjs` (13 checks) checks:<ul><li>the manifest's entities equal the registry's exported set;</li><li>each exported entity matches `PRD_EXPORT_LIST`, the PRD 22.3 list mapped to tables, in both directions;</li><li>row counts equal the database;</li><li>the files hold the ids that `seedMember` returned;</li><li>the catalogue sweep `personal_entity_gaps_v1() = []`, plus a rolled-back probe that shows the sweep reports a new table referring to profiles and a renamed owner column;</li><li>checksums, isolation from another member, the exact columns of `account.json` and `identities.json`;</li><li>the 48 h expiry (410) and the file drop;</li><li>deadline `dueBy - requestedAt = 24 h` and `updatedAt <= dueBy`;</li><li>the failure notice and the one-time deadline alert.</li></ul>Result: "account passed, 13 checks" on the fresh replay (Gates). |
| Erasure follows the §22.3 lifecycle; restoring a pre-erasure snapshot into a scratch database and replaying tombstones does not resurrect the user (test) | yes | **Migrations:** `20261215090000_mb7_actors.sql` (the actor key; 25 gym/job actor references re-pointed to `private.actors` with RESTRICT) and `20261215090300_mb7_erasure.sql` (the steps).<br>**Suite:** `scripts/backend/verify-erasure.mjs` (11 checks; replay only). It drives one member with a row in every entity, a photo object, an export, a gym card and a staff role, step by step:<ol><li>revoke: sessions, ban, roles, export cancelled, bundles purged; 10-minute reauth, with 9 min accepted and 11 refused;</li><li>register append confirmed, then `erased_at` is set; an unavailable register stops everything, alerts and retries, even at the attempt cap;</li><li>the 7,500 s wait for upload URLs, then Storage-API deletion; a pass that leaves an object fails the step;</li><li>rows;</li><li>profile; between steps 5 and 6, sign-in and onboarding are refused;</li><li>auth user; then a uuid sweep over every table finds only kept, actor-keyed records.</li></ol>Out-of-order step calls are refused with their own messages. The restore check: `pg_dump` before the request, `pg_restore` into `mb7_restore_scratch`. The snapshot holds the user alive with `erased_at` null. `private.restore_tombstones(<register entries>)` then leaves no profile, auth user, session, meal, asset, object or gym link; it refuses a new profile for the id; and it handles an account that was a gym's last owner in the snapshot (`gymsNeedingOwner`). Result: "erasure passed, 11 checks". |
| The notification inbox keeps read and unread state with direct destinations, reminders follow the selected days, time and opt-out, and no fake "missed workout" push exists (tests) | yes (backend and client logic; the screens are S5's) | **Inbox:** `20261215090100_mb7_inbox_reminders.sql`, tested by `scripts/backend/verify-inbox.mjs` (6 checks):<ul><li>newest first, paging and the unread count;</li><li>mark read, unread and all, with owner scope and revisions;</li><li>isolation and grants;</li><li>kind check `export_ready`/`export_failed` only, and the constraint text has no miss/remind/streak;</li><li>destination check `account/export/<uuid>` or `account/exports`;</li><li>one captured push per notice with generic copy;</li><li>reminder preferences validated by `update_preferences_v1`.</li></ul>**Client:** `packages/domain/src/account.ts`, tested by `account.test.ts` (10 tests): the chosen ISO weekdays and local time; strictly after now; the horizon; opt-out; DST gap and fall-back; reconcile cancels anything not planned, including another kind; `REMINDER_KINDS = ['workout_reminder']`; destinations. `apps/mobile/src/data/reminders.ts` is tested by `__tests__/reminders.test.ts` (4 tests): sync cancels first, is idempotent, opt-out clears, and a failed cancel schedules nothing. |
| The account-deletion request endpoint used by the public web page is tested; QA-5 checks the page in production | yes for the endpoint; the production check is QA-5's, as the card says | **Page:** `web/account-deletion/` (static; strict CSP; `_headers` for framing). It signs in fresh with Supabase Auth, previews, and calls `account_deletion_request_v1` with source `web`; it shows the request ID as the receipt. **Endpoint tests:** (1) `scripts/backend/account-deletion-page.test.mjs` (node, no stack, 7 tests): exactly what the page sends (`p_source: 'web'`, the fresh session's bearer, codes never create an account by phone or email), failure wording, the header file, and the wired page with a fake document (nothing sent until the box is ticked; a retry reuses the operation ID; send-code wording never reveals whether an account exists). (2) `verify-erasure.mjs` "the public web page…" runs the page's own module against the replay: the CORS preflight for the page origin on the token, preview and request paths, a wrong password, sign-in, preview, request (source `web`, profile `deletion_pending`), immediate sign-out and ban, then the erasure finishes. `account_deletion_status_v1` is service-role only (anon and members are refused, tested): the plans/food guards forbid any anon-executable RPC, so a public status check is a PL request. Mutants W1–W5 caught. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC05 (export and deletion deadlines) | replay `fitlog_mb7_replay`, 2026-12-12 | pass for MB-7's part (24 h export deadline, 30-day erasure `dueBy`, overdue alert) | boxes 1 and 2 | no, not the last prover |
| AC30 (M) | replay, 2026-12-12 | pass for MB-7's part (export ≤ 24 h, erasure lifecycle, restore without resurrection) | boxes 1 and 2 | no, not the last prover (PL-5, SC-6, QA-3, QA-4) |
| PD-05 (export and erasure tools) | replay, 2026-12-12 | pass for the tools; deploy, runbooks and alerts are PL's | boxes 1, 2, 4 | no, not the last prover |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` | exit 0 on the reviewed code. It covers coverage ratchet, touched-format, typecheck, lint, all workspace tests and `plan:build --check`. Domain: 248 of 248 tests. Mobile Jest: 162 suites, 3,375 tests; statements 81.09 %, branches 77.17 %, lines 85.22 %. |
| MB-7 suites and regression, fresh replay | `node scripts/backend/replay-account.mjs verify` (= `pnpm backend:test:replay:account`) | exit 0 on the final code: "MB-7 replay: all 26 suites, the contract check and both SQL fixture checks passed on a fresh fitlog_mb7_replay (http://127.0.0.1:58821); the replay was stopped" ([replay-verify.txt](../../../evidence/MB-7/replay-verify.txt)). It includes the plans and food guard suites. Their "no anon-executable RPC" check failed on the run before, against the first, anon-callable status RPC; that was fixed in `232aeafb`. |
| Backend tests needing no stack | `node --test scripts/backend/*.test.mjs`; `node scripts/backend/check-sql-sources.mjs` | 148 of 148 pass; "SQL sources verified: 43 migrations (39 unchanged since main@7e524ff42c3d, 4 new)" |
| Types | `supabase gen types typescript --local --schema public --workdir <replay>` | `apps/mobile/src/data/database.types.ts` regenerated from the replay. It also picks up the MB-6 asset columns that main's file lacked. The mobile typecheck passes. |
| Contract | `pnpm --filter @fitlog/domain contract:snapshot` | 0.9.0, then 0.10.0 (sha256 `8d195840…`). The persisted section is unchanged, so no `private.contracts` migration; `verify-contracts` passes on the replay. |
| Native bundle | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0, "Exported: .expo/export-native" |
| Shared stack | none | 55321 was never started or written. Every database step ran on `fitlog_mb7_replay` (588xx). |

`pnpm backend:test` was **not run against 55321**. MB-7's four migrations are not there, and applying them is the integrator's step. The fresh replay verify stands in for it. It runs every MB-7 suite plus the member, identity and gym suites whose functions or keys MB-7 changes.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G16.api | `private.jobs`, `job_attempts`, `job_complete`, `job_fail`, leases | yes. `private.job_claim` is recreated from `20261210090100_g16_gym_jobs.sql` with exactly three added `and kind not like 'account.%'` clauses (checked by text diff: identical otherwise), so the gym worker never leases, expires or deadline-fails an account job. |
| MB-1 | `private.member_active()`, `update_preferences` (latest in `20261203090000_mb1_identity_hardening.sql`), onboarding | yes. `member_active` gains only the `erased_at` clause; `update_preferences` gains only the `reminderDays`/`reminderTime` keys (code-reviewer confirmed it is otherwise byte-identical). |
| MB-6 | Photo assets in `personal-images/<uid>/<assetId>`; the upload-URL lifetime 7,500 s | yes. Step 3 waits `objects_after = revoked_at + 7,500 s` (a table check), then deletes through the Storage API. |
| G17.api | Gym records keep actor ids; `gym_members.linked_user_id` is SET NULL on profile delete | yes. The re-point keeps both SET NULL references on profiles, and every gym suite passes on the replay. |

## Mutation checks
- **SQL guards:** 32 mutants are recorded in [mutation-sql-guards.txt](../../../evidence/MB-7/mutation-sql-guards.txt), with the script that ran them. Each one is applied to the live function or constraint on the replay, the named suite runs, and the original is restored (`restored: yes`). Every mutant is graded by the check that failed first, not by exit code.
  - E1 now fails on `/Transfer ownership of your gym/`, the request's own guard and not the gym trigger.
  - E4 and E8 fail first in "steps called out of order are refused…".
  - E5 fails first in "the tombstone is appended and confirmed before erased_at is set; objects wait for upload URLs to die", where the early-objects probe is.
  - E6 fails first in "steps 3 to 5 empty the prefix…" (the stuck-Storage pass).
  - G3 fails first in "a failed tombstone append stops erasure…, alerts, and retries", which sets the attempt cap.
- **Reminders (domain and mobile):** 10 of 10 caught: [mutation-reminders.txt](../../../evidence/MB-7/mutation-reminders.txt).
- **Page:** dropping `create_user: false` from the phone branch fails `account-deletion-page.test.mjs`. The tick-box guard is covered by the DOM-stub test. Both are in the SQL file's appendix.


## Review findings left open
All critical and high findings were fixed in `7c04b246` and the commits after it. Those were:
- the gym claim taking account jobs;
- an erasure ending failed after 10 attempts;
- the restore failing on a former sole owner;
- false-CAUGHT mutants;
- untested sweep, secret columns and export cancellation;
- the phone code creating accounts.

Left open:
- process · The fix commits `7c04b246` to `232aeafb` were not re-reviewed by the three sub-agents. The gates cover them: a fresh replay of 26 suites, `pnpm check` and the mutants. Two fixes widen the surface: the recreated `private.job_claim` (diffed: only three added clauses) and the new `private.account_job_operations` table (RLS on, no grants, purged at erasure). The status grant was narrowed.
- medium · `supabase/migrations/20261215090200_mb7_export.sql` account_job_claim · A lease-expired export on its last attempt ends failed without an `export_failed` notice or alert (L1). The overdue alert still fires at 24 h.
- low · `20261215090300_mb7_erasure.sql` restore_tombstones · An in-flight erasure restored from a snapshot is purged, but its `account_erasures` row never reaches `completed_at` (L2). The PL-5 runbook should close it.
- low · `20261215090100_mb7_inbox_reminders.sql:70` · Paging uses `created_at` only, so notices that tie at a page boundary can be skipped (L8).
- low · `packages/domain/src/account.ts` reconcileReminders · It cancels any scheduled item of another kind. The device adapter must list only workout reminders, or it would cancel the rest timer (L9). This is a request to S5.
- low · `20261215090300_mb7_erasure.sql` sole_owner_gyms · Two co-owners requesting deletion in the same instant could both pass the check. The last-owner trigger still runs per row; there is no cross-account lock.
- low · `web/account-deletion/index.html` · `connect-src https:` is broad. PL can pin it to the API origin at deploy.
- low · `account_export_get` · It returns the manifest without writing a download audit row. File reads are audited.
- low · `account-worker.mjs` deletePrefix · Handles a flat prefix only; today's layout is flat.
- low · `account_job_failed_v1` · Also accepts `account.erase` (no alert on that path; the worker uses `account_erasure_failed_v1`).
- low · test isolation · `untrackedMember` accounts are not cleaned up when a check fails mid-run (fresh replays are used).
- security · OTP send on the public page has only GoTrue's project rate limit. Captcha or an edge limit is a PL request.

## Left undone, and why
- **Support (the card's outcome, "can reach support"):** there is no Done-when box for it, and nothing was built. A support contact path needs the support channel and its staffing (PL-9 / owner). It is listed under "Found for other goals".
- **Screens** (inbox, export, deletion, reminder settings) are S5/SC-6 work. This goal ships the RPCs, the domain read models and the reminder sync they call.

## Found for other goals
- PL-2: run the account worker (`account_job_claim_v1` and the step RPCs) as part of worker-v1; deploy the tombstone register (R-2/R-3/R-4).
- PL-5: the restore runbook calls `private.restore_tombstones(<register entries>, <drop object rows>)` as postgres, then `private.restore_check`, before clients connect. Close in-flight erasure rows (L2).
- PL / QA-5 (also: a public deletion-status check, if wanted, through a server-side function with the service role, since no RPC may be anon-executable):
  - host `web/account-deletion/` with `_headers` (or the equivalent headers);
  - fill `__FITLOG_API_URL__` and `__FITLOG_PUBLISHABLE_KEY__`;
  - allow the page origin in CORS;
  - put captcha or a rate limit on `/auth/v1/otp`;
  - QA-5 checks it in production.
- S5/SC-6: inbox, export and deletion screens; reminder settings; a device notifier adapter that lists only workout reminders; call `syncWorkoutReminders` after preference and time-zone changes.
- Support goal (PL-9 or owner): a support contact path.

## Requests for other lanes' files
- S7: add the new RPCs to the RPC test inventory if it lists them:
  - `notifications_v1`, `notification_mark_v1`, `notifications_mark_all_read_v1`;
  - `account_export_*`, `account_exports_v1`;
  - `account_deletion_*`;
  - the service-role `account_*` worker RPCs;
  - `personal_entity_gaps_v1`.
- `package.json` (shared): `backend:test` gains `verify-inbox.mjs`; `backend:test:replay:account` is new. `verify-account` and `verify-erasure` are replay-only and refuse 55321.

## Decisions forced (for the tracker decision log)
- The export bundle is held in a private table (`private.account_exports`, JSON per entity) rather than the `exports` bucket and a download function. It expires after 48 h, and its files are dropped at the next claim or when a newer bundle is built; the manifest is kept for the audit.
- Gym records are not in the personal export; they are the gym's records (PRD 22.3). They keep the actor id after erasure.
- Consent events leave with the profile (the existing guarded cascade), per 003 3.3 as frozen. R-4 stays open.
- The erasure wait before deleting objects is 7,500 s, the MB-6 upload-URL lifetime.
- An erasure is never terminally failed: it retries with backoff (at most an hour) and alerts on every failure, plus `deadline_missed` at 30 days.
- `account_deletion_status_v1` is service-role only (an invoker wrapper). The first version was anon-callable, which broke the plans/food guards' "no RPC executable by anon" invariant on the replay run; the page now shows the request ID as its receipt, and a public status check is a PL request (a server-side function with the service role).
- The export-failed notice opens the export list (`account/exports`); contract 0.10.0.
- No `deletion_scheduled` notice kind: the account is signed out at once, so no one could read it; the page shows the request ID.

## Traps hit
- `docs/evidence/MB-7/red-account-graph.txt` lists a fifth check ("personal append-only rows still refuse DELETE") that the committed test never had. It was dropped before commit because the revision guards are UPDATE-only.
- The export and erasure migrations (`19788366`) were written before their suites. The mutation checks stand in for RED there.
- `supabase migration up` once hung after applying. Iterate with `psql`, or build a fresh replay.
- `storage.objects` refuses SQL deletes unless `storage.allow_delete_query` is set. Erasure uses the Storage API; only the restore path sets the flag.
- A mutation run on a reused replay produced false CAUGHTs through a global job count. The suites now count only their own jobs, and the mutants were re-run and graded by failing check.

### Shared stack
**Integrator:**
1. Apply `20261215090000`, `20261215090100`, `20261215090200` and `20261215090300` with `supabase migration up --local`.
2. Run `pnpm backend:test`; it now includes `verify-inbox.mjs`.
3. Run `pnpm backend:test:replay:account` for the replay-only suites.

55321 was never started or written by this goal.
