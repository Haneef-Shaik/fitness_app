# PL-1 · hosted CI lint failure: findings, fixes and how they were reproduced

Branch `plan/pl-1-hosted-ci-lint` (merged with `main` at `9ecd1553`). This is a follow-up to PL-1 attempt 3, not a new attempt: the goal is still
claimed ("Running") on `main`, and this branch does not change its status. It is also the handoff for this fix, so it uses the handoff headings.

## Outcome claimed

The hosted backend job's step "The replayed schemas lint clean" now passes on a fresh replay of every migration (`supabase db lint --schema public,private --level warning`,
CLI 2.121.0, output `{"results":[]}`), `pnpm backend:test` (with the lint now inside it) passes on that replay except `verify-photos`, which needs a Docker feature this
Mac's engine lacks (below), and the same lint now runs locally, so these findings cannot reach CI unseen again.

## What failed, and what I found

Reproduced on a disposable replay (`fitlog_pl1ci_replay`, ports 599xx): `docs/evidence/PL-1/ci-lint-fix/red-lint-before.log` (10 functions, on the branch's first base) and, on current `main` (`9ecd1553`, no SQL newer than `20261215090300`), `red-lint-on-main-9ecd1553.log`: 17 findings in 12 functions, which is the first list plus two from MB-6 and MB-7 (`private.member_date`, `private.erasure_purge_rows`), with the `gym_retention_run` error still there. After the migration the same command finds nothing in any function of `public` and `private` (`ci-steps-replay.log`).

| # | Function | Finding | Real or false positive | Fix (migration `20261216090000_pl1_lint_clean.sql`) |
|---|----------|---------|------------------------|-----------------------------------------------------|
| 1 | `private.gym_retention_run` | ERROR: `relation "public.{gym_allocations,...}" does not exist` | **False positive.** The task described a runtime bug; there is none. The loop is `foreach t in array array[...]` and works: `verify-gym-lifecycle` ("ledger rows follow the retention schedule ... removed only after") passes on the unfixed code, asserts `status: 'removed'`, every one of the eight tables' removed counts equal its seeded rows, and every table is empty afterwards. plpgsql_check folds `t` to the whole array literal. | Eight static `delete from public.<table> where gym_id=p_gym` in the same order, so the linter can check each table and the single-gym scope is visible. No red runtime test is possible for a bug that does not exist; the red is the lint itself (`red-lint-before.log`). |
| 2 | `private.food_date`, `food_amount`, `food_scaled`, `try_date`, `member_date` | declared IMMUTABLE, body STABLE (text-to-date cast reads DateStyle; `jsonb_build_object` is STABLE) | Real | `ALTER FUNCTION ... STABLE`. Making the bodies genuinely immutable would mean rewriting date parsing and JSON building; STABLE is the true property and costs nothing. |
| 3 | `gym_finance_command`, `recipe_save`, `meal_copy`, `gym_request_projection` | `'{}'` assigned to `uuid[]` / `text[]` (implicit text cast) | Style, same value | `'{}'::uuid[]` / `'{}'::text[]` kept in the declare, so an invalid value still raises where it did. |
| 4 | `gym_import_command` `opening`, `recipe_save` `totals`, `erasure_purge_rows` `e`, `gym_finance_command` `today`, outer `i` | unused / never-read / shadowed variables | Dead code | Dropped. `today:=(now() at time zone gym.timezone)::date` was an assignment with no reader; the only behaviour it carried was raising on an invalid `gym.timezone`. The time zone is validated against `pg_timezone_names` where a gym is created (`20261210090000`, line 240), so this cannot happen for a real gym. |

Behaviour is otherwise identical: `docs/evidence/PL-1/ci-lint-fix/functiondef-diff.txt` is the `pg_get_functiondef` diff of every redefined function between a replay of `main` and the same replay after the migration (only the edits above), and `catalogue-after.txt` shows volatility, owner, `security definer`, `search_path` and ACLs for all twelve functions (grants unchanged).

### Did anything depend on the IMMUTABLE label?

No. `docs/evidence/PL-1/ci-lint-fix/volatility-dependencies.txt`: `pg_depend` has no row for any of the five functions (no index expression, generated column, column default, check constraint, view or policy), and none of the catalogue searches found a use. The single "indexes using names" hit is `gym_memberships_member_dates`, an index on `(gym_id, member_id, starts_on)` whose *name* contains the text `member_date`. The callers are plpgsql bodies (`food_scaled`, `meal_*`, `recipe_save`, `target_save`, `goal_save`, `photo_save`, `gym_import_check`, `gym_register`, `gym_finance_command`) that are STABLE or VOLATILE, so no caller becomes a new finding. Re-linting confirms it.

### Does the retention delete touch only the intended gym and tables?

Yes. Each delete is `where gym_id=p_gym`; the eight tables are exactly the old array's; the gate (`closed_at`, legal hold, retention months) and `lifecycle_mark`/`lifecycle_clear` are unchanged. New test (`verify-gym-lifecycle.mjs`): a second, open gym is given a real ledger (plan, membership, payment, receipt, allocation, a correction group) before the run; after the retention run for the first gym every one of its rows is still there. Mutation checks, on the replay only: dropping the gym predicate on `gym_charges` fails the named test at the database's ledger guard (`mutation-retention-no-gym-predicate.log`: `HTTP 403 Settled finance rows are kept ...`); on `gym_receipt_counters` (unguarded) it fails at `gym_receipt_counters removed count`, and on `gym_correction_groups` at the guard (`mutation-retention-unguarded-tables.log`). So the guard is the first line of defence and the removed-count and second-gym assertions are the backstop; the second gym's ledger is what makes any of them sensitive (before, it had no ledger).

## Why local runs never saw these findings

1. The lint existed in exactly one place: `scripts/ci/backend-ci.mjs lint`, called by the hosted workflow. `pnpm check` never ran it and `pnpm backend:test` never ran it. Only an offline unit test ran it, against AR-1's recorded `replay-lint.log` (a clean run from October 2026, when the migrations ended at `20261019`).
2. The findings came in later: MB-5 (`20261207090100`: the food helpers, `recipe_save`, `meal_copy`), G17 (`20261212...`: import, finance, retention) and MB-6/MB-7 (`member_date`, `erasure_purge_rows`). Each goal ran `pnpm backend:test` green, which had no lint in it.
3. Hosted CI did not reach the lint step until attempt 3 fixed the `db diff` step (agent detection), so the first hosted verdict on lint is this one.
4. `main` also moved while this was fixed (MB-6/7 migrations up to `20261215090300`), which is why the migration is stamped `20261216090000`: it must sort after every migration on `main` so that it replaces the final definitions.

## The guard

- `pnpm backend:lint` = `node scripts/ci/backend-ci.mjs lint`, the same code and the same `LINT_ARGS` as the hosted step; `pnpm backend:test` runs it right after the SQL-source guard and before any suite (a finding fails fast). The lint is read-only.
- `backend-ci.mjs replay|diff|lint` accept optional `<project directory> <loopback API URL>` (adds `--workdir`, goes through `localDatabase()`, which refuses a non-loopback URL and a project whose `supabase status` does not report that URL), so every CI database step can be run on a disposable replay.
- `scripts/ci/backend-lint-gate.test.mjs` pins it (package.json chain, argument parsing, loopback refusal, relative directory, mutation-checked: `mutation-backend-ci-guards.txt`).
- Locally `pnpm backend:test` runs against the shared 55321 stack, so it will fail on lint until the integrator applies `20261216090000` to that stack (it must not be weakened or reset for this). Until then use `node scripts/ci/backend-ci.mjs lint <replay dir> <replay URL>`.

## Reproducing every CI step (replay `fitlog_pl1ci_replay`, ports 59920-59929, `supabase start -x studio,logflare,vector,edge-runtime`)

`gh` is not authenticated on this machine (`gh auth status`: not logged in), so the failed run's logs could not be read; the reproduction below is the only source.

| Job / step | Command | Result |
|------------|---------|--------|
| ci-guard / backend: workflow guard | `node scripts/ci/workflow-guard.mjs` | pass (`ci-steps-stackless.log`) |
| backend: base (event simulated: push, `before` = main) | `node scripts/ci/backend-ci.mjs base` | pass |
| backend: CI helper tests | `node --test scripts/ci/*.test.mjs` | 68 pass, 0 fail |
| backend: vendored, local-main | `backend-ci.mjs vendored`, `GITHUB_ACTIONS=true ... local-main` | pass |
| backend: `pnpm install --frozen-lockfile --strict-peer-dependencies` | | pass |
| backend: start, replaying every migration from empty | `supabase start` on the replay, 44 migrations | pass |
| backend: replay recorded | `backend-ci.mjs replay <dir> <url>` | "All 44 migrations ... recorded as applied" (`ci-steps-replay.log`) |
| backend: replay equals shadow replay | `backend-ci.mjs diff <dir> <url>` | "No schema changes found" |
| backend: lint | `backend-ci.mjs lint <dir> <url>` | red before (`red-lint-before.log`), `{"results":[]}` after |

The `exit` lines in `ci-steps-replay.log` are blank (the shell used `$PIPESTATUS`); each result line there is printed only on exit 0, so it is the proof.

| backend: `pnpm backend:test` | every item of the chain bound to the replay (`backend-test-chain-on-replay.log`; unit tests and the SQL-source guard in the first pass, the lint step run separately above, then every `verify-*` suite) | all pass except `verify-photos` (below) |
| mobile check: `pnpm check` | `CI=1 FITLOG_CONTRACT_BASELINE=<main> pnpm check` | exit 0: `Test Suites: 197 passed`, `Tests: 3836 passed`, coverage ratchet verified, touched-format verified (4 files), plan board matches |
| mobile check: `expo install --check`, `export:web`, native export | `EXPO_OFFLINE=1 ... expo install --check`; `export:web`; `expo export --platform ios --platform android --output-dir .expo/export-native` | all exit 0 |

### Out of scope or not reproducible here

- **`verify-photos.mjs` (needs `personal-image-url-v1` served).** On this Mac, Docker Engine 29.8.2 makes Supabase CLI 2.121.0 fail to start the Edge runtime, both in `supabase start` and in `supabase functions serve`: `failed to copy edge runtime main service into container: destination "supabase_edge_runtime_...:/" must be a directory`. A probe with plain `docker cp` shows the cause: `lsetxattr ... com.apple.provenance: operation not supported` (the macOS file attribute cannot be set in the Linux container). The function therefore cannot be served locally and `verify-photos` fails with `upload: 503 name resolution failed` (10 of 14 checks). This is the local Docker engine, not the repository: MB-6 ran it earlier. The hosted runner starts the Edge runtime with a plain `supabase start`, so it is expected to work there. Statically, the function reads only `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`, which the Edge runtime injects itself, and `supabase/functions` holds no `.env` dependency; if the hosted `backend:test` fails at `verify-photos`, read that log first. Owner or a later goal: confirm on the hosted run.
- `verify-gym.mjs` and `verify-freezes.mjs` print `Fixture cleanup needs attention` and exit 0: the older suites cannot purge the append-only ledger rows G17's guards now protect. Pre-existing, not caused by this change, harmless to the verdict; a later goal could make their teardown use the lifecycle mark.
- The 165-commit push, a green hosted run on `main`'s head, the failing-check-blocks-merge probe and branch protection are the owner's (PL-1 boxes 1 to 3).

## Done when (PL-1)

| Box | Met | Evidence |
|-----|-----|----------|
| A green run of both CI jobs on `main`'s head is linked in the tracker | no | Needs the owner's push of this branch's merge. Locally every step of both jobs was reproduced on a replay (table above). |
| A deliberately failing check on a branch is shown to block merging (run linked) | no | Needs a hosted run and branch protection. |
| Branch protection with the required checks is on (owner; capture in `docs/evidence/PL-1/`) | no | The owner's. |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Repo check | `pnpm check` (after `pnpm install --frozen-lockfile` on the merged tree) | exit 0, 3836 tests |
| CI helper and workflow guard tests | `node --test scripts/ci/*.test.mjs` | 68 pass, 0 fail |
| Backend | `pnpm backend:test` chain bound to the replay | all pass except `verify-photos` (Docker xattr issue above) |
| SQL sources | `node scripts/backend/check-sql-sources.mjs` | 44 migrations, 1 new |
| Hosted lint step | `backend-ci.mjs lint` on a fresh replay | `{"results":[]}` |
| Mobile export | `export:web`, native `expo export` | exit 0 |

## Review findings

code-reviewer: no critical, high or medium. security-reviewer (P1 exit 1, P2 0, P3 1, P3b 0, P4 `Done`, P5 0 before launch; P3 and P3b were run as `git grep ... main` inside the worktree because the isolation guard refuses `git -C <main checkout>`): no critical, high or medium. tdd-guide: test-first order holds; medium findings fixed in the last test commit (relative directory test, replay output assertion, URL table, ordering assertion, mutation checks `mutation-backend-ci-guards.txt`).
Left open, low: `localDatabase` would accept `projectDir=<replay>` with the shared URL if that directory really reported it (the status check makes it a no-op, never a mismatch); `backend:test:replay*` scripts do not run lint (the lint runs in `backend:test` and in CI).

## Requests for other lanes and the integrator

- **Integrator:** apply `20261216090000_pl1_lint_clean.sql` to the shared 55321 stack (`supabase migration up --local`), then `pnpm backend:test` (it now includes the lint). Then push; the hosted `backend` job's lint step should pass.
- docs/23 §7 (lane S7/S1 file): list `pnpm backend:lint` beside `pnpm backend:test` as the local equivalent of the hosted lint step.
- If another migration lands that redefines any of these twelve functions, re-run `pnpm backend:lint`.

## Decisions forced

- The retention "bug" is a linter false positive; fixed anyway by making the deletes static (one gym, eight named tables, lintable).
- STABLE rather than rewriting bodies to be immutable.
- The migration is stamped after `main`'s newest (`20261216090000`) so it replaces the final definitions.

## Traps hit

- `main` had moved 467 files since the worktree's base; the lint found two more functions there. Always lint on current `main`'s chain.
- A first `pnpm check` failed (stale native packages, `native-floors`, `expo-notifications` tests) because I installed before merging `main`; re-running `pnpm install --frozen-lockfile` fixed it. Install again after any merge.
- Docker 29.8.2 breaks the Supabase Edge runtime start on this Mac (above).
- `rtk` rewrites `grep`/`diff` output; use `/usr/bin/grep` and `/usr/bin/diff` (and `rtk proxy`) for evidence.
- plpgsql_check lint fails the CLI nowhere: exit 0 with findings, so only the JSON summary decides (already handled by `lintProblems`).
