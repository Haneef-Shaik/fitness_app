# MB-7 checkpoint — attempt 1 · plan/mb-7-account-lifecycle

Base: main 7e524ff4. Replay: `fitlog_mb7_replay`, 588xx (`scripts/backend/replay-account.mjs`). 55321 never touched.

## Plan
1. **Migration `20261215090000_mb7_actors.sql`** — `private.actors` (003 §3.3 deletion graph): backfill, system row,
   insert on profile insert (trigger refuses an erased id), re-point every non-personal FK on `profiles(id)` to
   `private.actors(id)` ON DELETE RESTRICT; `member_active()` also requires `erased_at is null`.
   Erasure mark (`private.erasure_marks`, by txid) lets the revision/consent guards allow DELETE of that account's rows only.
2. **Migration `..0100_mb7_export.sql`** — personal-entity registry `private.personal_entities` (every user-referencing
   table classified exported/excluded with reason); `account_export_request_v1` (job `account.export`, deadline 24 h,
   one active per account); service-role `account_export_build_v1`; `account_export_get_v1`, `account_export_file_v1`
   (48 h link, audited, regeneration). Photos listed by asset id and fetched through `personal-image-url-v1`.
3. **Migration `..0200_mb7_erasure.sql`** — `account_deletion_preview_v1` (consequences), `account_deletion_request_v1`
   (reauth ≤ 5 min via JWT amr, confirm; step 1: deletion_pending, revoke roles, delete sessions, ban; job `account.erase`,
   deadline 30 d), anon `account_deletion_status_v1(request id)`; service-role step RPCs: tombstoned (sets erased_at only
   after register confirm), objects_cleared (checks storage.objects empty for prefix, ≥7,500 s after step 1), purge
   (steps 4–5), auth delete (step 6); failure → job retry + `private.ops_alerts`; `private.restore_purge_tombstoned(entries)`
   for the restore runbook.
4. **Worker** `scripts/backend/account-worker.mjs` (Node, service role) with ports: tombstone register (fake: append-only
   JSONL dir outside the DB, idempotent per actor) and Storage deletion. Real register is R-2/R-3 (not provisioned).
5. **Notifications** — `public.notifications` inbox (kinds allow-list, no missed-workout kind, destination allow-list,
   i18n keys not private content), list/mark read/unread RPCs; export-ready and deletion notices written by the jobs.
   Push faked: generic copy + destination id only. Reminders: preferences gain `workoutReminderDays`/`workoutReminderTime`;
   domain `planWorkoutReminders` + mobile scheduler with a notifier port (fake in tests; expo-notifications not installed).
6. **Public deletion endpoint** — the page signs in with Supabase Auth and calls `account_deletion_request_v1`; status by
   request id via anon RPC. Static page + endpoint test.
7. Suite `verify-account.mjs` (export manifest vs registry vs catalog; erasure lifecycle; pg_dump snapshot → scratch DB →
   tombstone replay → no resurrection; failed append stops before step 3; sign-in between 5 and 6 cannot onboard;
   inbox), contract bump, types regen, gates, reviews, handoff.

## Done (commits on plan/mb-7-account-lifecycle)
- 61a1d7a0 migration 0000 actors + FK re-point; verify-account graph checks (RED in docs/evidence/MB-7/red-account-graph.txt).
  Gym suites + identity re-run on the replay after the re-point: all pass (cleanup noise is pre-existing, as in G17 evidence).
- 5e2f35ad migration 0100 inbox + reminder prefs; verify-inbox (RED in red-inbox.txt). Deletion notice kind dropped later.
- 19788366 migrations 0200 export (registry, gaps, job, bundle) and 0300 erasure (steps, alerts, overdue, restore).
- 1e9ba40f account-worker.mjs (file register fake, Storage API port), seedMember, export checks: verify-account 12/12.
- 91004c87 verify-erasure 9/9 (incl. pg_dump -> scratch DB -> restore_tombstones). Status wrapper is a definer (anon).
- Revision guards are UPDATE-only, so no erasure mark was needed (dropped).
- 32896f83 public deletion page (web/account-deletion) + endpoint tests; verify-erasure 10/10 with the page flow.
- 6ff9c3c3 domain account.ts (reminder planner, read models), preferences reminderDays/reminderTime, contract 0.9.0.
- 4bb4b480 mobile reminder sync behind a notifier port (apps/mobile/src/data/reminders.ts), memoryNotifier fake.
- d73515fc replay suite list (+ gym suites), backend:test (verify-account, verify-inbox; verify-erasure is replay-only),
  database types regenerated from the replay.
- Mutation checks: reminders 10/10 caught (docs/evidence/MB-7/mutation-reminders.txt); SQL guards running
  (scratchpad/mb7/sqlmut.py on r2).

## Next
- Record SQL mutation evidence (docs/evidence/MB-7/mutation-sql-guards.txt).
- Fresh replay verify (`node scripts/backend/replay-account.mjs verify`), pnpm check, node --test scripts/backend/*.test.mjs,
  check-sql-sources, expo export (apps/mobile changed).
- P1-P5/P3b checks, then code-reviewer, security-reviewer, tdd-guide on git diff main...HEAD; fix critical/high.
- Handoff docs/plan/runs/MB-7/handoff.md; advisor; SubagentHandback.
- Replay r2 (scratchpad/r2, fitlog_mb7_replay) is running; stop it before the fresh verify (same project id).
