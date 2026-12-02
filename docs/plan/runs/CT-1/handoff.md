# Handoff — CT-1 · Exercise catalogue and three starter programmes        attempt 2 · plan/ct-1-catalogue-programmes · c66baf0 (+ this handoff commit)

**Outcome claimed.** The launch content is ready to seed:
- 238 original exercises with provenance, licence and version metadata;
- three starter programmes, independently content-reviewed, with reviewer and date recorded;
- a seed proven idempotent on a disposable database, twice over committed and in-transaction member data, with
  member rows and every other public table unchanged;
- every record listed for G14.hi.

Every claim below was produced by commands run in this session. Attempt 1 ran nothing.

## Done when

**Box 1 — met.** "At least 200 distinct exercises with muscles, equipment, English instructions and source,
licence and version metadata; a test counts them and rejects a record without provenance."
- Content: `content/exercises/*.json`, 238 records:

  | Category | Records |
  |---|---|
  | barbell | 37 |
  | dumbbell | 46 |
  | machine | 32 |
  | cable | 29 |
  | bodyweight | 46 |
  | kettlebell | 17 |
  | band | 17 |
  | cardio | 14 |

- Each record has `provenance {source, sourceVersion, licence, method}`.
- `node scripts/content/build-seed.mjs check` → `CT-1 content 2026-12-02.1 valid: 238 exercises (…), 21 muscles in 7 regions, 27 equipment types, 3 starter programmes (10 days, 56 prescriptions); Hindi: 0 records complete, 306 listed for G14.hi; qualified review pending at OW-13`.
- Tests in `scripts/content/catalogue.test.mjs`:
  - › "box 1 count: at least 200 distinct exercises…";
  - › "the count guard fails at 199 exercises";
  - › "exactly 200 exercises pass the count guard";
  - › "a record without provenance, or with any provenance field missing, is rejected and named".
- `node --test scripts/content/*.test.mjs` → `# tests 75 # pass 75 # fail 0`.

**Box 2 — met.** "Three starter programmes with prescriptions exist, with the reviewer and date recorded in
`docs/evidence/CT-1/`."
- Content: `content/programmes/starter-programmes.json` has 3 programmes, 10 days and 56 prescriptions.
- Reviewer: **"Claude content reviewer, independent sub-agent, under AUTH-01"**. Date: **2026-12-02**.
- The reviewer, findings F1–F17 and their dispositions are in `docs/evidence/CT-1/programme-review-2026-12-02.md`.
  Each programme's `review.technical` records the same entry.
- **This is not a human or qualified-coach review.** `review.qualified` stays `pending` at OW-13, as the
  coordinator directed.
- Tests in `catalogue.test.mjs`:
  - › "box 2: three starter programmes…";
  - › "box 2: every starter programme records the independent content review of 2026-12-02, and its findings file names the reviewer and date";
  - › "starter days carry warm-up and stop guidance, and introductory programmes leave out the moves the content review flagged…".

**Box 3 — met.** "The seed is idempotent and never touches user rows (a test seeds twice over existing user data)."
- Run: `node scripts/content/seed-check-replay.mjs` on the disposable project `fitlog_ct1_replay` (ports 56521–56529). It started 2026-12-02T18:40:35Z and exited 0. Its result lines:
  - `CT-1 seed check passed (content 2026-12-02.1, seed payload sha256 7426bd2f…5f30): … 238 catalogue rows present once after two runs; the second run changed nothing; 21 pre-existing exercise rows and 29 other public tables unchanged; 3 starter templates accepted …; a member-owned catalogue key stopped the seed; a member-owned row on another version … stopped the seed; a drifted catalogue row stopped the seed`
  - `committed double seed: 238 catalogue rows after each of two separate seed sessions; the second session changed no catalogue row; committed member rows unchanged`
- Method, database mutation checks and limits: `docs/evidence/CT-1/seed-replay-2026-12-02.md`.
- Static tests: `seed.test.mjs`, `verify-seed.test.mjs` and `seed-check-replay.test.mjs`.
- The shared 55321 stack was never touched.

**Box 4 — met, by the list route.** "Every record has a Hindi name and instructions, or is listed for G14.hi."
- Every record (306 in all) carries `"hi": "G14.hi"`: regions, muscles, equipment, exercises, programmes and days.
- The list handed to G14.hi is `docs/evidence/CT-1/g14-hi-backlog-2026-12-02.json`, from `build-seed.mjs hi-backlog`.
- No machine Hindi was written.
- Tests:
  - `catalogue.test.mjs` › "box 4: every record has Hindi text or is listed for G14.hi", which also rejects English in `hi.instructions`;
  - `templates.test.mjs` › "box 4: the committed G14.hi hand-off list is exactly what hi-backlog prints…".

## Acceptance evidence

| Ledger row | Run (build or environment, date) | Result | Evidence | Row written here? |
|---|---|---|---|---|
| DEC-16 · Font and seed-content rights before the stores (DS-2, CT-1, G14.data, **QA-5**) | Content 2026-12-02.1, 2026-12-02 | Input only | All records are `fitlog-original` / `LicenseRef-FitLog-Original` / `authored`. No external text or media was used, and openGym (AGPL) was not used. The statement now says "to the knowledge of its author". AI-authorship is flagged for counsel. See `docs/evidence/CT-1/provenance-and-review.md` and `content/catalogue.json` | **No.** QA-5 is the last prover |

## Gates

| Gate | Command | Result |
|---|---|---|
| Frozen install | `pnpm install --frozen-lockfile` | `Done in 8.1s` |
| Standard | `pnpm check` | exit 0. domain `# pass 37`, mobile `Tests: 176 passed`, plan `# pass 22`, content `# pass 75`, then the content check line, then `plan.json and board.html match GOALS.md` |
| CT-1 content | `pnpm content:test` (now inside `pnpm test`) | 75/75, plus the check line above |
| Box 3 database | `node scripts/content/seed-check-replay.mjs` | exit 0 (lines above). Afterwards `docker ps -a \| grep -c fitlog_ct1` → 0 and `docker volume ls \| grep -c fitlog_ct1` → 0 |
| `pnpm backend:test` | not run | Not required. The diff touches no file in `supabase/`, `packages/domain/`, `scripts/backend/` or `src/data/`. It also targets the shared stack, which this goal must not write to |
| Expo export | not run | No `apps/mobile/` change |
| `plan:build --check` | inside `pnpm check` | pass. No `GOALS.md` or `ACCEPTANCE.md` change |

## Inherited and used

| From | Claim | Held? |
|---|---|---|
| AR-1 `scripts/backend/local-stack.mjs` | `localDatabase()` accepts only a loopback URL equal to what `supabase status` reports, and runs psql with no shell | Held. Used unchanged with an injected, environment-clean runner |
| Attempt 1 (6506ef8) | 238 records, validator, seed, verifier, with tests "authored, unrun" | Held once run: 54/54 passed first time. Hardened since (below) |
| QA-1 F-6 (seed half) | The seed fails loudly on a member-held key, at any version of the id | Proven on a database: replay crossVersion and conflict runs, and DB-M8 |

## Mutation checks

Unit-level: each guard was broken with an exact-string edit, `node --test` was run, and the file was restored byte for byte. The test named in each row went red. The output lines are below.

**New in attempt 2**

| Guard | Broken how | Red test |
|---|---|---|
| Shared URL refusal | `if (false)` | "the shared stack is refused…" (`Missing expected exception: the shared API URL on a disposable project`), and "main takes exactly…" |
| Shared project-id refusal | `if (false)` | same (`… the shared project id on another port`) |
| Explicit-target requirement | condition → `false` | same (`no API URL`) |
| L1 exact probe | conflict match loosened to any key | "the conflict and drift runs accept their error only for exactly the probe key (review L1)" |
| L1 exact probe | drift match loosened to any key | "the conflict and drift runs accept their error only for exactly the probe key (review L1)" |
| L1 fingerprint | removed from the result line | "the result line carries … the seed payload hash…" |
| Repeated CLI flag | `key in parsed` removed | "main takes exactly --project-dir and --api-url…" |
| `--out` letter case / NFKC | folding dropped | "the path check finds supabase/migrations at any depth…" |
| `--out` symlinked directory | post-resolve check dropped | "the migrations guard holds through letter case and symlinks…" |
| `--out` foreign overwrite | header check off | "the migrations guard holds through letter case and symlinks…" |
| `--out` any-depth match | always false | that test and "the seed is never written into supabase/migrations/…" |
| SUPABASE_* stripping | filter → `true` | "supabase and psql commands run without SUPABASE_* variables…" |
| SUPABASE_* stripping | `env` not passed | same |
| Stop by name | `--project-id` dropped | "the replay starts a copied project…" |
| Clean runner handed to checks | dropped | same |
| `.env` copy filter | dropped | "the copy leaves out CLI link state and .env files…" |
| Empty-catalogue precondition | `if (false)` | "the committed double seed fails when …" (`/5 catalogue rows existed before…/`) |
| Quoted port refused | tolerated | "a config with a port the replay does not know is refused…" (`a quoted value`) |
| Replay digest `ANY(array(...))` | reverted to `(select array_agg …)` | "the committed double seed runs the seed twice…" |
| Seed reaches only `public.exercises` | extra `insert into public.programmes …` | "by construction the seed only inserts catalogue rows…" |
| Archived drift | line removed | "an existing key stops the seed…" (`drift check covers archived`) |
| Notice counts | check → `return []` | "the twice notice must report every catalogue row and every starter template" |
| Template-count raise | `if false and …` | "every public table but exercises is digested…" |
| Table-wide snapshot | narrowed to profiles | "every public table but exercises is digested…" |
| Count boundary | `<` → `<=` | "exactly 200 exercises pass the count guard" |
| Devanagari on every field | name only | "box 4: every record has Hindi text…" |
| Empty items | accepted | "box 2: three starter programmes…" |
| Box 2 evidence | reviewer string changed in the evidence file | "box 2: every starter programme records…" (`the evidence file names the reviewer`). Before the file existed, this test failed with ENOENT (RED first) |
| Day notes | one day's notes blanked | "starter days carry warm-up and stop guidance…" (`home-bodyweight-dumbbell-three-day day-2: notes`) |
| Introductory moves | `push-up` restored in home day 1 | same test (`day-1: no flagged move in an introductory programme`) |
| Committed backlog | one key changed | "box 4: the committed G14.hi hand-off list…" |

**Inherited 1–9 (planned in attempt 1, run now)**

| # | Guard broken | Red test |
|---|---|---|
| 1 | Provenance field loop dropped | "a record without provenance…" |
| 2 | `MIN_EXERCISES = 199` | "the count guard fails at 199 exercises" |
| 3 | Claim terms off | "instructions have 2-4 sentences, carry no health or safety claim…" |
| 4 | Same-version member branch removed | "an existing key stops the seed…" and "a member-owned row on any version…" (`the same-version member check stays as a backstop`) |
| 5 | Drift `raise` line replaced by `continue;` | "an existing key stops the seed…". Note: `continue;` placed before the raise, with the raise text kept, stays green statically. DB-M5 catches it |
| 6 | Missing `hi` accepted | "box 4: every record has Hindi text…" |
| 7 | Migrations check dropped | "the seed is never written into supabase/migrations/…" |
| 8 | Member check scoped to the seed version | "a member-owned row on any version…" |
| 9 | `volumeMultiplier` restored to the `singleArm` form | "logging semantics follow PRD 6.1…", "the multiplier derives from repsPerSide…", and the M2 seed and template tests (4 red) |

**Database level**

Each guard was broken and the whole replay was run on the final source. Details are in `seed-replay-2026-12-02.md`.

| ID | Guard broken | Replay result |
|---|---|---|
| DB-M8 | Member check scoped to one version | exit 1, `the seed did not stop when a member-owned row held another version of a catalogue id` |
| DB-M5 | Drift guard bypassed | exit 1, `the seed did not stop when an existing catalogue row differed from it` |
| DB-M11 | Seed writes `body_entries` | exit 1, `rows in other public tables changed: body_entries` and `member rows changed during the first seed session` |

## Review findings left open

Three reviewers ran on `git diff main...HEAD`: `code-reviewer`, `security-reviewer` and `tdd-guide`.

**Fixed: every high finding.**
- Security: an exported `SUPABASE_PROJECT_ID` could redirect `stop`.
- TDD: the `--out` test hit ENOENT on Linux CI.
- TDD: "never touches user rows" covered only two tables.

**Fixed: these mediums and lows.**
- **Code review:**
  - case bypass of the upper directories, fixed with `realpathSync.native`;
  - committed double seed not requiring an empty catalogue;
  - `makeProject` outside the `try`;
  - port regex;
  - `archived` drift.
- **Security:**
  - Unicode and other-checkout `--out` bypass;
  - home paths in the attempt-1 audit JSON, now redacted to `<ct1-worktree>` and `~`.
- **TDD:**
  - template count;
  - mutation writing into the real migrations folder;
  - English `hi.instructions`;
  - the 200 boundary;
  - empty days and items, timed and resistance rules, weekdays;
  - Docker unreachable or a leftover volume;
  - digest coverage;
  - the fake notice now uses the real count of 21;
  - stale docs and the renamed test.

**Left open:**
- **medium · `supabase/migrations/20261017161031_member_core.sql:53` · members can pre-claim catalogue ids.** Catalogue ids are UUIDv5 of public slugs, so a member insert can block a seed or a future version. A READ COMMITTED race also exists.
  - The seed side fails loudly and is proven.
  - The member side is MB-2's: server-generated member ids, or refusing ids in the catalogue namespace.
  - Left open because it is outside CT-1's lane (member migrations, S8).
- **low · `supabase/development-catalogue.sql` vs `content/` · 14 fixture names duplicate launch names (L5).** Retire the fixture before the first real seed. This is S1's call, because it touches seed wiring.
- **low · `scripts/content/verify-seed.test.mjs:13` · the fake key is named `sb_secret_…`.** It is kept because the "never prints `sb_secret`" assertion depends on it. It is unlikely to trip push protection.
- **low · `scripts/content/catalogue.mjs` `checkProgrammes` / `validateContent` exceed 50 lines (L8).** This is maintenance only. A refactor would churn accepted, mutation-tested code. A later CT or cleanup pass can take it.
- **low · `scripts/backend/local-stack.mjs` inherits the caller's environment.** CT-1 avoids this by passing an environment-clean runner. The general fix belongs to the S8/AR-1 file; requested below.
- **info · not all branches are mutation-tested.** Branch coverage of `catalogue.mjs` was 67.9% at the TDD audit. Guards added after the audit raised it. Not every branch is mutation-tested.

## Left undone, and why

- **M2(a) bands.** The 17 band records log `resistance`/`total`, so the domain would treat a nominal band level as kg in volume and e1RM.
  - Fixing this needs a contract change (MB-2, `packages/domain`), which is outside CT-1's lane. CT-1 left the contract alone, as the 1 Nov disposition required.
  - **The first real seed into a shared or hosted database waits for MB-2's band semantics.** Box 3's proof is on a disposable database.
- **The first real seed itself.** S1 wires `build-seed.mjs sql --out` into `config.toml` and CI.
- **Hindi text.** Listed for G14.hi rather than machine-translated, as the coordinator allowed.
- **A human or qualified review of instructions and programmes.** That is OW-13.

## Found for other goals

- **MB-2 (S8):**
  - Band semantics, M2(a).
  - Persist `repsPerSide` and show the per-side cue (PRD §6.1). This includes per-side duration for side planks (F15).
  - A global starter-template store, because `public.programmes.owner_id` is `not null`, plus the adoption flow.
  - Columns for category, movement, reps per side, single arm, licence, source version and Hindi.
  - `Muscle`/`ExerciseMuscle` tables, and a current-version rule (L4).
  - The member-side catalogue-id guard (above).
- **S1:**
  - Seed wiring (`[db.seed] sql_paths` plus the `check-sql-sources` pin at `check-sql-sources.test.mjs:209`).
  - Retire `development-catalogue.sql` (L5).
  - A CI home for `pnpm content:seed-check`, which needs Docker. Keep it off the shared stack.
- **G14.hi:**
  - 306 records are in `docs/evidence/CT-1/g14-hi-backlog-2026-12-02.json`.
  - Hindi text should get the same claim-term screening (L7).
  - G14.hi's Needs line omits CT-1.
- **OW-13:** read the 238 instructions and 3 programmes once; `programme-review-2026-12-02.md` is the starting list.
- **QA-5 / DEC-16:** record the original-authorship statement. Counsel should note that the text is AI-written.

## Requests for other lanes' files

- **Shared `package.json` (done here, smallest diff, per docs/23 §5):**
  - `test` gains `&& pnpm content:test`;
  - new scripts `content:test` (unit tests plus the content check) and `content:seed-check` (the disposable replay).
- **S1 `supabase/config.toml`, `.github/workflows/`:** as above. `verify-seed` is **not** added to `backend:test`, because that suite runs against the shared 55321 stack, which `verify-seed` now refuses.
- **S8/AR-1 `scripts/backend/local-stack.mjs`:** run supabase and docker with `SUPABASE_*` stripped, or refuse a `SUPABASE_PROJECT_ID` that differs from `config.toml`. This came from the security review.

## Decisions forced (for the tracker decision log)

1. **The seed check never runs on the shared stack, not even rolled back.** `verify-seed` needs an explicit disposable target and refuses 55321 and `fitlog_rebuild_20261017`. Box 3's database proof is `pnpm content:seed-check`, on a throwaway `fitlog_ct1_replay` project. This supersedes the 1 Nov M3 disposition, which put `verify-seed` into `backend:test`.
2. **Box 2's reviewer is a documented independent AI content review,** as the coordinator directed. The human and qualified review stays at OW-13, and no human review is claimed.
3. **Content revised after review keeps `version` 1.**
   - No record was ever seeded, so no drift guard was involved.
   - Revised records carry `sourceVersion` `2026-12-02`, and the content version is `2026-12-02.1`.
   - From the first real seed on, any change needs a version bump.
4. **Box 4 uses the list route.** No unreviewed machine Hindi was written.
5. **Bands (M2(a)) are an MB-2 prerequisite for the first real seed,** not for CT-1's boxes.

## Traps hit

- **Fakes hid a SQL bug.** The replay digest's `= any((select array_agg …))` failed for real (`uuid = uuid[]`). It is now pinned by a static test.
- **A mutation run wrote into the real migrations folder.** The attempt-1 `--out` test ran with `cwd: repoRoot`, so a mutation wrote `supabase/migrations/20991231235959_ct1_seed.sql` into the worktree. It was deleted. The tests now use scratch trees.
- **A no-op mutation passed, as it should.** `set display_name = display_name` changes no row, so it was replaced with a real change.
- **`continue;` before a kept `raise` is invisible to static text tests.** Only the database run (DB-M5) catches it.
- **The worktree guard refuses compound shell commands that name `git`.** Run them on their own.
