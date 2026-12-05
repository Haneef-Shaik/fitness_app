# Handoff — G17.api · Register, imports, membership and append-only finance        attempt 1 · plan/g17-api-register-finance · HEAD is in the final block (code d9b3d7b, then this handoff and the last evidence)

**Outcome claimed.** The register, import, request, group, export, offboarding and retention backend is built and proven on a disposable 570xx replay of main plus four new migrations (23 of 23 suites pass on a fresh replay, 26 of 26 guard mutations caught). Contract 0.6.0 is published. Box 4 is met only as a local replay with synthetic data, not as a hosted staging run; that is stated plainly below and is an owner call.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| AC06 import: a preview of up to 2,000 rows shows row errors and duplicates, saves only the selected rows, and creates no invite or payment (tests) | yes | `scripts/backend/verify-gym-import.mjs`, 14 checks, all in `docs/evidence/G17.api/fresh-replay-run.txt` ("gym import passed, 14 checks"). Named checks: "AC06 preview of a mixed file shows row errors and duplicates and saves nothing", "AC06 commit saves only the selected valid rows: no invite, no payment, no receipt, a labelled opening balance", "AC06 the import accepts 2,000 rows inside the statement timeout and refuses 2,001", "AC06 a preview creates no job, no staff invite and no payment; a committed batch keeps no raw file cells", "AC06 a reviewed duplicate that repeats an external ID ... saves without a second copy of the ID". Domain: `gymRegister.test.ts` accepts exactly 2,000 rows and refuses 2,001. |
| The AC11, AC20, AC22, AC35, AC36 and AC43 fixtures pass exactly as written, including 50 parallel payments with gap-free receipts and a concurrent refund plus reversal that returns 409 | yes | `verify-gym-finance.mjs`, 16 checks: the seven §13.3 vectors from `packages/domain/fixtures/finance-13-3.v1.json` (AC35, run against the commands and against the pure reference ledger in `gymLedger.test.ts`); "AC11 an erroneous ₹400 receipt ..."; "AC20 50 parallel payments give unique gap-free receipt numbers; a rolled-back attempt consumes none; replays ..."; "AC35 a concurrent refund and reversal of the same principal: exactly one commits, the other is 409 ..."; "AC43 front desk prepares a renewal ...". AC22 and AC36 literals: `verify-freeze-projection.mjs`, 8 checks ("freeze projection passed, 8 checks"). Commands and result lines: `docs/evidence/G17.api/fresh-replay-run.txt`. |
| AC30 (gym part) and AC33: gym export and offboarding keep members' personal histories, and ledger retention follows policy (tests) | yes | `verify-gym-lifecycle.mjs`, 13 checks. Personal histories compared byte for byte before and after export, offboarding, closure and retention ("both personal histories are unchanged", "closing unlinks the register ... both members keep their accounts and personal histories"). Retention: "ledger rows follow the retention schedule: kept while the period runs (one minute short included), under legal hold and when the schedule keeps all; removed only after". Export: all 20 gym tables as CSV plus `receipts_index.csv` and a manifest with sha256, formula neutralisation, 48-hour expiry with a one-minute-before check, audited downloads, no `linked_user_id`, no personal fitness record. |
| Owner list p95 is under 300 ms for a 1,000-member tenant (at least 500 requests, at most 20 concurrent) on staging-like data, recorded in `docs/evidence/G17.api/`; the contract is published (SP3) | partly: the figure is met, "staging-like" is not | **p95 134.5 ms** (p50 51.3, p99 202.3), 600 requests, peak 20 in flight, 1,000 members: `docs/evidence/G17.api/register-p95.json`. **Local replay, synthetic data, not a hosted staging run.** Other runs, kept honestly: an earlier full run 130.1 ms, standalone runs 152.7, 153.8, 166.1 ms, then 143.8 and 129.1 ms after the heavy suites; the first full-replay run measured **442.4 ms and failed** (`register-p95-under-load-attempt1.json`; machine load average about 10, no `analyze` after the bulk load). The harness now runs `analyze` after the load (a hosted database gets that from autovacuum). The load average was 6 to 12 on 10 cores in every run because other agents' replays shared the machine. Contract 0.6.0: `packages/domain/contracts/0.6.0.json` (sha256 b272815c...), earlier snapshots byte-identical, "private.contracts matches the persisted section of contract 0.6.0" on the replay, `database.types.ts` regenerated from the replay. **What hosted staging would still need (owner call):** a hosted Supabase project of the intended production size and region, the owner's service-role key for seeding, this harness loading the 1,000-member tenant, and the load client on a second machine in the same region. I have not edited the box. |

Method note for the measurement (per run-goal): RPC `gym_register_v1` through PostgREST with a user JWT, client wall time, 30 warm-up requests discarded, a mix of 12 query shapes (default, 100-row page, keyset cursors, name and phone-digit search, status, due, overdue, tag, link), every fifth request as a manager; Apple M5, 10 cores, macOS 27.2.0, Node 22.23.1; Postgres in Docker on the same machine; migrations 20261212090000 to 090300. The same fields are inside `register-p95.json`.

## Acceptance evidence
G17.api is never the last prover of any of these rows (G23 is). No row of `docs/plan/ACCEPTANCE.md` was written.

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| AC06 | fresh 570xx replay of main plus G17.api migrations, 2026-12-06 | pass (API level; the 150-row, 90-minute hand run is G23) | verify-gym-import | no |
| AC11, AC35 | same | pass | verify-gym-finance, `gymLedger.test.ts` | no |
| AC20 | same | pass | "AC20 50 parallel payments ..." | no |
| AC21 (export and finance denial) | same | pass for G17.api's commands and reads | verify-gym-lifecycle, verify-gym-finance, tenancy 354 checks | no |
| AC22, AC36 | same | pass | verify-freeze-projection, 8 literal checks | no |
| AC30 (gym part), AC33 | same | pass | verify-gym-lifecycle | no |
| AC43 | same | pass | "AC43 front desk prepares a renewal ..." | no |
| NF-02 | local replay, synthetic, 2026-12-06 | 134.5 ms p95 locally; not a staging figure | `register-p95.json` | no |

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` | exit 0: touched-format verified, typecheck, lint, mobile and domain tests, domain coverage ratchet (lines 98.02, branches 91.94, functions 96.14, all over the 91.42 / 87.22 / 90.59 floors), `plan:build --check` |
| Backend proof on my replay | `G17_PERF_EVIDENCE=<abs>/docs/evidence/G17.api node scripts/backend/replay-g17.mjs verify <empty dir>` (equals `pnpm backend:test:replay-g17`) | "G17.api replay: all 23 suites passed on a fresh fitlog_g17_replay (http://127.0.0.1:57021); the replay was stopped". 644 `ok` lines, 0 `not ok`. Main's and G16.api's suites: identity 37, onboarding 29, auth email 10, AC16 SQL, identity guards 47, gym integration, freeze integration, tenancy 354, roles 23, jobs 14, plans 36, schedule 26, snapshots 6, plans guards, food 39, diary 11, food guards; plus the contract check ("private.contracts matches the persisted section of contract 0.6.0") and the training.v1 SQL check; plus mine: finance 16, register 7, import 14, lifecycle 13, freeze projection 8, register performance 1. Output: `docs/evidence/G17.api/fresh-replay-run.txt`. The first full run (before the identity suites were added, and before `analyze` was added to the harness) failed only the p95 check: `fresh-replay-run-attempt1.txt`. |
| Main's other `backend:test` steps | `node --test scripts/backend/*.test.mjs`; `node scripts/backend/check-sql-sources.mjs` | 90 tests pass, 0 fail; "SQL sources verified: 31 migrations (27 unchanged since main@cd9546e350e3, 4 new)". Not in my replay run: `verify-identity-providers.mjs` (it needs MB-1's own replay with its fake sign-in provider and 564xx ports; G16.api's replay left it out too). |
| Mobile | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir <scratch>/export-native` | exit 0 ("Exported"); the only mobile file changed is the regenerated `database.types.ts` |
| Contract | `verify-contracts` inside the replay run | "private.contracts matches the persisted section of contract 0.6.0" |
| Mutations | `node scripts/backend/mutate-g17.mjs <replay dir>` | "26 of 26 mutations caught; every guard was restored": `docs/evidence/G17.api/guard-mutations.txt` |
| Replay cleanup | `docker ps`, `docker volume ls` filtered on g17 | no `fitlog_g17_replay` container or volume remains |

I did not run `pnpm backend:test` itself: it defaults to the shared 55321 stack, which this run must not touch. It lists my four suites (`verify-gym-finance`, `-register`, `-import`, `-lifecycle`) and keeps all of main's. `perf-register` is deliberately not in `backend:test` (a timing check belongs on a quiet machine); it is in the replay command.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G16.api | Gym tenancy, roles, `gym_command` wrapper, jobs and audit, per-gym advisory lock, `gym_commands` replay | yes. G17.api replaces `private.gym_command` and `private.gym_account` additively (see Decisions) |
| docs/plan 003 | Scope check, then lock, then replay lookup; `security definer` with empty `search_path`; invoker `_v1` wrappers | yes |
| MB lane | Member operation router and member tables untouched | yes: no change to `apply_member_operation`, `apply_operation_v1`, any member training, food, schedule or snapshot table, function or policy |

## Mutation checks
26 guards broken one at a time on the replay; the function text was compared byte for byte before and after (full output: `guard-mutations.txt`). Examples: `ledger-payments-editable` and `ledger-allocations-editable` (drop the append-only trigger) fail "settled finance rows are append-only in all six ledger tables"; `ledger-delete-ignores-period` and `ledger-delete-ignores-legal-hold` and `retention-run-ignores-hold` fail the retention check; `offboarded-gym-writable` fails "an offboarded gym refuses every write with 423"; `export-carries-account-ids`, `export-formulas-not-neutralised`, `export-open-to-staff`, `export-never-expires`, `export-purge-does-nothing` fail their lifecycle checks; `lifecycle-open-to-managers`, `offboard-accepts-stale-export`, `offboard-keeps-queued-jobs`, `close-does-not-unlink` fail theirs; `refund-reversal-overlap-allowed` fails vector 13.3-6 and the atomic group check; `front-desk-can-approve-requests` fails AC21 and AC43; `import-saves-every-row`, `import-row-limit-removed`, `import-reviewed-duplicate-repeats-external-id` fail the import suite; `register-ignores-tenant`, `register-page-unbounded`, `account-shows-staff-notes-to-member`, `valid-through-ignores-cancellation` fail the register suite; `offboarded-replay-refused` fails the offboarded-gym check.

`gym-lock-removed` was MISSED on the first run: the member row lock also serialises, so the old tests passed without the per-gym advisory lock. The tdd-guide review found it; I added "one operation ID sent eight times at once applies once" and it is now caught.

Not mutated (no guard-level test beats a plain read): `finance.group` null checks, the request branches other than front-desk approval, and the AC22/AC36 projection function itself (those 8 checks are literals, not mutation-proven).

## Review findings left open
Reviews ran as `code-reviewer`, `security-reviewer` (QA-2 override text first) and `tdd-guide`, all on sonnet, on the diff before the fixes. I did not rerun them after the fixes (the fixes are narrow and each has a test or a mutation).

| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| HIGH (security H1), inherited | `public.gym_members` policy `register_read`, member branch | **Inherited from main, not introduced by this diff:** the policy (`linked_user_id=auth.uid()`) is G16.api's (`20261210090000_g16_gym_tenancy.sql`, from `20261017164708_gym_operations.sql`), and `notes` and `tags` already existed there. The only column G17.api adds to what a member can read is `external_id`. A linked member can read their own row's `notes`, `tags` and `external_id` straight through PostgREST. `gym_account` already strips `notes` and `tags` for members (tested), but the table read does not. These are administrative notes, not health data; staff never read health data (checked). | The mobile app reads `gym_members` directly with `select('*')` (`apps/mobile/src/data/gym-api.ts:38`, `shell/access.ts:110`, `WorkspaceScreen.tsx:22`). Column grants or removing the member branch break S5's files, which I may not touch. Request below for G18.api and S5 (003 §6 assigns it to G18.api and MB-7). |
| medium (M1) | `fitlog.gym_lifecycle` setting | The lifecycle bypass is a transaction-local setting holding the gym ID. Only a database role can set it; PostgREST callers cannot. | Not hardened with a transaction-bound marker: the suites and `purgeGyms` set it by hand. Low residual risk. |
| medium (M2) | `private.retention_schedule` seed | PRD 22.3 forbids a hardcoded financial period; the seed is 12 months, marked provisional in the row note and in every API result (`provisional: true`). A null period keeps every row. | DEC-04 is open. 12 months equals G16's audit rule; counsel replaces it with an `update` of the row. Owner decision: seed null (keep everything) instead if preferred. |
| medium (M5) | `gym_roles` while offboarded | A staff role cannot be revoked in an offboarded gym (read-only). | Revoking after offboarding is rare; closing the gym ends all staff access. |
| medium (M6) | staff account erasure | `actor_id` columns on ledger and audit rows reference profiles; erasing a staff account is G19/G23 territory. | Not exercised here. |
| medium | `refund.correct` | The "refund correction" event needs changes to the core's refund path. | Not a box; deferred, see Left undone. |
| low | race test | In the concurrent refund and reversal test the loser's 409 can come from the stale member revision rather than the overlap rule. | The overlap rule is proven sequentially by vector 13.3-6 with a fresh revision, and by the `refund-reversal-overlap-allowed` mutation. |
| low | `finance.group` and request branches | No dedicated mutations. | Behaviour is covered by the atomic-group and AC43 checks. |

**TDD order, stated plainly.** Most backend tests were written alongside or after the SQL, not before it, and I have no recorded red runs for them. The domain reference ledger and permission-fixture tests were written first. The mutation checks are the evidence that the tests can fail; the tdd-guide review exposed one weak spot (`gym-lock-removed`) that I then fixed.

## Left undone, and why
- `refund.correct` (a refund correction event). It needs changes to `gym_command_core`'s refund path. §13.3's refund-plus-waiver and wrong-member corrections are covered by `finance.group`; no Done-when box needs the extra kind.
- §4.4 "untrimmed `balance` outcomes" stays open as written in the plan; the balance returns integer paise (charges, principal, allocated, credit, due, net) without any display trimming.
- XLSX import: the API takes rows already parsed by the client (up to 2,000, template columns only). Reading `.xlsx` in the app (size, formula cells, dates as serial numbers) is a client concern for G17.app and needs a decision on a parser.
- Hosted-staging performance run (see box 4).
- A closed gym builds no new export. The owner exports before closing; the 48-hour link survives closure (`gym_export_owner` reads the owner role directly). Documented in the lifecycle migration; tested ("the owner can still download the unexpired export after closure").

## Found for other goals
- G18.api / S5: the direct `gym_members` read by linked members (H1 above) and staff `select('*')`.
- G17.app: the register page and import commit contracts (`gymRegister.ts`) are final in 0.6.0; `noticeVersion` is required on `import.commit`.
- G19/G23: staff account erasure vs `actor_id` references (M6); the retention job (`gym.retention`) must call `gym_retention_run_v1` and `gym_exports_purge_v1` with the service role.
- G23: the hand runs of AC06 (150 rows, 90 minutes) and the hosted NF-02 run.

## Requests for other lanes' files
- S5 and G18.api: stop reading `notes`, `tags` and `external_id` from `public.gym_members` as a linked member, then drop or narrow the member branch of `register_read` (read the member's own record through `gym_account_v1`).
- Contract lane: none. `contract.test.ts` needed no change (the new schemas add no transform or refine).

## Decisions forced (for the tracker decision log)
- **Additive replacement of G16.api functions.** `private.gym_command` (wrapper) and `private.gym_account` are redefined by `create or replace` in new migrations 090200 and 090100 (G16's migrations are untouched). The wrapper adds the offboarded check, the front-desk duplicate-reference rule and 40001 to PT409; a replayed command ID returns its stored result even on an offboarded gym. `gym_account` adds `requests` and `creditLabel` for staff and strips `notes` and `tags` for members. The member operation router is not touched.
- **Retention.** `private.retention_schedule` holds `gym_ledger` = 12 months, provisional (DEC-04 open); a null period keeps everything. Deletion is allowed only when the gym is closed, has no legal hold and the period has run, enforced by a trigger, so even the service role cannot remove more.
- **Legal hold and who offboarded the gym** live in `private.gym_lifecycle_state`, not on `public.gyms`, because the gyms row is readable by front desk and linked members.
- **Offboarded gym is read-only** at the database (triggers on every gym table, jobs except `gym.export` and `gym.retention`), not only in the commands.
- **Privacy.** No consent, flag or role lets gym staff read or write a member's private health data; the export and offboarding read no personal table, tested against both linked members' body entries and goals.

## Traps hit
- `verify-contracts.mjs` and `pnpm backend:test` default to the shared stack; always pass an explicit replay target.
- `contract.test.ts` fails on any new `trim()` or refine in an exported schema (a snapshot-dropped rule must have a vector); the reason field uses `regex(/\S/)` instead.
- A set-based register query that prices the whole tenant per call gave p95 2,132 ms; limiting the pricing to the candidate page (and stopping early without status or due filters) gave about 130 to 166 ms locally. The measurement moves with machine load; the harness records the load average.
- BSD `sed -i` needs `''`; combined heredocs are refused by the worktree guard (use the Write and Edit tools).
- The first replay list left out main's identity suites; the advisor review caught it and they were added (the providers suite stays out, see Gates).
- The Write tool refused a separate `docs/evidence/G17.api/measurement-note.md`; its content is in the box 4 row above and in `register-p95.json`.
