# PL-1 attempt 2 · Local dry run of the three required jobs

| Field | Value |
|---|---|
| Date | 2 December 2026 |
| Machine | macOS (Darwin 27.2, arm64), Node v22.23.1 (`.node-version`), pnpm 10.27.0, Supabase CLI 2.121.0 (from the lockfile), Docker Desktop |
| Branch | `plan/pl-1-hosted-ci`, after commit `9dff79a` (main `5255e35` + the checkpoint merge + the Expo fix) |
| What this is | The same commands as the workflows, run locally. **It is not a hosted run.** The hosted runs (box 1) still have to happen on GitHub |

## Mobile foundation · job `check` (mobile-ci.yml)

Run in the worktree after the Expo fix:

| Step | Command | Result |
|---|---|---|
| install | `pnpm install --frozen-lockfile --strict-peer-dependencies` | exit 0. `pnpm install --resolution-only --strict-peer-dependencies` also exits 0 and leaves the lockfile unchanged, so no peer is unmet |
| check | `pnpm check` | exit 0: Jest `Test Suites: 13 passed`, `Tests: 176 passed`; plan tests `# pass 22`; `plan.json and board.html match GOALS.md` |
| Expo deps (CI form) | `EXPO_OFFLINE=1 pnpm --filter @fitlog/mobile exec expo install --check` | `Dependencies are up to date`, exit 0 |
| Expo deps (online, for information) | `pnpm --filter @fitlog/mobile exec expo install --check` | `Dependencies are up to date`, exit 0, on 2 Dec 2026. Before the fix it failed exactly as the hosted run on `5255e35` did |
| web export | `CI=1 pnpm --filter @fitlog/mobile export:web` | `Exported: dist`, exit 0 |
| native export | `CI=1 pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `iOS Bundled … (1569 modules)`, `Android Bundled … (1693 modules)`, `Exported: .expo/export-native`, exit 0 |

**RED first for the offline check.** With only `expo` bumped to `~57.0.34`, the offline check failed and named the six stale packages ([expo-offline-red.log](expo-offline-red.log), `exit=1`). So the offline check catches a mismatch against the locked `expo` package's `bundledNativeModules.json`. It is not a check that always passes.

**Same tree, both modes.** On a scratch clone at `5255e35`, the commit whose hosted `check` failed, [dryrun-scripts/expo-modes-at-base.sh](dry-run-scripts/expo-modes-at-base.sh) gave ([expo-modes-at-5255e35.log](expo-modes-at-5255e35.log)):
- **online:** the hosted failure exactly (seven packages, `exit 1`);
- **offline:** `Dependencies are up to date`, `exit 0`.

So the offline mode does not read the live endpoint, and the CI result depends only on the lockfile.

## CI guard · job `ci-guard` (ci-guard.yml)

`node scripts/ci/workflow-guard.mjs` gives `CI workflows as reviewed: …`, exit 0. `node --test scripts/ci/*.test.mjs` gives `# tests 43`, `# pass 43`, `# fail 0`.

## Backend replay · job `backend` (backend-ci.yml)

### 1. The steps before the install, in a scratch clone like a GitHub checkout

[dry-run-scripts/dryrun-setup.sh](dry-run-scripts/dryrun-setup.sh) and [dryrun-steps.sh](dry-run-scripts/dryrun-steps.sh) set up the clone:
- a `git clone --no-local` of the branch, so only the checked-out branch is local and there is **no local `main`**, as on a pull-request checkout;
- `GITHUB_ACTIONS=true` and `GITHUB_EVENT_NAME=push`;
- an event file whose `before` is `5255e35…`;
- `FITLOG_BASE_REF` and `FITLOG_CONTRACT_BASELINE` both set to that commit.

Log: [dry-run-pre-install.log](dry-run-pre-install.log).

| Step | Result |
|---|---|
| workflow guard | `CI workflows as reviewed …`, exit 0 |
| `backend-ci.mjs base` | `Trusted base 5255e355… from the push event, …; it forks from HEAD at 5255e355…`, exit 0 |
| CI tests | `# pass 43`, `# fail 0` |
| `backend-ci.mjs vendored` | `Git tracks no path inside a node_modules folder`, exit 0 |
| `backend-ci.mjs local-main` | `Created refs/heads/main at the trusted base 5255e355… for the SQL-source test`, exit 0. The ref was written only in the scratch clone, never in the worktree |

### 2. Install, stack start from empty, replay, diff, lint and the backend suite, on a disposable project

The shared `fitlog_rebuild_20261017` stack (55321) was **not used** for these steps. In the scratch clone only ([dryrun-stack.sh](dry-run-scripts/dryrun-stack.sh)):
- `project_id` became `fitlog_pl1_ci_20261202`;
- every `553xx` port became `573xx`, and the edge inspector moved from 8183 to 8383;
- the hard-coded `55321` URL and `supabase_db_fitlog_rebuild_20261017` container name in `scripts/backend` and `scripts/ci` followed.

The script refuses to run if any shared-stack reference is left. The 563xx and 564xx ports were already taken by other sessions' disposable stacks, so 573xx was used. Afterwards the project was stopped with `supabase stop --no-backup` (0 `fitlog_pl1_ci` containers left), and the shared stack's 11 containers stayed up throughout.

Log: [dry-run-stack.log](dry-run-stack.log).

| Step | Result |
|---|---|
| `pnpm install --frozen-lockfile --strict-peer-dependencies` | exit 0 |
| `pnpm exec supabase start > /dev/null` | exit 0 in 40 s, with cached images. A hosted runner pulls them cold, so expect a few minutes there |
| `backend-ci.mjs replay` | `All 15 migrations (20261017161031 to 20261025234317) are recorded as applied …, and no other`, exit 0 |
| `backend-ci.mjs diff` | `supabase db diff found no difference between the replayed schemas (public, private, storage) and a fresh shadow replay of every migration …`, exit 0 |
| `backend-ci.mjs lint` | `No schema errors found`, then `supabase db lint found no warning or error in public, private …`, exit 0 |
| `pnpm backend:test` · unit tests | 37 of 39. The **two failures are caused by this dry run**: `verify-contracts.test.mjs` tests 20 and 23 assert the real `55321` URL and the real `project_id`, which this clone moved on purpose. On the real repository both pass (below) |
| `pnpm backend:test` · the seven integration commands, run one by one ([dryrun-verify.sh](dry-run-scripts/dryrun-verify.sh), [dry-run-verify.log](dry-run-verify.log)) | All exit 0: `SQL sources verified: 15 migrations (15 unchanged since 5255e355…)`, then `Local backend`, `Gym`, `Freeze projection` and `Freeze integration` passed, `private.contracts matches …`, and the `training.v1 SQL check passed` |

### 3. `pnpm backend:test` as designed, on the shared local stack

Run in the worktree, unchanged: exit 0, `# tests 39`, `# pass 39`, `# fail 0`, and the same seven result lines. This is the only command run against the shared stack.

## Hosted-runner prerequisites checked

- **No `rtk` in CI paths.** `git grep -n rtk -- scripts` returns nothing, and neither the workflows nor `package.json` scripts call `rtk`. QA-1's fix holds.
- **Supabase CLI on Linux.** `node_modules/.bin/supabase` points to `supabase/dist/supabase.js`, which runs the binary from the platform package `@supabase/cli-<platform>`. The lockfile holds `@supabase/cli-linux-x64@2.121.0` (`os: [linux]`, `cpu: [x64]`, `libc: [glibc]`), which ubuntu-latest matches. No postinstall download is needed, and there is no global `supabase` on this machine to hide a gap (`command -v supabase` is empty).
- **Docker.** ubuntu-latest hosted runners ship Docker; the job needs no setup action for it.

## What this does not prove

- That GitHub's runners do the same. Only the hosted runs (box 1) prove that.
- The cold image pull time on a hosted runner.
- The `check` job's 15-minute limit on a hosted runner. Locally the steps together took well under that.
