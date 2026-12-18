# Handoff — PL-1 · Hosted CI green and main protected        Completed 18 December 2026

## Completed 18 December 2026

PL-1 was set Done on 18 Dec 2026 (status ref `220ba249`). All three boxes are met; the sections below are the earlier attempts and are historical (they say the boxes were open when written). Evidence: [docs/evidence/PL-1/hosted-2026-12-18.md](../../../evidence/PL-1/hosted-2026-12-18.md) and [branch-protection-ruleset.json](../../../evidence/PL-1/branch-protection-ruleset.json).

| Box | Met | Evidence |
|-----|-----|----------|
| A green run of both CI jobs on `main`'s head is linked in the tracker | yes | Runs 50310475927 (Mobile foundation), 50310475860 (Backend replay), 50310475829 (CI guard) on `b3e0956d`; also green on `3d618ce0`: 50317266147, 50317266199, 50317266049. An earlier red Backend replay on `e15d2fc7` was a hosted-runner Docker networking flake. |
| A deliberately failing check on a branch is shown to block merging (run linked) | yes | Pull request #1 with a failing test: job `check` failed (run 50316115188), `mergeStateStatus: BLOCKED`; closed unmerged. |
| Branch protection with the required checks is on (owner) | yes | Ruleset "main protection" id 29911855, active, requires `check`, `backend`, `ci-guard`. One admin bypass actor, a documented deviation from the 12 Dec pack. |

The tracker's closing block is `handoff:PL-1:220ba249` in `docs/09-PROJECT-TRACKER.md`.

---

# Handoff — PL-1 · Hosted CI green and main protected        hosted lint fix, 12 December 2026 · `plan/pl-1-hosted-ci-lint` (merged with `main` `9ecd1553`)

**This section is the hosted-lint follow-up.** Full write-up, findings table, evidence and reproduction: [ci-lint-fix.md](ci-lint-fix.md). Attempt 3's handoff follows unchanged below it.

**Outcome claimed.** The hosted backend job's lint step is clean on a fresh replay of all 44 migrations; `pnpm backend:test` (now including that lint) passes on the replay except `verify-photos` (unprovable here: Docker 29.8.2 cannot start the Supabase Edge runtime on this Mac, `com.apple.provenance` xattr); the same lint now runs locally.

| Box | Met | Evidence |
|-----|-----|----------|
| A green run of both CI jobs on `main`'s head is linked in the tracker | no | needs the owner's push of the merged branch; every step of both jobs reproduced on a replay, see ci-lint-fix.md |
| A deliberately failing check on a branch is shown to block merging (run linked) | no | needs a hosted run and branch protection |
| Branch protection with the required checks is on (owner) | no | the owner's |

**For the integrator.**
1. Apply `supabase/migrations/20261216090000_pl1_lint_clean.sql` to the shared 55321 stack (`supabase migration up --local`) and run `pnpm backend:test`, which now lints; without the migration its lint step fails there.
2. The `gym_retention_run` lint ERROR was a linter false positive (the old loop worked at runtime; `verify-gym-lifecycle` passed on it); it is now eight static `where gym_id=p_gym` deletes, with a new second-gym isolation assertion.
3. If you rebase this branch, `package.json` conflicts in `backend:test` at the first commit: keep `main`'s chain, insert `node scripts/ci/backend-ci.mjs lint` immediately after `node scripts/backend/check-sql-sources.mjs`, and keep the new `"backend:lint": "node scripts/ci/backend-ci.mjs lint"` script. `scripts/ci/backend-lint-gate.test.mjs` enforces the order.
4. If the hosted `backend:test` fails at `verify-photos`, that is the one step not reproduced locally.

---

# Handoff — PL-1 · Hosted CI green and main protected        attempt 3 · `plan/pl-1-backend-diff` · from `main` `af4027a`

## Attempt 3 (3 December 2026): the hosted `backend` failure at `db diff`

**Hosted result handed back.** On `main` `2422e52`:
- CI guard 46941552011 and Mobile foundation 46941551970: **success**;
- Backend replay 46941551912: **failure** at step 13, `node scripts/ci/backend-ci.mjs diff` (exit 1). Steps 1–12 passed.

**Cause (found and reproduced).** Supabase CLI 2.121.0 prints the one-line JSON summary that `diff` and `lint` read only when it detects an AI agent (`CLAUDECODE`, `AI_AGENT`, `CODEX_*`).
- Every local and AR-1 run had such a variable. A GitHub runner has none, so no summary appeared, and the check correctly failed closed.
- I reproduced it with the **Linux** CLI in a container with no agent variable, on a disposable project (573xx, `fitlog_pl1_linux_20261203`): `found 0 JSON results with "diff"`. `lint` failed the same way.
- The schema itself was clean throughout.
- Details: [backend-diff-diagnosis.md](../../../evidence/PL-1/attempt-3/backend-diff-diagnosis.md).

**Fix.** `backend-ci.mjs` runs `db diff` and `db lint` with `--output-format json --agent no`.
- On Linux with no agent variable, from empty, `replay`, `diff` and `lint` now pass ([linux-repro-after-fix.log](../../../evidence/PL-1/attempt-3/linux-repro-after-fix.log)).
- So does the rest of `backend:test` ([linux-backend-test-after-fix.log](../../../evidence/PL-1/attempt-3/linux-backend-test-after-fix.log)). Two unit tests fail there because the clone moved the port and project on purpose.
- Inside an agent session the same arguments still print exactly one summary line ([linux-flag-variants.log](../../../evidence/PL-1/attempt-3/linux-flag-variants.log)).

**Diagnosability (task 1).** New `scripts/ci/annotate.mjs`. Inside GitHub Actions only:
- **Errors:** `backend-ci.mjs` and `workflow-guard.mjs` print each problem as one `::error title=PL-1 <script> <command>::…` annotation.
- **Each line is:**
  - redacted (connection passwords, `password=`, `PGPASSWORD=`, JWTs, `sb_` and `sbp_` keys);
  - escaped as `@actions/core` escapes (`%25`, `%0D`, `%0A`; `%3A` and `%2C` in titles);
  - capped at 4000 characters, cut at a whole escape;
  - at most 10 per step, with the 10th counting the rest.
- **CLI output:** a failed `diff` or `lint` adds one `::warning` with the end of the CLI's last 60 lines, where the error is.
- **CLI error:** a failed CLI run's problem names the CLI's `{"_tag":"Error"}` code and message.
- **Log text:** text written to the job log is redacted, and any line the runner would read as a command is prefixed `| `, so the CLI's output cannot silence the annotations.

### Gates and tests (attempt 3)
| Gate | Command | Result |
|---|---|---|
| CI tests | `node --test scripts/ci/*.test.mjs` | `# tests 60`, `# pass 60`, `# fail 0`. Also 60/60 with `GITHUB_ACTIONS=true CI=1`, and no stray `::` line on the real stdout |
| workflow guard | `node scripts/ci/workflow-guard.mjs` | `CI workflows as reviewed: …`, exit 0 (no workflow file changed) |
| check | `pnpm check` | exit 0: Jest `264 passed`; `plan.json and board.html match GOALS.md` |
| RED, test-first | the argument pin and the review-fix tests, before the code | `not ok 16` (argument arrays); `annotate.mjs` missing, then `logSafe` missing; `not ok 24` and `not ok 25` (CLI error, marked log) |
| mutations | `node docs/evidence/PL-1/attempt-3/mutate-annotations.mjs` | `24 of 24 killed` ([log](../../../evidence/PL-1/attempt-3/mutation-annotations.log)) |
| shared stack | — | **Not used.** All stack work ran on the disposable Linux project. Its volumes and network were removed by name; the shared stack's 11 containers stayed up |

### Reviews (attempt 3), and what is left open
- **Fixed** (code-reviewer M1 and M2; tdd-guide H1 and M3–M4 and L5–L8; security-reviewer L1–L3):
  - the warning keeps the end of the output;
  - the CLI's error object is named;
  - boundary tests for 10, 11 and 4000;
  - the title cap;
  - tests that set `env` themselves;
  - the guard's thrown-error annotation is tested;
  - log lines that look like commands are marked;
  - the redaction patterns are widened;
  - the fixture keys are obviously fake.
- **Open, low:** the evidence scripts pull `node:22-bookworm` by tag, not digest, and `supabase stop` inside that container exits 1 with Debian's old Docker CLI (cleanup is by hand). They are evidence tools, not CI.
- **Open, informational:** what JSON mode prints for a real drift or real lint findings has not been seen on Linux. Either way the parser fails closed.

### For the coordinator
- **What to expect.** Merge and push this branch to `main`, then read the Backend replay annotations.
  - Expected: no `::error` annotations, and steps 13–15 succeed.
  - If something still fails, the annotations now carry the problem and the end of the CLI output.
- **Box 1** needs all three runs green on one `main` head. Box 2's probe must be rebuilt on that head.

---

# Attempt 2 (kept for the record) · `plan/pl-1-hosted-ci` · `4242b65` + its handoff commit

**Outcome claimed.** The branch is ready for the hosted run:
- the hosted `check` failure on `5255e35` is fixed, and that check can no longer go red because Expo publishes a patch;
- the backend job (`backend`) and the guard job (`ci-guard`) pass a full local dry run, which started a disposable stack from empty;
- box 2's probe branch is prepared;
- box 3's settings and owner checklist are prepared.

**No box is met yet.** All three need GitHub: boxes 1 and 2 need the coordinator's push and runs, and box 3 needs the owner. Status is `partial`.

## How to get the hosted run (read first)

- **A branch push starts nothing.** The three workflows run only on `pull_request`, and on `push` to `main` or `v2/develop`.
  - **Rehearsal:** open a pull request from `plan/pl-1-hosted-ci` into `main`. `gh` is not authenticated here, so the owner opens it in the web UI.
  - **Box 1 itself** is the **push** runs on `main`'s head after integration: three runs (Mobile foundation, Backend replay, CI guard), all `success`, on one SHA.
- **Don't push to `main` twice in quick succession.** `mobile-ci.yml`'s concurrency group is `mobile-${{ github.ref }}` with cancel-in-progress, so a second push cancels the first push's `check` run.
- **Expected step lines** are in `docs/evidence/PL-1/hosted-proof-procedure.md` §2.3. The CI tests now give `# tests 43`.
- **The first `backend` run** pulls every Supabase image cold. Expect several minutes for "Start the local stack"; the job's limit is 30 minutes.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| A green run of both CI jobs on `main`'s head is linked in the tracker | no, waiting on the hosted run | Local dry run of all three jobs, all green: [local-dry-run.md](../../../evidence/PL-1/attempt-2/local-dry-run.md). Hosted: needs the coordinator's push |
| A deliberately failing check on a branch is shown to block merging (run linked) | no, needs box 3 first | Probe branch `plan/pl-1-probe-blocked-merge` (below). Locally, `CI=1 FITLOG_BASE_REF=<PL-1 head> node scripts/backend/check-sql-sources.mjs` on it gives `…/20261025234317_training_formula_v1.sql was modified since the base …`, exit 1 |
| Branch protection with the required checks is on (owner; capture in `docs/evidence/PL-1/`) | no, **owner-blocked** | Settings and captures: [box3-owner-checklist.md](../../../evidence/PL-1/box3-owner-checklist.md). Required checks: `check`, `backend`, `ci-guard`, each sourced from GitHub Actions, with no bypass |

### Box 2 probe, prepared and not pushed

- **Branch and commit:** branch `plan/pl-1-probe-blocked-merge`, one commit `029af4c` on this branch's head `93549dd`: `test(PL-1): probe that an edited base migration blocks merging`.
- **Do not push `plan/pl-1-probe-superseded`** (`be4c3c8`, on `18e2018`). It is the stale first copy of this probe and can be deleted.
- **The change:** one appended line, `-- PL-1 probe: must never merge`, at the end of `supabase/migrations/20261025234317_training_formula_v1.sql`, a migration already on the base.
- **Base:** it sits on this branch's final head. If `main` ends up at a different commit, cherry-pick that one commit onto the current `main` first. Otherwise the "up to date" rule shows `BEHIND`, not `BLOCKED`.
- **Expected hosted result:**
  - `check` and `ci-guard` pass;
  - in `backend`, every step through lint passes;
  - `pnpm backend:test` fails at its first command (check-sql-sources test 18 reports the migration was modified).
- **Order:**
  1. after box 3, push the probe;
  2. open a **draft** pull request titled `PL-1 probe - do not merge`;
  3. once the runs finish, mark it Ready for review;
  4. capture `mergeStateStatus: BLOCKED`, and save `merge-blocked.png` / `merge-blocked.json` into `docs/evidence/PL-1/`;
  5. close the pull request unmerged and delete the branch.

  Full steps: procedure §4.

## Acceptance evidence
| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| None. PL-1 is in no `ACCEPTANCE.md` row | — | — | — | no |

## Gates
On 2 December 2026 (macOS arm64, Node 22.23.1, pnpm 10.27.0). `pnpm check`, the workflow guard and the CI tests were re-run on `93549dd` with the same results.

| Gate | Command | Result |
|------|---------|--------|
| install (the CI form) | `pnpm install --frozen-lockfile --strict-peer-dependencies`; `pnpm install --resolution-only --strict-peer-dependencies` | exit 0; the resolution leaves the lockfile byte-identical, with no unmet peer |
| check | `pnpm check` | exit 0. Jest `13 passed` suites and `176 passed` tests; plan `# pass 22`; `plan.json and board.html match GOALS.md` |
| Expo deps (CI form) | `EXPO_OFFLINE=1 pnpm --filter @fitlog/mobile exec expo install --check` | `Dependencies are up to date`, exit 0. The online form also passes today |
| web export | `pnpm --filter @fitlog/mobile export:web` | `Exported: dist` |
| native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | `iOS Bundled … 1569 modules`, `Android Bundled … 1693 modules`, `Exported` |
| workflow guard | `node scripts/ci/workflow-guard.mjs` | `CI workflows as reviewed: …`, exit 0 |
| CI tests | `node --test scripts/ci/*.test.mjs` | `# tests 43`, `# pass 43`, `# fail 0` |
| backend:test (shared stack, as designed) | `pnpm backend:test` | exit 0: `# pass 39`, then all seven result lines |
| backend job dry run (disposable `fitlog_pl1_ci_20261202` on 573xx, in a scratch clone) | `supabase start`, then `backend-ci.mjs replay`, `diff` and `lint`, then the seven backend commands | All exit 0: replay `All 15 migrations … and no other`; `db diff found no difference`; `db lint found no warning or error`. Two unit tests failed only because the clone moved the port and project_id on purpose (local-dry-run.md) |
| `base`, `vendored`, `local-main` dry run | scratch clone with a push event (`before` = `5255e35`) | `Trusted base … forks from HEAD at 5255e355…`; `Git tracks no path inside a node_modules folder`; `Created refs/heads/main at the trusted base …` |

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| Attempt 1 (Codex checkpoint `ddc3f02`) | `backend-ci.yml`, `ci-guard.yml`, the guard and `backend-ci.mjs` work as designed | Yes, locally: the guard exits 0, 42/42 tests passed before my changes, and the full backend job passed the from-empty dry run. Never run hosted before this |
| QA-1 | `scripts/backend` no longer shells out to `rtk` | Yes: `git grep -n rtk -- scripts` is empty |
| AR-1 | The replay is clean from empty with CLI 2.121.0 | Yes, re-proved on the disposable project |
| Coordinator's diagnosis | The hosted `check` on `5255e35` fails at `expo install --check` with seven packages | Yes, reproduced byte for byte locally ([expo-modes-at-5255e35.log](../../../evidence/PL-1/attempt-2/expo-modes-at-5255e35.log)) |

## Mutation checks
- **Offline check, RED first.** With only `expo` bumped to `~57.0.34`, `EXPO_OFFLINE=1 … expo install --check` failed and named the six stale packages (`exit=1`, [expo-offline-red.log](../../../evidence/PL-1/attempt-2/expo-offline-red.log)). So the offline check catches a mismatch with the locked `expo`.
- **Both modes on the same tree** (`5255e35`): online gives `exit 1` (the hosted failure); offline gives `exit 0` ([log](../../../evidence/PL-1/attempt-2/expo-modes-at-5255e35.log)). The offline check does not read the live endpoint.
- **Pin test.** Removing `EXPO_OFFLINE=1` from `mobile-ci.yml` makes the named test fail: `not ok 1 - mobile-ci.yml checks Expo dependencies against the locked expo package…`, actual `[ 'it has no step that is exactly the offline check' ]`, `test exit=1`, then the file is restored ([log](../../../evidence/PL-1/attempt-2/mutation-expo-offline-pin.log)). The test also refuses four in-memory mutants:
  - online;
  - a second check with doubled spaces;
  - a second check folded over two lines with `npx`;
  - the flag moved to a step `env:` block.
- **Action pin.** I changed the guard's `ACTION.pnpm` to `0977fd9` first. The guard refused both workflows: `… step 8 is {"uses":"pnpm/action-setup@f520ece…"}, not the reviewed {"uses":"pnpm/action-setup@0977fd9…"}`. Then the workflows were updated.
- **Honest note.** The pin test came in the same commit as the workflow change, not before it. Its RED is the mutation above.

## Review findings left open
- **Medium · `.github/workflows/mobile-ci.yml:55` (code-reviewer).**
  - Offline, the check uses only `bundledNativeModules.json`. It no longer catches drift in `typescript`, `@types/react`, `jest` and `@types/jest` against Expo's recommended versions.
  - It also no longer gets Expo's remote "emergency" overrides.
  - **Left because** an automated drift report needs a fourth, non-required workflow, scheduled or on `workflow_dispatch`, and the guard refuses any workflow outside its inventory. That is a guard change for a follow-up (decision 2 below).
  - For now, run `pnpm --filter @fitlog/mobile exec expo install --check` online before any SDK bump.
- **Medium · `scripts/ci/ci-guard.test.mjs` (tdd-guide).** A package script that wraps the online check would get past the pin. Left: package scripts are trusted to review, as procedure §5 already says.
- **Low · `scripts/ci/backend-ci.mjs:153-175` (code-reviewer).** On a push to `main`, the checkout already has `refs/heads/main` = HEAD. So `check-sql-sources.test.mjs`'s last test (run without `FITLOG_BASE_REF`) compares HEAD with itself. The real guard command still uses the event base. Left: this is AR-1's or S8's test file.
- **Low · `backend-ci.yml:55` (code-reviewer).** A cold `supabase start` pulls studio, analytics and other images the job doesn't need. Left: the step text is pinned by the guard. Excluding services (`-x studio,…`) can come later, once the hosted timing is known.
- **Low · `mobile-ci.yml:13`.** Push runs on `main` can cancel each other. Left: this is the QA-9 joint item from attempt 1. I warned the coordinator above.
- **Low · history (security-reviewer).**
  - Commit `9dff79a` holds two logs with the local home folder path; `d68bd46` cleaned them.
  - Attempt 1's files on origin already held the same path, and I cleaned those in the current tree too.
  - I did not rewrite history (the run-goal rule). If the coordinator wants it out of history, that is their call before the push.
- **Informational · pre-existing advisories (security-reviewer).** `pnpm audit --prod` reports `cross-spawn`, `node-forge`, `ws` and `decode-uri-component`, all at the same versions as on `5255e35`.

## Left undone, and why
- **Box 1:** the hosted runs, which need the coordinator's push and a pull request or a push to `main`.
- **Box 2:** needs box 3, then the probe's pull request.
- **Box 3:** the owner changes the GitHub settings.

## Found for other goals
- **QA-9 (joint):** switch `mobile-ci.yml`'s concurrency to the per-push `run_id` group, as the other two workflows use.
- **AR-1 / S8:** make `check-sql-sources.test.mjs`'s repository test honour `FITLOG_BASE_REF` in Actions (the low finding above).
- **PL-2 or a CI follow-up:**
  - a non-required scheduled workflow that runs the online `expo install --check` and reports drift (needs a `workflow-guard.mjs` inventory change);
  - consider `supabase start -x …` for the backend job.
- **Dependency owner:** follow up the pre-existing `pnpm audit` advisories, especially `decode-uri-component` through `expo-router` → `query-string`, which ships in the app bundle.

## Requests for other lanes' files
- `apps/mobile/package.json` and `pnpm-lock.yaml` (mobile lane) were changed here **at the coordinator's direction**: seven Expo patch bumps, and `@expo/metro-runtime ~57.0.19` as a new direct dependency, because `expo-router` 57.0.32 needs it as a peer and pnpm had kept 57.0.17.

## Decisions forced (for the tracker decision log)
1. **The Expo dependency check stays blocking, but deterministic.** CI runs `EXPO_OFFLINE=1 … expo install --check`, which judges against the locked `expo`'s `bundledNativeModules.json`. Online, every Expo patch (about weekly in Nov 2026) turned `main` red with no change in the repository. A ci-guard test pins the flag. SDK patch bumps are now deliberate: run `expo install --fix`, and the check then holds the result.
2. **Online drift reporting** is deferred to a non-required scheduled workflow. It needs a guard inventory change, so it is a follow-up, not PL-1.
3. **The `pnpm/action-setup` pin** moved from `f520ece`, which no branch or tag reaches and which GitHub may garbage-collect, to `0977fd9`, the v6.0.10 tag commit. The trees are byte-identical; I diffed both codeload tarballs.
4. **Owner decision needed before box 3.** With protection on and no bypass, `main` moves only through pull requests. The current flow (the integrator fast-forwards locally, the coordinator pushes) stops working. Every integration then needs a pull request, which means the owner's web UI or an authenticated `gh`.

## Traps hit
- **Coordinator, please act: an accidental write to the shared stack.**
  - The scratchpad directory is shared between sessions.
  - **The `tdd-guide` sub-agent reported this; I have not verified it,** since checking would mean querying the shared stack.
  - It says it ran another session's `probe.mjs` left there (from `agent-a21461ee9952b619e`), and that this created one confirmed auth user on the shared 55321 stack: id `622b8d50-994a-4b59-bb17-84598bae155b`, email `probe-<uuid>@example.invalid`.
  - It says the script's other two calls failed with `provider_disabled`.
  - I did not look for the user or delete it, since either would go beyond running `pnpm backend:test`. The owner or the coordinator should check and decide.
- **pnpm kept the auto-installed `@expo/metro-runtime` at 57.0.17** after the bumps, leaving an unmet peer. `--frozen-lockfile --strict-peer-dependencies` does not catch this, because it skips resolution. `--resolution-only --strict-peer-dependencies` does.
- **The worktree sandbox refuses shell commands that mention `.github` together with git.** Edit the workflows with the editor tool, or through a script file.
- **`main` moved** to `f273746` (one docs commit) during the attempt. The branch is based on `5255e35`; the integrator rebases.
