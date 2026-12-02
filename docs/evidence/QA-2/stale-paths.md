# QA-2 box 1 — stale paths, commands and documents: the search and every hit

**Date:** 2 December 2026 · **Attempt:** 2 · **Branch:** `plan/qa-2-docs-reconcile` (`main` `5255e35`
plus attempt 1's three commits and attempt 2's fixes).
**Attempt 1's record** (its searches S1–S10 and sections §1–§21, which the other attempt-1 files in
this folder cite) is kept unchanged as [stale-paths-attempt-1.md](stale-paths-attempt-1.md). This
file replaces it as the current, self-contained record.

## 1. What was searched, and how

**Every tracked text file in the repository** (`git ls-files` at this branch's last commit, 563 files; lockfile and binary
media skipped), not only the card's named files. The search is a script, so the verifier can re-run
it from the repo root:

```bash
git ls-files > /tmp/qa2-files.txt
node docs/evidence/QA-2/tools/stale-search.mjs . /tmp/qa2-files.txt --max 90           # hits per file
node docs/evidence/QA-2/tools/stale-search.mjs . /tmp/qa2-files.txt --lines --max 90   # every hit line
node docs/evidence/QA-2/tools/selftest.mjs                                             # the tools can fail
```

Result on this branch: `90 hit line(s) in 29 file(s)`, every one dispositioned in section 2. With
`--max 90` a re-run exits 1 as soon as a new reference appears. The 90 here and the 87 in
section 4 measure **this branch's tree**. Once QA-2 is integrated, its handoff is appended to the
tracker's handoff log and quotes these terms, and later goals add dated records too; those hits fall
under the docs/README *Dated records* rule, so a later re-run should raise `--max` after checking
that every new hit is in a dated record. `selftest.mjs` plants one stale line
per pattern in a throw-away folder and checks each is reported, that current names are not, and that
`--max` makes both tools exit 1: `selftest passed: 20 patterns each report their planted line; both
tools fail past --max`. **Mutation check:** with S13's `.venv` alternative removed (the bug the
review found in the first version, where `\b\.venv` could never match), the self-test fails with
`AssertionError [ERR_ASSERTION]: S13 reports its planted line "source .venv/bin/activate"`.

| # | Pattern (case-insensitive where marked) | Looks for |
|---|---|---|
| S1 | `services/(api\|worker\|web)` | the removed v1 services |
| S2 | `uv run\|sync\|pip` | its Python runner |
| S3 | `jest.config.js` | the old config name (today: `apps/mobile/jest.config.cjs`) |
| S4 | `docs/(0[0-8]\|1[0-9]\|2[01])-` | removed numbered documents (only 09, 22 and 23 exist) |
| S5 | `maestro` (i) | the deleted Maestro suite |
| S6 | `config.py` | v1 settings module |
| S7 | `alembic` (i) | v1 migrations tool |
| S8 | `pytest` (i) | v1 tests |
| S9 | `pydantic` (i) | v1 validation |
| S10 | `fastapi` (i) | v1 framework |
| S11 | `sentry` (i) | a vendor named as if chosen (it is an R-3 candidate) |
| S12 | `(I1)`…`(I29)`, `I1x`/`I2x` | the retired v1 invariant ids |
| S13 | `uvicorn`, `requirements*.txt`, `pyproject.toml`, `poetry`, SQLAlchemy, Celery, ruff, mypy, `.venv`, `python -m`, `pip install` (i) | v1 Python tooling |
| S14 | `v2/develop` | the pre-QA-1 integration branch |
| S15 | `status.mjs next` | the unbuilt O2 command |
| S16 | `apps/(api\|web\|admin)`, `packages/api-types`, `infra/`, `app/(routers\|api/v1\|seed)/` | v1 folders that do not exist |
| S17 | `docs/(0[0-8]\|1[0-9]\|2[01])\b` | short references to removed documents (`docs/11`, `docs/12` …) |
| S18 | `NN-UPPER-CASE.md` for NN in 00–08, 10–21, also after `/` | bare links to removed documents |
| S19 | `docker compose`, `docker-compose`, `make dev\|test\|up\|migrate`, `Makefile`, `detox` (i) | v1 build and e2e tooling |
| S20 | `docs/{TODO,data-sources,nfr-evidence,a11y-audit,PRD-GYMS,SYSTEM-ARCHITECTURE}.md`, `docs/{design,wireframes,prompts,preview,store,measurements}/`, `scripts/*.sh`, `scripts/*.py`, `scripts/talkback/` | v1 documents and scripts deleted at the reset (the list the tdd-guide review drew from `git log --all --diff-filter=D`) |

A second script checks that **every repo path and relative link** in the current documents, agents
and skills exists (`node docs/evidence/QA-2/tools/path-check.mjs . <files>`), section 4.

## 2. Results: every hit outside QA-2's own records

QA-2's own records (`docs/evidence/QA-2/`, `docs/plan/runs/QA-2/`) quote the search terms and are
excluded. Every other hit, after this branch's fixes:

| File:line | Pattern | Disposition |
|---|---|---|
| `.claude/agents/plan-orchestrator.md:41` | S15 | **Accurate.** Says `next` needs a dispatch branch that does not exist yet and never to run it (attempt 1 fix, kept) |
| `.claude/skills/run-plan/SKILL.md:65` | S15 | **Accurate.** "shown for illustration only … never run it" (attempt 1 fix, kept) |
| `.github/workflows/mobile-ci.yml:6` | S14 | **Labelled historical** by docs/23 §6 (`v2/develop` is historical). The trigger is inert. The file is S1's (docs/23 §5), so the removal is a request to PL-1, not edited here |
| `.gitignore:1, :5, :18` | S8, S13 | **Labelled historical** in the file: a comment now says the Python entries are v1 leftovers kept so old checkouts stay ignored |
| `.gitignore:27, :29` | S1 | **Labelled historical** in the file: `services/api/var/` is the removed v1 upload folder, kept so a leftover is never committed |
| `docs/09-PROJECT-TRACKER.md:122, :226` | S14 | **Historical.** Inside the OW-1 handoff in the handoff log, which the tracker labels as dated records (`:96-104`) |
| `docs/23-MASTER-PLAN.md:77` | S5 | **Accurate.** "the old Maestro suite was deleted" |
| `docs/23-MASTER-PLAN.md:136` | S14 | **Accurate.** "`v2/develop` is historical; branch from `main`" |
| `docs/README.md:38-39` | S1, S2, S5, S7, S8, S14 | **The label itself** (new): dated records are historical as a whole, with these names as examples |
| `docs/RESET-BASELINE.md:6, :10, :18` | S14, S16 | **Labelled historical** by the file's banner (`:3-8`); `:18` is the *Removed* list |
| `docs/plan/board.html:358`, `scripts/plan/build.mjs:74` | S20 | **Accurate.** `scripts/build_board.py` is the board builder inside the dependency-board skill folder (`DEPENDENCY_BOARD_SKILL`), not a repo script |
| `docs/architecture/003-architecture-freeze.md:108, :1238` | S11 | **Accurate.** Sentry is a candidate; vendor and region are R-3 |
| `docs/evidence/AR-1/phase1-review.json:126`, `docs/evidence/OW-1/figma-gaps.md:5`, `docs/evidence/OW-2/dependency-register.md:434, :442`, `docs/evidence/OW-2/verdict-attempt-2.json:17`, `docs/evidence/QA-1/bootstrap-gates.md:3`, `…/bootstrap-security-review.md:9`, `…/portability.md:3` | S11, S14 | **Labelled historical** by docs/README *Dated records*: `docs/evidence/` is a dated record |
| `docs/plan/EXECUTION.md:39, :67` | S14, S15 | **Labelled historical** by docs/README *Dated records*; `:67` is also accurate ("`next --slots 1` is unsupported") |
| `docs/plan/GOALS.md:146, :156` | S14 | **Labelled historical** by docs/README *Dated records*: QA-1's card (Done) describes its own starting point |
| `docs/plan/GOALS.md:211` | S1–S6 | **Accurate.** QA-2's own card, quoting the search |
| `docs/plan/INBOX.md:136, :146, :156, :204, :208` | S11, S17, S1, S16 | **Labelled historical.** Inside the *Historical inbox snapshot — 10 October 2026* (`:63-67`, `<details>` `:69-303`), which says its deleted paths are not live instructions |
| `docs/plan/ORCHESTRATOR.md:11-12` | S5–S8 | **The label itself** (attempt 1): §5–§7 and §11's v1 names are historical |
| `docs/plan/ORCHESTRATOR.md:210` (§5), `:315-316` (§7), `:409` (§11) | S5, S6, S8 | **Labelled historical** by that banner |
| `docs/plan/ORCHESTRATOR.md:94, :111, :142, :172, :409` | S15 | **Accurate as design.** The banner at `:3-6` says O2–O5 are not implemented; `next` is the O2 design |
| `docs/plan/activity.json:28, :88`, `docs/plan/status.json:56` | S14, S6 | **Labelled historical** by docs/README *Dated records* (`note` fields) |
| `docs/plan/owner-packs/OW-1.md:57-59, :168` | S17 | **Labelled historical.** Inside *Historical decision pack — 10 October 2026* (`:14-17`, `<details>` `:19-176`) |
| `docs/plan/owner-packs/OW-2.md:73-247` (32 hits) | S11, S17 | **Labelled historical.** Inside *Historical pack and owner response* (`:25-29`, `<details>` `:31-249`) |
| `docs/plan/runs/AR-1/phase1-dispositions.md:181`, `docs/plan/runs/AR-1/phase2A-corrections.md:247`, `docs/plan/runs/OW-1/handoff.md:1, :105` | S11, S14 | **Labelled historical** by docs/README *Dated records*: `docs/plan/runs/` |

No hit at all, anywhere outside QA-2's records: S2, S3 `jest.config.js`, S4 `docs/1[0-9]-` and its
siblings, S9 `pydantic`, S10 `FastAPI`, S12 the old invariant ids, S13 (beyond `.gitignore`), S18
and S19.

## 3. What attempt 2 changed

- **`.claude/agents/security-reviewer.md`**: attempt 1's two consent sentences contradicted each
  other (F1: only the erasure job may delete consent events; F2: any deletion "even in the erasure
  job, is a finding"). Now one rule: follow 003 §3.3 as frozen — the erasure job deleting the erased
  account's own consent events is not by itself a finding, any other deletion is, and a change that
  settles R-4 either way is a finding naming R-4 and DEC-04. SESSION-PROMPT's P1 and P2 sentences
  are untouched (P1: no match, exit 1; P2: line 28, exit 0).
- **`.claude/skills/integrate-goal/SKILL.md` step 7**: the reason given for a `git branch -d`
  refusal was wrong in one case (an upstream left at the pre-rebase commit); the step now names
  two read-only checks that tell the cases apart. See [commands-2026-12-02.md](commands-2026-12-02.md).
- **After the three reviews** (handoff, *Review findings*): `security-reviewer.md`'s location rule
  is back to "no raw member coordinates stored or sent anywhere" (the first rewrite had narrowed it
  to visits), and its input rule names the server-side check as the trust boundary, never the
  app's Zod; run-goal says the main checkout's `status.mjs` path is for `show` only; verify-goal's
  skip list matches tdd-guide's.
- **`docs/README.md`**: a *Dated records are historical as a whole* rule, which labels every hit in
  `docs/evidence/`, `docs/plan/runs/`, the handoff log, EXECUTION.md, the archived owner packs, the
  status `note` fields and Done goals' cards.
- **`.gitignore`**: comments label the v1 entries historical.

**The "UNAPPLIED" patch.** Despite its file name, `claude-corrections-UNAPPLIED.patch` was applied in
attempt 1 (commit `173eff0`), and so were `followup-purpose-consent.patch` (F1, `173eff0`) and
`followup-consent-retention-ai-scope.patch` (F2, `796d8a8`). `git apply -R --check` succeeds for F2
and fails for F1 and the historical patch only because later patches rewrote the same hunks. Nothing
in them is left to apply; the name is kept so that attempt 1's records still resolve.

**Not taken from attempt 1:** its proposed integrate-goal "precondition 4" (tolerated untracked
sets, ignored-file collisions, a second `MAIN_BEFORE` check). That would change how integration
works, not correct a stale command, so it is listed in the handoff for the orchestrator instead.

## 4. Path check: every path the current documents name

Command: `node docs/evidence/QA-2/tools/path-check.mjs . <the files below> --max 87`.
Files checked: `README.md`; `docs/README.md`, `09`, `22`, `23`, `RESET-BASELINE`, `THEMING`;
architecture 001, 002 and 003; `implementation/PROGRESS.md`; `plan/README`, `SESSION-PROMPT`,
`INBOX`, `ORCHESTRATOR`, `GOALS`, `ACCEPTANCE`; every `.claude/agents/*.md`; the four plan skills.
Result: `checked 719 path tokens and links in 31 files; unresolved 87` (re-run with `--max 87` to fail on
a new one). Every unresolved one is in one of these classes:

| Class | Examples | Disposition |
|---|---|---|
| A goal's future output, named by its card or by docs/23 §7 | `docs/evidence/<goal>/…`, `docs/evidence/devices.md`, `docs/evidence/a11y-audit.md`, `docs/operations/*.md`, `docs/release/STORE-LISTING.md`, `docs/research/R4-validation/`, `docs/plan/owner-packs/OW-13-corrections.md` | **Accurate**: to be created |
| Orchestrator phases O2–O5, not built | `var/orchestrator/{STOP,config.json,ledger.jsonl}`, `scripts/orchestrator/*`, `.claude/settings.json` | **Accurate**: the texts say "once it exists" or ORCHESTRATOR.md's banner says O2–O5 are unbuilt |
| Ignored runtime folders | `.claude/worktrees/`, `supabase/.branches` | **Accurate**: created at run time, ignored |
| Retired files, recorded as retired | tracker `:758-760`, 003 `:49-50`, `:1054`, `:1061` (`supabase/contracts.sql` and three drafts, `scripts/backend/contracts.ts`) | **Historical**: 003's *Earlier addendum, 26 October 2026 (historical)* (`:47-50`) and the AR-1 handoff record their retirement in `e23e9ae`; 003 is a frozen, dated record |
| Inside a labelled historical archive | INBOX `:146`, `:204` (`docs/11`), `:208` (`services/api/…`) | **Labelled historical** (section 2) |
| Card shorthand, and the labels quoting the search | GOALS `:206` "docs/README", `:211` (`services/api`, `docs/1[0-9]-`); docs/README `:38` | **Accurate** |
| Wrong path in a live card | GOALS `:419`, DS-1 *Existing work*: `scripts/generate-palette.ts`; the file is `apps/mobile/scripts/generate-palette.ts` | **Open, outside QA-2's scope** (GOALS.md is not in the card's file list). Reported in the handoff for DS-1 and the plan owner |

## 5. Box 2 (tracker ownership), re-checked

`docs/09-PROJECT-TRACKER.md:10-11` (table) and `:17-19` (prose): "Goal status · **Owned by the plan
board** … This tracker does not hold goal status"; "Acceptance results · **Owned by
[plan/ACCEPTANCE.md]** … This tracker does not hold acceptance results"; "The plan board owns goal
status. The acceptance ledger owns the results …". `docs/README.md` repeats it in its table.
