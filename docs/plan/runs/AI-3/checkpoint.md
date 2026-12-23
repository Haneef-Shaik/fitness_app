# AI-3 checkpoint (attempt 1)

Written while waiting for `/private/tmp/fitlog-phone.lock` (owner `g19-cold-implementer-…`). Branch `plan/ai-3`.

## Done and committed

Migration `20270102090000`, contract 0.25.0, worker-v1, client screens (H-06, H-07, H-08, H-09, H-18), English and Hindi,
database suites, replay, mutation script, device flows, and the fixes from the code, security and TDD reviews.
Green without a database: `node --test scripts/{ci,backend,staging}/*.test.mjs` (before the review fixes; rerun),
mobile jest, `tsc`, `eslint`.

## Not run yet (needs the lock free), in order

1. `node scripts/backend/replay-ai3.mjs verify` — the migration has never been applied to a database.
2. Keep a replay (`create` + `start`): `mutate-ai3.mjs`, regenerate `database.types.ts`
   (`supabase gen types typescript --local --schema public --workdir <replay>`), NF-09 note in `docs/evidence/AI-3/`.
3. Regression suites on replays; script tests; `pnpm check`; native export.
4. Box 4: release APK (`scripts/journeys/build-apk.mjs`), `adb reverse tcp:58631 tcp:64101`,
   `docs/evidence/AI-3/tools/device-seed.mjs` and `docs/evidence/AI-3/flows/`.
5. Handoff.
