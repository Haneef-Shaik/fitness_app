# Handoff — MB-2 · Exercises, programmes, schedule and occurrences        attempt 1 · plan/mb-2-training-backend · 83aeb9e

**Outcome claimed.** The training backend is in place and proved on a disposable replay of main plus MB-2: versioned custom exercises and programme, day and prescription commands with base revisions, a rolling schedule with AC38 occurrence rules, append-only programme history so AC15 holds, RLS and grant guards with cross-user and staff tests, and contract 0.3.0 published. **It was not applied to the shared 55321 stack** (see "Shared stack" below).

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| Custom exercise versions and programme, day and prescription create/edit/order/archive with base revisions pass integration tests, and archived items stay findable. | yes | `node scripts/backend/verify-plans.mjs <replay> http://127.0.0.1:56521` → `plans passed, 36 checks`. Titles: "a custom exercise is created as version 1…", "an edit creates the next version…", "a stale base revision on an exercise edit conflicts…", "every programme command refuses a stale base revision…", "a base revision ahead of the programme is refused…", "a day is added, edited and ordered…", "archived exercises are not offered by default but stay findable and readable", "archiving keeps the programme findable, blocks edits, and restoring makes it editable…". Fresh replay: [fresh-replay-verify.txt](../../../evidence/MB-2/fresh-replay-verify.txt) (`all 4 suites passed on a fresh fitlog_mb2_replay`). |
| AC38 fixtures pass: missed Monday vs Tuesday vs unscheduled, completion up to 7 days late, one session per occurrence, deletion resets the occurrence. | yes | One fixture, `packages/domain/fixtures/ac38-occurrences.v1.json` (11 scenarios), run in TypeScript (`pnpm --filter @fitlog/domain test` → `ac38.test.ts`, 13 tests, also green with the clock shifted to 01:30 IST) and against the real commands (`verify-schedule.mjs` → `schedule passed, 26 checks`, "AC38 fixture: <scenario>" for each). Mutations that break the window, the future-start guard, the cancelled guard and the unique index each fail a named check ([mutations.md](../../../evidence/MB-2/mutations.md)). |
| AC15, training part: editing or archiving after a completed session leaves its snapshot unchanged (test). | yes | `verify-snapshots.mjs` → `snapshots passed, 6 checks`; "AC15 training part: editing and archiving exercises, prescriptions, days and programmes leaves the completed session unchanged" and "delete and restore of the old session still work after its exercise and programme changed". A completed session stores its own instance snapshot, so no command touches it; the programme-history trigger mutation fails "AC15 training part". |
| Every table has RLS with cross-user tests, and the contract is published (SP3). | yes | `verify-plans-guards.mjs` → `plans guards: 9 groups of checks passed in SQL` (RLS on every public table, anon grants, no TRUNCATE/DELETE for members, owner-only SELECT policies with no OR/gym/staff/consent branch, definer search_path, guard triggers enabled). Cross-user and gym-staff (owner, manager, front desk of a gym the member is linked to) tests in `verify-plans.mjs` ("another member and an anonymous caller read none of the plan tables", "gym staff … read none of the plan tables or exercises", including schedule_v1, occurrence_options_v1, search_exercises_v1, sessions, sets, revisions and a staff write). Contract: `packages/domain/contracts/0.3.0.json` + `manifest.json`, `CONTRACT_VERSION` 0.3.0, `verify-contracts` → `private.contracts matches the persisted section of contract 0.3.0`. |

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC01 (planned Chest day saved in order and started from its prescriptions) | replay `fitlog_mb2_replay`, 2026-12-05 | pass for MB-2's part | `verify-snapshots.mjs`: "AC01 planned…" and "AC01 logged, finished and reloaded…" | no, MB-2 is not the last prover |
| AC15 (training part) | replay, 2026-12-05 | pass | box 3 above | no, MB-2 is not the last prover |
| AC38 | replay and TypeScript, 2026-12-05 | pass | box 2 above | no, MB-2 is not the last prover |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` (after the types regeneration) | exit 0; domain 78 tests, coverage 96.3 / 88.8 / 93.8 against floors 91.42 / 87.22 / 90.59 (no threshold lowered); touched-format verified; plan build matches. [pnpm-check.txt](../../../evidence/MB-2/pnpm-check.txt) |
| MB-2 suites, fresh replay | `node scripts/backend/replay-plans.mjs verify` | exit 0: plans 36, schedule 26, snapshots 6, guards 9 groups; replay stopped. [fresh-replay-verify.txt](../../../evidence/MB-2/fresh-replay-verify.txt) |
| Backend regression on a replay of main + MB-2 | the `backend:test` chain, each script pointed at the replay (the old suites `verify`, `verify-gym`, `verify-freezes`, `verify-freeze-projection` hard-code 55321, so they ran from scratch copies with only the URL and `--workdir` changed) | all pass: `node --test scripts/backend/*.test.mjs` 67/67; `verify` (member core), `verify-gym`, both freeze suites, `verify-fixtures` (training.v1: 16 set + 2 session vectors), `verify-identity` 37, `verify-auth-email` 10, `verify-onboarding` 29, `verify-ac16`, `verify-identity-guards` 47, and the four MB-2 suites. [backend-regression-replay.txt](../../../evidence/MB-2/backend-regression-replay.txt) (its one `verify-fixtures failed` block is the unmodified script reading the shared stack; the replay run of it is appended at the end of the file and passed). |
| `pnpm backend:test` on 55321 | `pnpm backend:test` | **not run to green and not run against my change**: 55321 has only 14 of main's 21 migrations recorded and lacks the MB-1 and training objects (no `notice_versions`, no `private.training_set_eligible_v1`), so main's own `verify-fixtures` and identity suites already fail there without MB-2. The script chain now includes the four new suites. |
| Mobile bundle | `expo export --platform ios --platform android` (output outside the repo) | exit 0 ([expo-export.txt](../../../evidence/MB-2/expo-export.txt)); the only mobile change is the regenerated `database.types.ts` (+38 lines) |
| Shared stack unchanged | `supabase migration list --local`; table probe | 14 migrations recorded, no `programme_revisions`: nothing of MB-2 was applied to 55321 |

### Shared stack
Preconditions for applying to 55321 did not hold: it is 7 main migrations behind (`20261025234317`, `20261026040045`, `20261202090000`, `…090100`, `20261203090000`, `20261204090000`, `20261205090000`), although the MB-1 handoff says they were applied. I did not apply main's migrations (not my goal's change) or mine (they rebuild `apply_member_operation` on top of MB-1's version). **The integrator or owner must bring 55321 to main first, then apply `20261206090000` and `20261206090100`** (`supabase migration up --local`), then run `pnpm backend:test`. The replay is the proof meanwhile. The replay (containers and volumes) was removed with `stop --no-backup`; the old `fitlog_mb1_replay_20261026` stack was left alone.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-1 | Live-session check `private.member_active()`, `apply_operation_v1` envelope and idempotency, replay harness pattern, contract 0.2.0 | yes, all used as documented; `apply_member_operation` was renamed to `…_sessions` and re-routed, every old kind still routes (member core suite green) |
| CT-1 | Catalogue of 238 exercises, global bench/squat ids | yes; the seed stays idempotent after the exercise-version guard (a test re-posts a catalogue row with ignore-duplicates) |
| Older member migrations | `validate_member_record` and `session.create` already refuse a foreign exercise and an occurrence outside the +7 window | yes, but they overlap my guards, so the mutations break both layers together (see mutations.md) |

## Mutation checks
36 guard mutations on the replay; each fails a check named for it, restores byte-identically, and the suite is green again. Full table: [mutations.md](../../../evidence/MB-2/mutations.md), raw output beside it. Examples: base check removed from exercise.save/archive and programme commands → "a stale base revision on an exercise edit", "every programme command refuses a stale base revision"; `+7` → `+8` → "AC38 fixture: window-seven-days"; cancelled-revival guard off → "a cancelled occurrence cannot be revived…"; archive no longer deletes the schedule row → "scheduling covers a rolling year…"; future-start guard widened → "AC38 fixture: future-occurrence-and-future-start"; one RLS predicate opened → "another member and an anonymous caller read none of the plan tables"; a revoked grant restored → "direct archive writes are closed…" and the SQL guard failures. Run with `node scripts/backend/mutate-plans.mjs <replay dir>`; `mutate-plans.test.mjs` covers the harness itself.

## Review findings left open
Reviews: code-reviewer, security-reviewer (with the QA-2 privacy text first), tdd-guide, all sonnet, plus a second-pass code-review of the SQL fixes. No critical finding. High findings (mutation harness aimed at the wrong function, time-of-day-dependent AC38 fixture, a catch counted from any failure) were fixed. Left open:
- medium · migrations `…090100` 112/134/184 · foreign or missing records return 42501 "not found" (HTTP 403), where 003 §4.3 says 404. Kept to match the existing member commands and the tests; changing it needs a code (for example PT404, as the gym migrations use) and a mobile mapping, so it is a decision for S4/MB-3.
- medium · no size or cardinality caps (days, prescriptions per day, muscles, aliases, `programme.save` payload), and one full snapshot per programme version is kept forever. Needs product limits from the owner.
- medium · `guard_session_start` stops forward clock edits (5 minutes) only; nothing bounds `startedAt` from below (offline sync needs a window) and a phone more than 5 minutes ahead is refused for free sessions too. A time-tamper review is left undone (card scope).
- medium · `prescription.remove` then `prescription.save` on a day's only exercise cancels and regenerates today's occurrence with a new id, so a queued `session.create` for the old one fails with "Occurrence unavailable". Inherent to cancel-and-regenerate; the client should re-pick after a plan edit.
- low-medium · `occurrence_options_v1` hides archived programmes but `session.create` and the TypeScript `offerFor` do not know "archived"; add `programmeArchived` to the model and a fixture case later.
- low · `apply_programme_save` does its archived pre-check before the lock and raises raw 22P02 on malformed ids; it still accepts client-built exercise snapshots and edits to an archived programme with `archived: true`.
- low · direct `exercises` INSERT stays open (S4 `CustomExerciseScreen`), guarded by the version trigger but without the command's size limits or the restore-before-edit rule.
- low · catalogue rows (owner null) may be updated by a role holding UPDATE (none of the member roles do); the guard now only protects member rows.
- low · `day.save` in SQL accepts an omitted `notes` or `weekdays` (keeps the stored value) while `dayDraftSchema` requires both.
- low · `programme_revisions` (and `workout_revisions`) must be listed by the erasure and export goals.
- low · `verify-plans.mjs` (about 1.2k lines) and `verify-schedule.mjs` (about 0.9k) exceed the 800-line guide; `plan_programme_edit` is long.
- test gaps not closed (tdd-guide medium): DST zone and an east-of-UTC day-8 case in the fixture, a finish after the window, a per-step "why refused" assertion for concurrent starts, the 5-minute start-skew edge, deletion reset at `today-1`, explicit empty-state tests, a kinds-parity fixture between the TypeScript and SQL operation kinds, and member-liveness behaviour on the plan RLS.
- evidence honesty · the red outputs for `plans`, `schedule` and `snapshots` are shallow (every check dies at the first command, as unknown kinds fall into the session branch); `plans-guards` is specific. The domain tests (`plans.test.ts`, `ac38.test.ts`) were committed with the implementation, with no red run. The verify scripts were Prettier-reflowed after they first went green (assertion counts unchanged), and later strengthened.

## Left undone, and why
- `session.relink` (card scope: relink an occurrence), server-side adherence, day and prescription duplicate, day archive (days and prescriptions are removable instead, and the programme history keeps what was removed).
- Application to the shared stack (see above).
- A time-tamper review beyond the future-start guard.

## Found for other goals
- 55321 is 7 migrations behind main; the MB-1 evidence for it no longer describes its state.
- The older suites (`verify`, `verify-gym`, `verify-freezes`, `verify-freeze-projection`) hard-code 55321 and cannot be pointed at a replay without a copy.

## Requests for other lanes' files
- S4: `apps/mobile/src/features/training/CustomExerciseScreen.tsx` still inserts exercises directly (works, guarded by trigger); move it to `exercise.save` when the training screens are rebuilt.
- S4/MB-3: the optimistic `archiveProgramme` in `apps/mobile/src/data/member-store.ts` cancels reserved occurrences too; the server cancels only unreserved future ones. Align on the next refresh, and re-pick an occurrence after a plan edit.
- Shared file: `apps/mobile/src/data/database.types.ts` regenerated from main + MB-2 (+38 lines, no hand edit); regenerate again once the migrations are on 55321.
- Integrator: apply main's pending migrations, then MB-2's two, on 55321 before `pnpm backend:test`.

## Decisions forced (for the tracker decision log)
- Commands travel through `apply_operation_v1` as new kinds (`exercise.save|archive`, `programme.create|update|archive|restore`, `day.save|move|remove`, `prescription.save|move|remove`); `baseRevision` is the exercise's latest version or the programme's version; day and prescription edits use the programme's aggregate revision (any edit advances it).
- Archiving a programme cancels its unreserved future occurrences and deletes its schedule row, so restoring brings the plan back but not the schedule; the member schedules again. Archived programmes offer nothing to start.
- `programme.save` keeps working for the offline outbox but may not change `archived`.
- One exercise id belongs to one owner for good; versions are consecutive and immutable; archiving is a command, not a direct write.
- Occurrence window is measured on the session start instant in the occurrence's own zone; "late" uses the same date.
- A session may not start more than 5 minutes ahead of the server clock.
- `programme_revisions` stores one append-only snapshot per programme version, so removed days stay findable and named.

## Traps hit
- New public tables and functions default to PUBLIC/anon/authenticated grants (and TRUNCATE bypasses RLS): every object is revoked explicitly, and `plans-guards.sql` asserts it.
- A defence in depth hides a test gap: three guards (exercise stale base, foreign exercise in a prescription, direct occurrence INSERT) were each backed by a second older guard, so the mutation had to break both.
- A test passed for the wrong reason twice (a programme.create base test with a mismatched entity id; a refused start that was refused as "in the future" before 10:00 IST). Fixture starts "today" now use 00:00–00:04 local so they are never future.
- `pg_get_functiondef` returns the body as written, so mutation targets must match the source text; the +7 window is in `apply_member_operation_core`, not `…_sessions`.
- `refresh_schedule` marks overdue pending occurrences `missed`; tests asserting `pending` after a refresh are wrong.
- plpgsql: parentheses around a `CASE` inside an `IF`; a variable named like a column is ambiguous (`v_days`); use `array_append` for text arrays; `insert … on conflict do nothing` fires BEFORE triggers first, so a guard must let an existing (id, version) through.
- The touched-format guard checks whole files, so touching `models.ts` meant reformatting it (formatting only, no schema change).
- The shared stack's recorded migration state can drift from what a handoff claims; read it (`supabase migration list --local`) before relying on it.
