# AP-5 follow-up: the food import's statement timeout and the restore drill (24 Dec 2026)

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

Migration `20270110090000_ap5_time_zone_lookup.sql`:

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

## The restore drill

`verify-erasure.mjs`, "restoring the pre-erasure snapshot into a scratch database", failed on `main`:
`private.import_secret` (`20270105090200`) defaulted its secret to `extensions.gen_random_bytes(32)`, and the drill's
backup holds only `public`, `private`, `auth` and `storage`, so `pg_restore` could not create the table. A backup that does
not restore loses the key every imported record's id is derived from.

Migration `20270110090100_ap5_import_secret_restorable.sql` drops that default. The one row already exists and nothing adds
another; the secret and the ids derived from it are unchanged. A dump taken before the migration is applied still carries
the default, and needs `extensions.gen_random_bytes` present to restore.

The hosted chain does not run the drill, so `verify-parity.mjs` now has `backup: no table needs a schema the backup leaves
out`, read from the catalogue (defaults, constraints, indexes and types). Seen failing before the migration (and the drill
with it, 1 of 11), then passing; the mutation that restores the default fails it.

## Runs

At the final code (`main` merged in at a8e2a911, PL-9), from one fresh disposable stack (the PL-10 replay project, which has
storage):

- `node --test scripts/backend/*.test.mjs`: 387 of 387. `check-sql-sources` and `check-auth-config`: passed.
- Every database suite in `backend:test` (40), in its order: none failed. `verify.mjs` has the shared stack's URL written
  into it, so a temporary copy with that URL changed was run; the contract and fixture checks were called with the replay's
  directory.
- `verify-erasure.mjs`: 11 of 11. SQL lint: passed.
- The new backup mutation: caught.
- `pnpm check`: passed.

Earlier, before the restore fix and before PL-9 was merged:

- `node scripts/backend/mutate-ap5.mjs <replay>`: 28 of 28 mutations caught (before any merge of `main`).
- `node scripts/backend/replay-ap5.mjs verify`: all 41 suites, with AP-12 merged.

No app code differs from `main` in this branch, so no export was run. The review agents saw the timeout fix, not the restore
fix that followed.

Both migrations are numbered after PL-9's `20270109090000`.

## Left open

- Checking 2,000 one-set workouts against 3,000 already logged took 1.3 s here (one SQL run). The same-time lookup in
  `import_workout` compares `date_trunc` over the member's sessions and has no index for it, and no check covers it.
- Review (low): the index is built without `concurrently`, so writes to `meal_items` wait while it builds. Some of the
  refused-zone cases would be refused by PostgreSQL anyway; `asia/kolkata` is the one that proves the guard.
- Other commands read `pg_timezone_names` once per call. `private.is_time_zone` is there for any that turns out to loop.
