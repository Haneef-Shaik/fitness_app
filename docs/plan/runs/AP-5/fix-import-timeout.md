# AP-5 follow-up: the food import's statement timeout (24 Dec 2026)

Branch `fix/ap-5-import-timeout`. AP-5 stays Done; no status file is changed.

## What failed

Hosted Backend replay, run 51407327698: `import: a food file of 2,000 rows is checked and saved in time` got
`57014 canceling statement due to statement timeout` (HTTP 500) on a 400-meal save. The API role has 8 s.

## Cause

`private.validate_member_record` ran `select 1 from pg_timezone_names where name = new.timezone` for every row. That view
reads the server's zone files on each query (about 6 ms here). `EXPLAIN ANALYZE` of a 400-row insert into `meal_items`:
`validate_meal` took 2,382 of 2,396 ms. The check of a file writes nothing, so this trigger never slowed it.

Workouts fire the same trigger, so 500 one-set workouts (the most one request holds) were also slow.

A second cost, found while measuring: the lookup for a meal at the same moment had no index, so each new row read the
member's whole diary.

## Fix

Migration `20270107100000_ap5_time_zone_lookup.sql`:

- `private.time_zone_names`, filled from `pg_timezone_names` when the migration runs, closed to the API roles.
- `private.is_time_zone`: the table first, the view for a name the table lacks. A zone the server gains later is still
  accepted. A refused name pays for one read of the view.
- `validate_member_record` is unchanged except for its two zone lookups.
- Index `meal_items(owner_id, consumed_at)`.

The statement timeout, the app and its batch sizes, the RPC shape and the contract are unchanged. No app export was needed.
Record ids are still derived from the file, so a retry or a resumed import writes nothing twice. App builds already
installed get the fix from the server.

## Timings (milliseconds, this Mac, disposable AP-5 replay)

| Request | Before | After (range over the parity runs) |
|---|---|---|
| Save 400 meals | 2,451 to 2,734 | 92 to 341 |
| Save 500 one-set workouts | 3,949 | 535 to 1,160 |
| Save 50 workouts of 10 sets | 419 to 562 | 91 to 227 |
| Check 2,000 meals, 30,000 or 60,000 already held | 4,858 (30,000 held) | 372 to 511 |

Before the fix the hosted server was several times slower than this Mac. It has not run the fix; only a push will show it.

## Checks added to `verify-parity.mjs`

- Every save of the two 2,000-row files, the 500-workout request and the long-diary check must finish in 4,000 ms, half
  the limit. Each batch must report every row saved.
- 1,000 rows inserted with the triggers on must take under 1,500 ms (20 to 36 ms after; the mutation that reads the view for every row fails it).
- Unknown and miswritten zones are still refused; the table holds every zone the server lists; a missing name is still
  accepted; the table is closed to the API roles.

Seen failing before the fix: the save budget (then 2,000 ms) at 2,451 ms, the 500-workout request at 3,949 ms, the lookup
check (no table), and the long diary at 4,858 ms.

## Runs

Before merging `main` (the code is the same; the migration was then numbered `20270105100000`):

- `node scripts/backend/mutate-ap5.mjs <replay>`: 28 of 28 mutations caught.

After merging `main` (d85b234f, PL-10), with the migration renumbered `20270107100000`:

- `node scripts/backend/replay-ap5.mjs verify`: all 41 suites on a fresh `fitlog_ap5_replay`, SQL lint clean, contract
  0.30.0 matches. This is the replay that holds the failing check.
- `node scripts/backend/replay-pl10.mjs verify`: every suite but `verify-erasure.mjs`, which fails one check (below).
- `pnpm check`: passed.

After merging `main` again (e9016480, AP-12, which adds another per-row trigger on `meal_items`):

- `replay-ap5.mjs verify`: all 41 suites on a fresh replay, contract 0.31.0 matches; 400 meals saved in 111 to 175 ms,
  500 one-set workouts in 867 ms.
- `pnpm check`: passed.
- AP-6 reached `main` during that run. It changes nothing under `supabase/` or `scripts/backend/` and merges cleanly; it was
  not merged here. No app code differs from `main` in this branch, so no export was run.

The migration is numbered after PL-10's (and before AP-12's) so that a database that already applied `20270107090000` takes it in order.
A database that already applied AP-12's `20270108090000` needs `supabase db push --include-all`.

## Found, not fixed: the restore drill fails on `main`

`verify-erasure.mjs`, "restoring the pre-erasure snapshot into a scratch database": `private.import_secret`
(`20270105090200`) defaults its secret to `extensions.gen_random_bytes(32)`, and the drill dumps only `public`, `private`,
`auth` and `storage`, so `pg_restore` cannot create the table. Restoring a dump by hand showed this as the only error beyond
the two the drill allows; nothing in it concerns this migration. Hosted `backend:test` does not run the drill. One
possible fix, not tried: a new migration that drops the column default (the one row already exists).

## Left open

- Checking 2,000 one-set workouts against 3,000 already logged took 1.3 s here (one SQL run). The same-time lookup in
  `import_workout` compares `date_trunc` over the member's sessions and has no index for it, and no check covers it.
- Review (low): the index is built without `concurrently`, so writes to `meal_items` wait while it builds. Some of the
  refused-zone cases would be refused by PostgreSQL anyway; `asia/kolkata` is the one that proves the guard.
- Other commands read `pg_timezone_names` once per call. `private.is_time_zone` is there for any that turns out to loop.
