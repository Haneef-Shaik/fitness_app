# PL-1 attempt 3 · Why the hosted `backend` job failed at `db diff`, and the fix

| Field | Value |
|---|---|
| Hosted failure | Backend replay run 46941551912 on `main` `2422e52`. Steps 1–12 passed. Step 13, `node scripts/ci/backend-ci.mjs diff`, exited 1. The only public annotation was "Process completed with exit code 1" |
| Date | 3 December 2026 |
| Branch | `plan/pl-1-backend-diff`, from `main` `af4027a` |
| Machine | macOS arm64 with OrbStack (Docker 29.8.2, linux/arm64). The Linux runs used `node:22-bookworm` (glibc, like ubuntu-latest) with `--network host`, the host Docker socket, the lockfile's `@supabase/cli-linux-arm64@2.121.0`, and `CI=1` and `GITHUB_ACTIONS=true` |

## Cause

Supabase CLI 2.121.0 prints the one-line JSON summary (`{"diff":…}` for `db diff`, `{"results":…}` for `db lint`) **only when it detects an AI agent**. It detects one from variables such as `CLAUDECODE`, `AI_AGENT` and `CODEX_*`; the `--agent auto|yes|no` flag overrides the detection.

- **Every earlier local run had such a variable.** That covers AR-1's recorded runs (Codex) and PL-1 attempt 2's dry run (Claude Code). So the summary was always there locally.
- **A GitHub runner has none.** So the CLI printed only text (`No schema changes found`), and `backend-ci.mjs diff` correctly failed closed: `found 0 JSON results with "diff"`.
- **`db lint` would have failed the same way.** It never ran on the hosted job, because the step before it had failed.

None of the coordinator's other candidates (amd64 vs arm64, the shadow port, the image `db diff` pulls, extension differences, Linux printing differently) was needed to explain it. The schema itself was clean throughout.

## Evidence

All Linux runs used a **disposable** project in a scratch clone: `project_id` `fitlog_pl1_linux_20261203`, ports 573xx. They never touched the shared `fitlog_rebuild_20261017` stack, whose 11 containers stayed up throughout. Afterwards the project's volumes and network were removed by name. `supabase stop` inside the container exits 1 with Debian's old Docker CLI, so they were removed by hand.

1. **The hosted failure, reproduced: the Linux CLI with no agent variable** ([linux-repro.sh](linux-repro.sh), [log](linux-repro-before-fix.log)).
   - The start passed and the replay passed: `All 15 migrations … and no other`.
   - `diff` exited 1 with `found 0 JSON results with "diff"`. The CLI output ends `No schema changes found` with no JSON line.
   - `lint` exited 1 the same way, with `0 JSON results with "results"`.
   - The new annotations appear in this log, exactly as the hosted run will now print them.
2. **Which flags print the summary** ([linux-variants.sh](linux-variants.sh), [log](linux-flag-variants.log)), all with no agent variable unless stated:

   | Flags | `db diff` | `db lint` |
   |---|---|---|
   | none | no JSON line | no JSON line |
   | `--agent yes` | `{"diff":"",…,"dropStatements":[],"message":"Diff complete."}` | `{"results":[],"message":"db lint"}` |
   | `--output-format json` | the same summary | the same summary |
   | `--output-format json --agent no` | the same summary | the same summary |
   | none, with `AI_AGENT=1` in the environment | — | `{"results":[],"message":"db lint"}` |
   | `--output-format json --agent no`, with `AI_AGENT=1` and `CLAUDECODE=1` | exactly one summary line | exactly one summary line |

   The last row shows the fixed arguments behave the same inside an agent session, with no doubled summary.

3. **After the fix: the Linux CLI with no agent variable, from empty** ([log](linux-repro-after-fix.log)). `replay`, `diff` (`found no difference …`) and `lint` (`found no warning or error …`) all exit 0.
4. **The rest of `pnpm backend:test` on Linux with no agent variable** ([linux-backend-test.sh](linux-backend-test.sh), [log](linux-backend-test-after-fix.log)).
   - `check-sql-sources` and the six integration commands all pass.
   - The unit tests give 37 of 39. Tests 20 and 23 assert the real `55321` URL and `project_id`, which the disposable clone moved on purpose; they pass in the real repository.

## Fix

`scripts/ci/backend-ci.mjs` now runs both checks with `--output-format json --agent no`.
- `--output-format json` asks for the summary explicitly.
- `--agent no` stops a developer's or an agent's environment from changing the output, so local runs now behave like CI.

The test `diff and lint confirm the local stack, then run the pinned CLI as argument arrays` pins both argument arrays. It failed before the change (`not ok 16`) and passes after.

## Diagnosability (the coordinator's task 1)

Inside GitHub Actions, `backend-ci.mjs` and `workflow-guard.mjs` now also print annotations:
- **Errors:** each problem becomes one `::error title=PL-1 <script> <command>::…` annotation, capped at 10 per step;
- **CLI output:** a failed `diff` or `lint` adds one `::warning` holding the CLI's last 60 lines.

Each line is:
- redacted: connection passwords, JWTs and `sb_` keys are removed;
- escaped as `@actions/core` escapes (`%25`, `%0D`, `%0A`, and `%3A`/`%2C` in the title);
- cut to 4000 characters at a whole escape.

So a failure can be read from the public annotations API.

**After review:**
- The CLI-output warning now keeps the **end** of the output, where the error is, and counts what came before it.
- A failed CLI run's problem now names the CLI's own `{"_tag":"Error"}` code and message. In JSON mode the CLI prints that only on stdout.
- Text written to the log is redacted, and any line the runner would read as a workflow command (`::…`, `##[…`) is marked with `| `. So CLI output or diff SQL can no longer silence the annotations with `::stop-commands::`.
- Titles over 200 characters are refused, so no line can pass the cap.

All 24 mutants of this code and of the argument fix are killed ([mutation-annotations.log](mutation-annotations.log)).
