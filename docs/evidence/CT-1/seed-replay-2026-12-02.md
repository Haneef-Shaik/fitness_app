# CT-1 · Box 3 database proof on a disposable replay project, 2 December 2026

Card box 3: "The seed is idempotent and never touches user rows (a test seeds twice over existing user data)."

## Method

**Command.** `node scripts/content/seed-check-replay.mjs` (or `pnpm content:seed-check`), run from the worktree
root. The seed and check code is from commit `b22686e`; later commits do not change it. The final content is from
commit `9933c63`.

**Project.**
- The harness copies `supabase/` into a fresh `mkdtemp` directory: the migrations, `seed.sql` and
  `development-catalogue.sql`. It leaves out `.temp`, `.branches` and `.env*`.
- It renames the project to `fitlog_ct1_replay` and maps every live port into 56521–56529:

  | Service | Port |
  |---|---|
  | API | 56521 |
  | DB | 56522 |
  | studio | 56523 |
  | SMTP | 56524 |
  | inspector | 56525 |
  | analytics | 56527 |
  | shadow | 56528 |
  | pooler | 56529 |

- It starts the copy with
  `pnpm exec supabase start --workdir <tmp> -x gotrue,realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor`.
  Only the database, kong and postgrest run.

**Environment.** Supabase CLI 2.121.0 (repo devDependency), on Docker Desktop on the owner's Mac (7.8 GiB to
Docker). Every `supabase`, `docker` and `psql` command runs from an argument array with no shell. Every
`SUPABASE_*` environment variable is removed first, so an exported `SUPABASE_PROJECT_ID` cannot redirect the CLI.

**Shared stack.** `fitlog_rebuild_20261017` at 127.0.0.1:55321 was never used.
- `verify-seed.mjs` refuses three things before any command runs: the shared stack's API URL, its project id, and a
  missing target.
- The harness never passes `--all`, and it stops the replay by name with
  `supabase stop --project-id fitlog_ct1_replay --workdir <tmp> --no-backup`.
- Tests:
  - `verify-seed.test.mjs` › "the shared stack is refused before any command runs…";
  - `seed-check-replay.test.mjs` › "the replay starts a copied project…";
  - `seed-check-replay.test.mjs` › "supabase and psql commands run without SUPABASE_* variables…".

**Check 1, `verify-seed.mjs`.** It makes four psql runs, each one transaction that ends in `rollback`:
- **twice:**
  1. Write a synthetic member's profile, private exercise (sharing a catalogue name) and programme.
  2. Snapshot every exercise row, and take a row digest of **every other public table**.
  3. Seed, capture the catalogue rows, then seed again.
  4. Assert that:
     - every catalogue key is present once;
     - the second run changed nothing;
     - every pre-existing exercise row and every other public table is unchanged.
  5. Insert each starter template as a member programme. The days contract and the snapshot trigger must accept
     all three.
- **conflict:** a member-held key.
- **crossVersion:** a member holds version 2 of the probe id.
- **drift:** a catalogue row was changed.

The verifier checks that the notice's row and template counts equal the content's.

**Check 2, committed double seed.**
1. Commit the synthetic member's rows.
2. The catalogue must start empty.
3. Run the generated seed SQL (the same text `build-seed.mjs sql` prints) in **two separate psql sessions**. Each
   session commits.
4. After each session, record the catalogue row count, an md5 of the catalogue rows, and an md5 of the
   member-owned exercises plus every other public table.

**Teardown.** The harness stops the project as above and deletes the copy. It then lists Docker containers and
volumes filtered by `fitlog_ct1_replay` and fails if any are left. After each run below, a manual
`docker ps -a | grep -c fitlog_ct1` and `docker volume ls | grep -c fitlog_ct1` both gave `0`.

**Sample.** One passing run on the final source and content, plus mutated runs on the same seed and check code. The
mutated runs used the content before the confirmation-pass edits, so only the payload text differed.
- Earlier runs, on source before the review fixes, also passed. One run, at 18:20Z, failed in the harness's own
  digest SQL (`uuid = uuid[]`). That was fixed, and a static test now pins it.

## Result (run started 2026-12-02T18:51:02Z, exit 0)

```
CT-1 seed check passed (content 2026-12-02.1, seed payload sha256 15b38623bede5b801cf989d8ba8898ddafa531d848e2202760852e16cb397bf7): CT-1 seed check: 238 catalogue rows present once after two runs; the second run changed nothing; 21 pre-existing exercise rows and 29 other public tables unchanged; 3 starter templates accepted by the programme contract; a member-owned catalogue key stopped the seed; a member-owned row on another version of a catalogue id stopped the seed; a drifted catalogue row stopped the seed [supabase_db_fitlog_ct1_replay at http://127.0.0.1:56521]
committed double seed: 238 catalogue rows after each of two separate seed sessions; the second session changed no catalogue row; committed member rows unchanged (catalogue rows before 0; member digest 073f9ede810e3d4989321c36895f20dc) [supabase_db_fitlog_ct1_replay at http://127.0.0.1:56521]
replay project fitlog_ct1_replay stopped, its volumes deleted and its copy removed
```

An earlier run on this code, at 18:40:35Z, also passed. It used the pre-confirmation content, payload sha256
`7426bd2f…5f30`. The member digest differs between runs because the synthetic rows carry `now()` timestamps. Each
run compares the digest only with itself.

The 21 pre-existing exercise rows are the 20 development-fixture rows, which `supabase start` loads from
`development-catalogue.sql`, plus the synthetic member's own exercise.

## Database mutation checks (final seed and check code)

Each check applied one exact-string edit to `scripts/content/seed.mjs`, ran the whole replay, and then restored
the file byte for byte. `git status` was clean afterwards. Every mutated run tore its project down.

| ID | Guard broken | Edit | Replay result |
|---|---|---|---|
| DB-M8 | Member check over every version of the id (review M1) | Scoped to the seed version: `… and m.version = (rec->>'version')::integer …` | exit 1: `the seed did not stop when a member-owned row held another version of a catalogue id` |
| DB-M5 | Drift guard | `continue;` placed before the drift `raise exception` | exit 1: `the seed did not stop when an existing catalogue row differed from it` |
| DB-M11 | The seed never writes any other table | The seed block first inserts a `public.body_entries` row for each profile | exit 1: `CT-1 seed check failed: rows in other public tables changed: body_entries`, and `member rows changed during the first seed session` / `… second seed session` |

On the earlier source, the same check with an edit to `public.profiles`, DB-M10, also failed both checks.
Back then only profiles and programmes were digested, so a write to `body_entries` would have passed. That is
why the table-wide digest was added (TDD audit finding 2).

## What this does not prove

- **Concurrency.** A member could insert another version of a catalogue id between the seed's check and its insert
  (READ COMMITTED). A member could also pre-claim an id that is not seeded yet, because catalogue ids are derived
  from public slugs. Closing both needs MB-2's member-side guard: server-generated member ids, or refusing member
  ids in the catalogue namespace.
- **Real auth schema.** `gotrue` was not running, so `auth.users` is the Supabase Postgres image's own table.
- **Band records.** The 17 band records log `resistance`/`total`, so the domain would treat a nominal band level
  as kg in volume and e1RM (review M2(a)). The first real seed into a shared or hosted database waits for MB-2's
  band semantics.
- **Duplicate names.** 14 development-fixture names repeat launch names. A database that loads both files shows
  duplicates. Retiring the fixture before the first real seed is S1's call (review L5).
