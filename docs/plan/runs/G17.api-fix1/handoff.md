# Handoff — G17.api-fix1 · Valid RFC 4122 IDs for every hash-derived ID        attempt 1 · plan/g17-api-uuid-fix · HEAD in the final block

**Outcome claimed.** A follow-up fix to the Done goal G17.api (not a board goal; no `status.mjs set` was run). Every ID that G17.api derives from a hash is now a valid RFC 4122 UUID and still a pure function of its seed, in one forward migration; the app's Members list and deep links accept imported members again. Proven on my own disposable replay, never on the shared stack.

## The defect, reproduced first
`md5(seed)::uuid` sets no version or variant bits. On a replay, 134 of 150 synthetic imported members failed the `z.uuid()` pattern (`red-before-fix.txt`: "134 of 150 member IDs fail the RFC 4122 pattern"; the G17.app run saw 138 of 150). Expected: 7 of 8 fail by chance.

## Every derived ID found (grep of supabase/migrations, scripts, packages; then confirmed from `pg_proc` on a replay)
7 live sites in 3 functions, all fixed: `private.gym_import_command` (member `bid:row`, membership `bid:m:row`, opening charge `bid:c:row`); `private.gym_finance_command` (approval steps `oid:cancel` and `oid:issue`, membership `rid:membership`); `private.gym_lifecycle_command` (export `oid:export`). Older copies of these in migrations 090200, 090300 and 090400 are superseded and untouched. Not touched, and why: `private.copied_item_id` (MB-5) already sets version 4 and variant 8; content IDs in `scripts/content/ids.mjs` are a real uuid v5 in JS; every other `md5(...)` is a text fingerprint or preview hash, not a UUID; `gen_random_uuid()` is v4.

## Fix and why this way
Migration `supabase/migrations/20261212090600_g17_derived_uuid.sql` (forward only, no committed migration edited):
- `private.derived_uuid(seed text)`: md5 with the version nibble set to 3 and the variant nibble set to `8 + (nibble & 3)`. Pure SQL, `immutable strict`, `search_path=''`, no grants. Chosen over uuid v5 because uuid-ossp is a new extension and Postgres has no built-in sha1; chosen over fixing the nibbles to constants (as MB-5 does) because this keeps 122 of 128 hash bits. Same seeds as before, so the derivation is as deterministic as before. (Not a conformant v3, which hashes a namespace too; the header says so.)
- The three functions are re-created from their live definitions with only `md5(x)::uuid` replaced by `private.derived_uuid(x)`. The code reviewer's diff against the migrations that hold the live versions, and mine against the dumps taken from the replay before the migration (`/usr/bin/diff`: 3 changed lines in the import, 3 in the finance command, 1 in the lifecycle command), show exactly the 7 replacements; the wrapper differs only in its 40001 handler.
- Item 4 (M4), additive: `private.gym_command` (the wrapper) now sets `hint = 'duplicate_reference'` on the 409 for "Possible duplicate payment reference" and `hint = 'stale_revision'` for "Member account changed; review current amounts", "Member changed" and "Membership changed". `code` (PT409) and `message` are unchanged; every other 409, including an overlapping term, keeps no hint. Not part of the persisted contract (0.6.0 has no error section), so there is no version bump. The app side (reading `hint` instead of the message) is the app's goal.

## Existing rows
No data repair. The migration only adds one function and re-creates four; it cannot fail on a database with rows. Proven: legacy rows (old md5 IDs, 4 of 5 invalid, plus 5 append-only ledger charges referencing them) were present when the migration was applied, and the IDs were byte for byte the same afterwards (`migration-over-existing-rows.txt`). Left as they are: `gym_members` (ID referenced by the ledger tables and everything below), `gym_memberships` and `gym_charges` (charges are ledger rows; memberships are referenced by them), and through those IDs `gym_payments`, `gym_receipts`, `gym_allocations`, `gym_charge_adjustments`, correction groups, audit and command rows, whose triggers forbid update and delete. No guard or trigger was altered or disabled. No production data exists (OW-3 open). Disposable replays and the shared stack: new imports get valid IDs; old test rows keep theirs. Any old member on the shared stack still fails in the app until it is re-imported into a fresh gym.

## Done when
This is a follow-up fix, not a board goal; the task's REQUIRED items are the boxes.
| Box | Met | Evidence |
|-----|-----|----------|
| 1. Forward migration after 20261212090500; every derived ID a valid RFC 4122 UUID; deterministic; every place found by the grep | yes | `20261212090600_g17_derived_uuid.sql`; list above; `derived_uuid` equals a Node oracle for 1,000 seeds (all 16 nibbles at both positions) |
| 2. Existing rows: migration does not fail, ledger IDs not rewritten, no guard altered; documented | yes | `docs/evidence/G17.api-fix1/migration-over-existing-rows.txt`; table list above |
| 3. Tests RED first on the combined replay: 150-row import, every created and derived ID matches the pattern; re-import idempotent; AC06 checks still pass; guard mutations; the existing 36 still pass | yes (mutation total in the Mutation section) | RED: `red-before-fix.txt` (import: 134 of 150 fail; finance: derived IDs outside RFC 4122; lifecycle: export ID). GREEN: fresh combined replay `fresh-replay-run.txt`: "G17.api replay: all 23 suites passed on a fresh fitlog_g17fix_replay (http://127.0.0.1:57121)", 652 `ok`, 0 `not ok`; gym import 16 checks (AC06 preview of up to 2,000 rows, only selected rows saved, no invite or payment: all earlier checks still pass), gym finance 19, gym lifecycle 16 |
| 4. M4 stable code in the 409 body | yes (as `hint`) | finance check "AC21 finance part ..." asserts `hint` for both cases, `code` and `message` unchanged, no hint on an overlap; mutations `duplicate-reference-hint-missing`, `stale-revision-hint-missing`, `conflict-hint-on-every-409` |
| 5. Gates | yes | below |
| 6. Hard limits | yes | shared stack 55321/55322 never touched; containers removed (see Gates) |

## Acceptance evidence
G17.api-fix1 proves no ledger row on its own (AC06 remains G23's hand run, now unblocked at the import step). No `ACCEPTANCE.md` row written.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Repo gate | `pnpm check` | exit 0 (touched-format, typecheck, lint, domain and mobile tests, coverage ratchet, plan check) |
| Full combined replay of all of main's backend suites plus the new tests | `G17_REPLAY_PROJECT_ID=fitlog_g17fix_replay G17_REPLAY_PORT_BASE=57120 G17_PERF_EVIDENCE=<abs>/docs/evidence/G17.api-fix1 node scripts/backend/replay-g17.mjs verify <empty dir>` | "all 23 suites passed on a fresh fitlog_g17fix_replay (http://127.0.0.1:57121); the replay was stopped"; 652 `ok`, 0 `not ok`; register p95 on this run in `register-p95.json` |
| Contract | `verifyContracts({ projectDir: <replay dir>, expectedApiUrl: 'http://127.0.0.1:57131' })` called on its own against the mutation replay (explicit target), and inside the combined run | both: "private.contracts matches the persisted section of contract 0.6.0 (packages/domain/contracts/0.6.0.json, sha256 b272815c...)". No bump. |
| Types | `supabase gen types typescript --local --schema public --workdir <replay>` | `/usr/bin/diff` against `apps/mobile/src/data/database.types.ts`: 0 lines. Unchanged (all changes are private functions). Not committed. |
| Backend unit tests | `node --test scripts/backend/*.test.mjs`; `node scripts/backend/check-sql-sources.mjs` | 91 pass, 0 fail; "SQL sources verified: 34 migrations (33 unchanged since main@2371f7af8064, 1 new)" |
| Diff scope | `git diff main...HEAD --stat` | only supabase/migrations, scripts/backend, docs (evidence and run). No apps/, no packages/. |
| Replay cleanup | `docker ps -a` and `docker volume ls` filtered on g17fix | 0 containers, 0 volumes (verify stops its replay; `fitlog_g17fixmut_replay` was stopped with `--no-backup` after the run). The shared stack's containers were not touched. |

I did not run `pnpm backend:test` (it defaults to the shared stack). `replay-g17.mjs` and `mutate-g17.mjs` now read `G17_REPLAY_PROJECT_ID` (must be `fitlog_g17<letters or digits>_replay`) and `G17_REPLAY_PORT_BASE` (a multiple of 10 from 57000 to 57990), defaults unchanged (fitlog_g17_replay, 57020); tests in `replay-g17.test.mjs`.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| G17.api | Idempotent re-import by batch status; derived IDs deterministic | yes: a committed batch returns its stored result (no ID is recomputed); derivation is unchanged in seeds |
| G17.api | 23 suites, 36 mutations pass | yes on the combined replay (see Mutation checks) |
| MB-5 | `copied_item_id` already valid | yes, left alone |

## Mutation checks
16 new mutations in `mutate-g17.mjs`, on top of the 36: `derived-uuid-version-unset`, `derived-uuid-variant-unset`, `derived-uuid-variant-drops-a-hash-bit` (still a valid UUID, caught only by the Node oracle), `derived-uuid-not-deterministic`, `import-member-id-plain-md5`, `import-membership-id-plain-md5`, `import-charge-id-plain-md5`, `import-member-seed-changed`, `request-membership-id-plain-md5`, `request-issue-step-id-plain-md5`, `request-cancel-step-id-plain-md5`, `request-issue-step-uses-cancel-seed`, `export-id-plain-md5`, `duplicate-reference-hint-missing`, `stale-revision-hint-missing`, `conflict-hint-on-every-409`. First ten recorded earlier in `guard-mutations-new.txt`: "10 of 10 mutations caught; every guard was restored". Full run of all 52 on a separate fresh replay: `guard-mutations.txt`, final line: "52 of 52 mutations caught; every guard was restored" (no MISSED; all six mutations added after the reviews are CAUGHT; the old ones that edit `gym_command` and `gym_import_command` text still apply to the re-created functions).

## Review findings
code-reviewer, security-reviewer (QA-2 text first) and tdd-guide, all sonnet, static, run on commit 7d23e1f. Both the fresh combined replay and the mutation run tested 7fc1eac; dd6455a only reformats (`pnpm check` passes on it). The post-review changes were not re-reviewed. The tdd-guide's high finding (hint tests had no RED, two hint mutations unrecorded): the hint RED is now in `red-before-fix.txt` and the mutations are recorded in `guard-mutations.txt`. No critical or high from code or security. Fixed after review: project-id guard narrowed to `fitlog_g17*_replay` (security low/medium); hint mutations recorded and three more added (`conflict-hint-on-every-409`, seed swap, seed change); Node oracle over 1,000 seeds; approval step seed checked per request type; header wording ("not a conformant v3"). Left open:
| Severity | Where | Finding | Why left |
|----------|-------|---------|----------|
| low | migration, `gym_command` handler | `stale_revision` is keyed on three exact message texts; rewording a core message drops the hint to null. Only "Member account changed" is exercised by a test. | The core is G16's; the coupling is noted here. Test for the other two messages left. |
| low | tests | No test replays `request.approve` with the same ID; no 6,000-derived-ID (2,000 rows with plan and charge) run; the sweep asserts one named table per suite. | Replay of a stored command returns the stored result before any derivation (reviewed); low risk. |
| low | `replay-g17.mjs` | A bad env value fails at module load with a stack trace rather than a usage line. | Fail-closed; acceptable. |
| info | legacy rows | Old test rows keep invalid IDs (documented above). | Append-only ledger. |

## Left undone, and why
- No data repair (see Existing rows).
- The app side of M4 (outbox reads `hint`), and G17.app's re-run of the AC06 timed setup at the import step: app goal, not touched (no `apps/`).

## Found for other goals
- G17.app: read `error.hint` (`duplicate_reference`, `stale_revision`) from the RPC error body instead of the message; re-run `seed-gym.mjs` with `IMPORT_PROOF=1` against a replay with this migration and expect 150 of 150 valid member IDs.
- Orchestrator: rebuild any long-lived replay that G17.app or G23 uses from main plus this migration; members imported before it keep invalid IDs.

## Requests for other lanes' files
None.

## Decisions forced (for the tracker decision log)
- Derived IDs use md5 with version 3 and the RFC 4122 variant (122 hash bits), in one helper `private.derived_uuid`; any future derived ID must use it, never `md5(...)::uuid`.
- Stable machine-readable error cases travel in the PostgREST `hint`, additive, not in `code` (the PT-code carries the HTTP status).

## Traps hit
- `RAISE ... USING HINT = NULL` is an error (22004) in PL/pgSQL; the first version failed 13.3-6 and the correction-group check. Separate `raise` branches fix it.
- RED for the finance check was first invalid (a ReferenceError, not the assertion); I rebuilt the pre-fix state by putting the old definitions back on the replay and re-ran it.
- `rtk diff` printed "Files are identical" for differing files; use `/usr/bin/diff` for evidence.
- The worktree guard refuses combined heredocs and `&&` chains that name git; use single commands.
