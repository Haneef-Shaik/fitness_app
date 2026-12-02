# CT-1 · Box 3 database proof on a disposable replay project, 2 December 2026

Card box 3: "The seed is idempotent and never touches user rows (a test seeds twice over existing user data)."

## Method

- **Command:** `node scripts/content/seed-check-replay.mjs`, from the worktree root. `pnpm content:seed-check` runs the same thing.
- **Project:**
  - The harness copies `supabase/` (migrations, `seed.sql`, `development-catalogue.sql`; no `.temp`) into a fresh `mkdtemp` directory.
  - It renames the project to `fitlog_ct1_replay` and maps every live port into 56521–56529: API 56521, DB 56522, studio 56523, SMTP 56524, inspector 56525, analytics 56527, shadow 56528, pooler 56529.
  - It runs `pnpm exec supabase start --workdir <tmp> -x gotrue,realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor`, so only the database, kong and postgrest run.
- **Supabase CLI:** 2.121.0 (repo devDependency). Docker Desktop on the owner's Mac (7.8 GiB to Docker).
- **Shared stack:**
  - `fitlog_rebuild_20261017` at 127.0.0.1:55321 was not used. `verify-seed.mjs` refuses its API URL, its project id and a missing target before any command runs. Tests: "the shared stack is refused before any command runs…" and mutation checks G1–G3 in the handoff.
  - The harness never passes `--all` to `supabase stop` and never names the shared project (test: "the replay starts a copied project…").
- **Checks:**
  1. `verify-seed.mjs` makes four psql runs, each one transaction ending in `rollback`:
     - **twice:** a synthetic member's rows, the seed, the seed again, then assertions;
     - **conflict:** member-held key;
     - **crossVersion:** member-held version 2 of the probe id;
     - **drift:** changed catalogue row.
  2. **Committed double seed.** The synthetic member's profile, private exercise (sharing a catalogue name) and programme are **committed**. Then the generated seed SQL (the same file `build-seed.mjs sql` prints) runs in **two separate psql sessions**, each committing. After each session the harness takes:
     - the catalogue row count;
     - an md5 of the catalogue rows;
     - an md5 of all member-owned exercises, profiles and programmes.
- **Teardown:** `pnpm exec supabase stop --workdir <tmp> --no-backup`, then the temp copy is removed. The harness then lists Docker containers and volumes filtered by `fitlog_ct1_replay` and fails if any is left.
  - Each run below was followed by a manual `docker ps -a | grep -c fitlog_ct1` and `docker volume ls | grep -c fitlog_ct1`. Both gave `0`.
- **Sample:** one passing run on the final source, plus three mutated runs. An earlier run at 18:20Z failed in the harness's own digest SQL (`uuid = uuid[]`). That was fixed, and a static test now pins it.

## Result (run started 2026-12-02T18:21:25Z, exit 0)

```
CT-1 seed check passed (content 2026-12-02.1, seed payload sha256 7426bd2f1ee010962d6b794c67b6783b11565252219a51ea51105a4076445f30): CT-1 seed check: 238 catalogue rows present once after two runs; the second run changed nothing; 21 pre-existing exercise rows and the member tables unchanged; 3 starter templates accepted by the programme contract; a member-owned catalogue key stopped the seed; a member-owned row on another version of a catalogue id stopped the seed; a drifted catalogue row stopped the seed [supabase_db_fitlog_ct1_replay at http://127.0.0.1:56521]
committed double seed: 238 catalogue rows after each of two separate seed sessions; the second session changed no catalogue row; committed member rows unchanged (catalogue rows before 0; member digest fd2f0123341eeac42a40bf30a8cb888e) [supabase_db_fitlog_ct1_replay at http://127.0.0.1:56521]
replay project fitlog_ct1_replay stopped, its volumes deleted and its copy removed
```

The "21 pre-existing exercise rows" are the 20 development-fixture rows that `supabase start` seeds from
`development-catalogue.sql`, plus the synthetic member's own exercise. The run also proves the three
starter templates are accepted as member programmes by the days contract and the exercise-snapshot trigger.

## Database mutation checks

Each one applied one exact-string edit to `scripts/content/seed.mjs`, ran the whole replay, then restored
the file byte for byte (`git status` clean afterwards). Every mutated run tore its project down.

| ID | Guard broken | Edit | Replay result |
|---|---|---|---|
| DB-M8 | Member check over every version of the id (review M1) | Scoped it to the seed version: `… and m.version = (rec->>'version')::integer …` | exit 1: `the seed did not stop when a member-owned row held another version of a catalogue id` |
| DB-M5 | Drift guard | `continue;` placed before the drift `raise exception` | exit 1: `the seed did not stop when an existing catalogue row differed from it` |
| DB-M10 | Seed never changes member rows | Seed block opens with `update public.profiles set display_name = display_name \|\| chr(46);` | exit 1: `the seed-twice check failed: … CT-1 seed check failed: profile or programme rows changed`, and `member rows changed during the first seed session` and `… second seed session` |

A first attempt at DB-M10 used a no-op update (`set display_name = display_name`). It passed, as expected,
because a no-op write changes no row content. It was replaced by the real change above.

## What this does not prove

- **Concurrency:** a member inserting another version of a catalogue id between the seed's check and its insert (READ COMMITTED). That needs the member-side half of QA-1 F-6 in MB-2.
- **Auth schema:** `gotrue` was not running. `auth.users` comes from the Supabase Postgres image's own schema, so the synthetic member's columns match that schema, not a GoTrue-migrated one.
- **Band rows:** the 17 band records log `resistance`/`total`. The domain would treat a nominal band level as kg in volume and e1RM (review M2(a)). The first real seed into a shared or hosted database waits for MB-2's band semantics; see the handoff.
