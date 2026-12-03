# Handoff — QA-2 · Reconcile the docs with the code        attempt 2 · `plan/qa-2-docs-reconcile` · HEAD is the commit that adds this file (read it with `git log -1`)

**Outcome claimed.** Every current document, agent and plan skill agrees with `main` and record 003:
a scripted search of all tracked files finds no stale path, command or document that is not fixed,
accurate or labelled historical, and every command in docs/23 §7 and the skills ran as written.

Attempt 1's long handoff (Codex-supervised phases 1–14) is in git history:
`git show 796d8a8:docs/plan/runs/QA-2/handoff.md`. This attempt adopted its three commits by merge
(`9783ca6`) and finished the work.

## Done when

| Box | Met | Evidence |
|-----|-----|----------|
| `docs/evidence/QA-2/stale-paths.md` records the search (`services/api`, `uv run`, `jest.config.js`, `docs/1[0-9]-`, `Maestro`, `config.py` …) and every hit is fixed or labelled historical | yes | [stale-paths.md](../../../evidence/QA-2/stale-paths.md) §1–§2: 20 patterns (the six named, plus `alembic`, `pytest`, `pydantic`, FastAPI, Sentry, old invariant ids, Python tooling, `v2/develop`, `status.mjs next`, v1 folders, short and bare removed-doc names, docker/make/detox, the v1 docs and scripts) over all 916 tracked files after the integrator's rebase onto `main` `2422e52`. `node docs/evidence/QA-2/tools/stale-search.mjs . <git ls-files> --max 98` → `98 hit line(s) in 34 file(s)`, exit 0; each hit has a row (fixed, accurate, or labelled historical, with the label's location). §4: `path-check.mjs … --max 86` → `checked 719 path tokens and links in 31 files; unresolved 86`, every one classed. The post-rebase pass (§1) fixed the CI `v2/develop` trigger in place and removed two false-positive pattern matches. `node docs/evidence/QA-2/tools/selftest.mjs` → `selftest passed: 20 patterns each report their planted line; both tools fail past --max` |
| The tracker states that the board owns goal status and [ACCEPTANCE.md](../../ACCEPTANCE.md) owns acceptance results | yes | `docs/09-PROJECT-TRACKER.md:10` "Goal status · **Owned by the plan board** … This tracker does not hold goal status"; `:11` "Acceptance results · **Owned by plan/ACCEPTANCE.md** … This tracker does not hold acceptance results"; prose `:17-19`. Also `docs/README.md` table |
| Every command in docs/23 §7 and in the skills runs on `main` as written | yes | [commands-2026-12-02.md](../../../evidence/QA-2/commands-2026-12-02.md): every command in docs/23 §7, the four plan skills and the plan agents, with its result line. Read-only ones ran for real; `status.mjs set` forms ran against a throw-away copy of `scripts/plan` + `docs/plan` (real status files hashed unchanged); integrate-goal's `rebase`, `merge --ff-only`, `set done`, `add`/`commit`, `worktree remove`, `branch -d` and `rebase --abort` ran in a disposable clone whose `main` was the live `f273746`. Not run: `git push` (forbidden, and the skill itself says not to without `config.json`) and `status.mjs next` (the skills say never to run it while the dispatch lacks it, `status.mjs:103-109`). One skill line's explanation was wrong (integrate-goal step 7's `branch -d` refusal); fixed, and its new read-only checks were run |

## Acceptance evidence

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|------------|----------------------------------|--------|----------|-------------------|
| None | — | — | `status.mjs show QA-2` lists no ledger row | No |

## Gates

| Gate | Command | Result |
|------|---------|--------|
| Standard check (re-run 3 Dec, after the post-rebase pass) | `pnpm check` | exit 0: domain `# pass 37`, mobile `Tests: 176 passed, 176 total` (13 suites), planner `# pass 22`, `plan.json and board.html match GOALS.md` |
| Backend (not required: no backend path changed; run for box 3) | `pnpm backend:test` | exit 0: `# pass 39 / # fail 0`, `SQL sources verified: 15 migrations (15 unchanged since main@5255e355cd6e, 0 new) …`, member, gym, freeze-projection, freeze and contract suites passed, `training.v1 SQL check passed …` (shared stack 55321, read-only as designed) |
| Native export (not required; run for box 3) | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0: `iOS Bundled … (1546 modules)`, `Android Bundled … (1693 modules)`, `Exported: .expo/export-native` |
| CI guard tests (PL-1's files, edited in the post-rebase pass) | `node --test scripts/ci/*.test.mjs`; `node scripts/ci/workflow-guard.mjs` | `# tests 43 / # pass 43 / # fail 0`; `CI workflows as reviewed: backend-ci.yml (job backend), ci-guard.yml (job ci-guard) and mobile-ci.yml (job check) …`, exit 0 |
| Plan check | `node scripts/plan/build.mjs --check` | exit 0 (GOALS.md and ACCEPTANCE.md unchanged) |
| Rebased onto live `main` | in the disposable clone: `git -C <wt> rebase main` onto `f273746`, then `pnpm install --frozen-lockfile && pnpm check` | `Successfully rebased …`; check exit 0, same counts |

## Inherited and used

| From | Claim | Held? |
|------|-------|-------|
| Attempt 1 | The historical `.claude/` patch and F1 are applied (`173eff0`), F2 too (`796d8a8`) | Yes: `git apply -R --check` passes for F2; F1 and the historical patch fail only where later patches rewrote their hunks. Nothing left to apply |
| Attempt 1 | The tracker, docs/README, 22, 23, RESET-BASELINE, 001–003, PROGRESS, plan/README, SESSION-PROMPT, INBOX and ORCHESTRATOR are reconciled | Yes, re-checked by the fresh scripted search and path check rather than by its records |
| Attempt 1 | F1 and F2 together state the consent-event rule | **No**: they contradicted each other (only the erasure job may delete vs. any deletion, even the erasure job's, is a finding). Fixed: one rule following 003 §3.3 as frozen, with R-4 open |
| Attempt 1 | Its proposed integrate-goal "precondition 4" (tolerated untracked sets, ignored-file collisions, second `MAIN_BEFORE` check) | Not adopted: it changes integration semantics rather than correcting a stale command. Left for the orchestrator (below) |
| QA-1, AR-1 | Done | Yes (`status.mjs show QA-2`: `QA-1 (Done), AR-1 (Done)`) |

## Mutation checks

- **Search self-test → the S13 `.venv` alternative removed** (the first version's `\b\.venv` could
  never match): on a copy, `node selftest.mjs` fails with
  `AssertionError [ERR_ASSERTION]: S13 reports its planted line "source .venv/bin/activate"`.
- **`--max` guards**: the self-test asserts `stale-search --max 0` and `path-check --max 2` exit 1
  on planted hits.
- **`status.mjs set … done` with an open need** (the refusal integrate-goal and run-goal rely on):
  `MB-2 cannot be Done: MB-1, CT-1 are not Done …`, exit 1; `MS-0` likewise.

## Review findings left open

`code-reviewer`, `security-reviewer` and `tdd-guide` ran on `git diff main...HEAD`. No critical or
high finding. Fixed: security location rule narrowed to visits (Medium) → restored to all member
coordinates; input "boundary" naming client Zod → server checks; run-goal absolute path → `show`
only; verify-goal skip list → matches tdd-guide; integrate-goal diagnostic → two checks with exit
codes; search `.venv` bug, narrow patterns, no exit code → fixed, widened, `--max`, self-test.
Left:
- Medium · `docs/plan/SESSION-PROMPT.md:10-83` · the privacy override has no retirement step.
  Its own conditions end it once QA-2 is merged and P3/P3b pass on `main`; deleting the section is
  a later plan-docs change (request below).
- Medium · `.claude/skills/run-goal/SKILL.md:48-50` · "keep a coordinator-named branch" called a
  practice docs/23 leaves open. Kept: docs/23 §6 itself says "Keep that name; do not apply
  run-goal's `git branch -m` rename to it"; only the wider rule change is left open there.
- Medium · `docs/implementation/PROGRESS.md:19` · attempt 1 mapped the contracts line to
  `[AR-1, MB-2, MB-3, MB-5, MB-6]`. Kept, because with `[AR-1]` alone the derived-view rule would
  tick a line whose write-time schema assertion is still open; recorded as a decision below.
- Low · `docs/09-PROJECT-TRACKER.md:29,35` · *Current state* is a dated 27 October snapshot (it
  says so, and points to `status.mjs summary`); DS-3 is Done since.
- Low · run-goal, integrate-goal, SESSION-PROMPT · absolute `/Users/Adya/…` paths; already on
  `main`, single-machine project.
- Low · `.claude/agents/security-reviewer.md` · could also name staff-only member notes/tags,
  offer-status-only visibility, scope before replay lookups, audited sensitive reads, adult-only
  linking (003 §6, §4.3). Additions, not reconciliation.
- Low · `.claude/skills/run-plan/SKILL.md:40-49` · step 2's resume/start bullets lack an explicit
  "advisory: report only" (the *Modes* rule already governs; pre-existing).
- Low · commands record · integrate-goal step 2's `backend:test` and export ran in the worktree,
  not in the rebased clone (the content differs only by the rebase onto `f273746`, which adds no
  backend or app change); docs/23 §10's `ready --lane`, `ledger --open` and `serve.mjs` are outside
  §7 and the skills.

## Left undone, and why

Nothing in the card's scope.

## Found for other goals

- **DS-1** (`docs/plan/GOALS.md:419`): *Existing work* says `scripts/generate-palette.ts`; the file
  is `apps/mobile/scripts/generate-palette.ts`.
- **PL-1**: its evidence and handoff (`docs/evidence/PL-1/hosted-proof-procedure.md:21` and others)
  describe the triggers as `[main, v2/develop]`; they are `[main]` since QA-2's post-rebase pass.
  The files are dated records, so they were labelled, not edited.
- **Orchestrator**: attempt 1's integrate-goal precondition-4 proposal (tolerated untracked paths,
  ignored-file collisions at `merge --ff-only`, a `MAIN_BEFORE` re-check before the fast-forward)
  is in `docs/evidence/QA-2/stale-paths-attempt-1.md` §20–§21 if it is wanted.

## Requests for other lanes' files

- S1: none left. The coordinator authorised QA-2 to change the `v2/develop` trigger in S1's three
  workflows, `scripts/ci/workflow-guard.mjs` and two test files; done, with the 43 CI tests green.
- Plan owner: the DS-1 path above; after QA-2 is Done and P3/P3b pass on `main`, delete
  SESSION-PROMPT's *Privacy override* section.

## Decisions forced (for the tracker decision log)

- PROGRESS's contracts line is open until MB-2, MB-3, MB-5 and MB-6 are Done too (attempt 1).
- Dated records (`docs/evidence/`, `docs/plan/runs/`, the handoff log, EXECUTION.md, archived owner
  packs, status `note` fields, Done goals' cards) are historical as a whole (`docs/README.md`).
- `security-reviewer`: the erasure job deleting the erased account's own consent events follows
  003 §3.3 and is not by itself a finding; settling R-4 either way is.

## Integration note

- The rebase drops this branch's adopting merge (`9783ca6`) and replays the content commits in
  order. `7a5a051` adds a comment to `.github/workflows/mobile-ci.yml` and `98e1a8d` reverts it, so
  the pair nets to zero on that file. If PL-1 (Running, owns the file) lands first and the replay of
  `7a5a051` conflicts there, the right resolution is `main`'s version of the file. `.gitignore`
  `:1` and `:27` carry the same, smaller risk if another goal edits those lines.
- `main` moved from `5255e35` to `f273746` during this attempt; the rebase onto `f273746` was clean
  in the disposable clone.
- **Post-rebase pass (3 December).** The integrator rebased this branch onto `main` `2422e52`
  (tip `9f40dc1`) and refused because the recorded search found 119 hits against `--max 90`. This
  pass works on `9f40dc1` without another rebase: 8 hits fixed in place (the `v2/develop` trigger),
  13 false positives removed from the patterns (x264 `I16..4` logs, existing `dry-run-scripts/` links),
  8 labelled or accurate. New maxima: `--max 98` (search) and `--max 86` (path check).

## Traps hit

- The RTK hook compresses `git` and `grep` output; use `rtk proxy …` for evidence.
- After a rebase, `git branch -d` refuses a merged branch whose upstream still points at the old
  commits.
- From a worktree, `status.mjs` reads the worktree's snapshot (`list --state running` is empty
  there); live state is only in the main checkout's copy.
