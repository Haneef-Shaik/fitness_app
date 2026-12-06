# Checkpoint — G17.api-fix1 (follow-up fix to G17.api, not a board goal)

Branch `plan/g17-api-uuid-fix`, from main 2371f7a. Nothing is claimed on the board; no `status.mjs set`.

## Done
1. Grep of every md5- or hash-derived uuid (supabase/migrations, scripts, packages): 7 live sites in 3 functions
   (`gym_import_command`: member, membership, opening charge; `gym_finance_command`: cancel and issue step command IDs, membership;
   `gym_lifecycle_command`: export ID). MB-5's `private.copied_item_id` already sets version and variant bits; content ids use a real uuid v5 in JS.
2. `replay-g17.mjs` takes `G17_REPLAY_PROJECT_ID` and `G17_REPLAY_PORT_BASE` (defaults unchanged); my replay is `fitlog_g17fix_replay`, base 57120.
3. RED: new checks in verify-gym-import / -finance / -lifecycle fail on the pre-fix replay (`docs/evidence/G17.api-fix1/red-before-fix.txt`).

## Next
- Migration `20261212090600_g17_derived_uuid.sql` (helper `private.derived_uuid`, three functions re-created), GREEN, mutations, full replay, contract check, reviews, handoff.
