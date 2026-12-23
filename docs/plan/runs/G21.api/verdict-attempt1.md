# G21.api verdict, attempt 1: FAIL

Branch plan/g21-api at 422ebee95d677fca753a9585e542d1dae289a794. Verified 2026-12-23 (IST) on a disposable replay (`fitlog_v21a1`, ports 653xx, now removed).

## The one blocking problem

The direct-write ("staff cannot record measurements") checks in `scripts/backend/verify-gym-offer-privacy.mjs` cannot catch a leaked INSERT grant: for `body_entries` during 18:30-24:00 UTC, and for goals, photos and sessions at any time.

- Lines 406-429: the `body_entries` row takes `local_date` from the UTC date with `timezone: 'Asia/Kolkata'`. `private.validate_member_record` refuses that row between 18:30 and 24:00 UTC, whatever the grants are.
- The `goals`, `progress_photos` and `workout_sessions` rows lack NOT NULL columns (confirmed in `20261017161031_member_core.sql` and `20261214090200_mb6_private_photos.sql`), so they are refused at any time.
- The assertion is only `out.ok === false`.

Seen at 19:50 UTC (2026-12-22), with INSERT granted and a staff insert policy added:

    MISSED staff-insert-policy-on-body-entries (the implementer's own mutation), suite passed 13/13
    MISSED the same mutation on goals, on workout_sessions and on progress_photos
    CAUGHT body_entries with a scratch copy of the suite that uses the Asia/Kolkata date: "owner wrote body_entries"

So the recorded "70 of 70" does not reproduce in that window. The server itself is correct (no grant to authenticated); only the proof is broken. The `apply_operation_v1` path is properly tested (my owner-check mutation was caught).

## What the next attempt does

1. Assert the refusal is a permission refusal (403 / 42501), not just `ok === false`. This is the essential fix: without a grant the refusal is a permission error at any hour, and with a leaked grant a trigger or not-null refusal then fails the check.
2. Make each REST row valid at any time of day (date in the row's own timezone) with every required column, and add a positive control that the same row can be inserted by a role that may write it, then remove it.
3. Add grant-and-policy mutations for goals, sessions and photos to `mutate-g21.mjs`; rerun it and record the result.
4. Small, same file, lines 704-709: the no-session loop sends both `p_offer` and `p_gym` to every member route and no route takes both, so it probably only gets "function not found". The anon grant check and my probe (401 on all five) cover the behaviour.
5. Optional: pin the tenancy exemption by full function signature.

## Passed

- AC26: 20 concurrent accepts gave one copy; v1 pinned; copy survived unlink, archive, offboarding and gym purge. 56 rounds of accept against unlink, offboard, decline and archive: no 5xx, no inconsistent state.
- Access: staff, other gym, stranger, other member and no session get no member data; 160 direct table reads and writes on the five new tables all refused.
- Contract 0.18.0: manifest sha, `private.contracts` and regenerated `database.types.ts` all match.
- Tenancy exemption: narrow and can fail (6 of 7 injections caught; the miss is a same-name overload reading the already-allowed table).
- Actor references: 43 = 38 before G21 + 5 G21, all RESTRICT.
- Gates: `pnpm check` exit 0; `node --test scripts/backend/*.test.mjs` 270/270; replay 36 suites, 966 ok, 0 not ok, lint and contracts clean; native export for iOS and Android.
- 29 distinct mutations run: 25 caught, 4 missed (the four above).

## Not run

`pnpm backend:test` (shared stack, forbidden), so the backend gate is recorded as not-run. This is a verifier limitation, not something the implementer must fix. Its suites outside the replay list (verify, verify-fixtures, verify-logging, verify-set-merge, verify-history, verify-body-fixtures, verify-body, verify-photos, verify-inbox): auto mode blocked my batch run of them (reason given: destructive or unwanted actions) and I did not retry. Some may not accept a replay target.

## Non-blocking

No cap on re-offering after a decline; a pending offer stays acceptable after template archive (PRD 16.2 does not forbid either). A pending offer on an archived register row stays "pending" to staff. Red run shows setup failure only; `gymOffers.ts` was written before its test.
