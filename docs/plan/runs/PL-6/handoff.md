# Handoff — PL-6 · Push notifications switched on        attempt 1 · plan/pl-6 · HEAD: the branch tip

**Outcome claimed.** The server has a push adapter (device tokens, delivery queue, `push-dispatch-v1`) that builds and sends
generic pushes to a test transport with retries and dead-token removal; no real push was sent and no external service was
called. Delivery to a real phone is OW-16.

## Done when
| Box | Met | Evidence |
|-----|-----|----------|
| The server's push adapter builds and sends a push to a test transport, with retries and dead-token removal tested (delivery to a real device moved to OW-16 on 23 Dec 2026) | yes | `node --test scripts/backend/push-adapter.test.mjs` (18 of 18); `scripts/backend/verify-push.mjs` (13 of 13) on a fresh replay: checks "a dead token is removed, from the ticket or from the receipt…", "a failed send is retried after 1, 5 and 30 minutes and given up after four attempts…", "a receipt marks a push delivered or sends it again…", "a lost worker loses its claim…". Transport: `scripts/backend/push-test-transport.mjs`, injected by tests only |
| A test shows push payloads carry no meal text, body values or names; with notifications denied, in-app notices still work | yes | verify-push "no push carries a name, meal text, body value or note…" (canaries stored in the profile name, a meal, a body entry and the notice's own params; the inbox read finds all four as the positive control; the captured message is compared whole and the claim's keys are exact). Adapter test "nothing else the claim carries reaches the message…". Denied: verify-push "one delivery per registered phone… none without a phone: the inbox still lists and marks it"; app test "with notifications denied › registers no phone, asks for nothing, and the in-app inbox still lists and marks the notice" (`apps/mobile/src/features/settings/__tests__/push-device.test.tsx`) |

The push can be shown to fail: mutations `claim-returns-notice-params` and `message-spreads-claim` in `docs/evidence/PL-6/mutations.txt`.

## What was built
- `supabase/migrations/20261227090000_pl6_push.sql`: `private.push_tokens` (one per sign-in, FK to `auth.sessions` with
  cascade, ten per account), `private.push_deliveries` (fan-out when MB-7 writes a `push_outbox` row), member RPCs
  `push_device_register_v1` / `push_device_unregister_v1`, service-role RPCs `push_claim_v1`, `push_receipts_claim_v1`,
  `push_report_v1`; both tables registered for erasure and excluded from export.
- `supabase/functions/_shared/push/` (payload, Expo transport, dispatch, handler) and `supabase/functions/push-dispatch-v1/`.
  Without `PUSH_TRANSPORT=expo` and `EXPO_PUSH_ACCESS_TOKEN` it answers 503 `PUSH_NOT_CONFIGURED` before claiming anything.
- App: `push-device.ts` and `PushUpkeep.tsx`; off unless the build sets `EXPO_PUBLIC_PUSH_ENABLED=1`; never prompts;
  registers only with permission granted. **Not wired in: no phone registers until S3 applies the patch below.** Neither box
  needs it (sign-out and deletion remove tokens in the database).
- Reused from MB-7: the inbox, `private.notify`, `private.push_outbox` (unchanged) and the notification primer.

**Contract:** no change. No Zod schema was added or changed, so this branch publishes no version and 0.20.0 is unused.
`main` moved during the work (G20.app merged); `git merge-tree` against it is clean and it changed none of the shared files
listed below.

**Ports:** the task asked for a 657xx replay, which cannot exist (the highest TCP port is 65535). The replay is
`fitlog_pl6_replay` on 642xx (`scripts/backend/replay-pl6.mjs`). The shared 55321 stack was not touched.

## Acceptance evidence
`status.mjs show PL-6` lists no ledger rows.

## Gates
| Gate | Command | Result |
|------|---------|--------|
| Standard | `pnpm check` | exit 0: mobile 302 suites, 5366 tests; domain 326 of 326; coverage floors unchanged |
| Backend unit tests | `node --test scripts/backend/*.test.mjs` | 293 of 293, 0 skipped |
| Backend on a replay (instead of `pnpm backend:test`, which targets the shared stack) | `pnpm backend:test:replay-pl6` (push suite, the 28 MB-7 replay suites, SQL lint, contracts) | **exit 1, one known check**: 28 of 29 suites pass (push 13 of 13), lint clean, contract 0.17.0 matches; `verify-account` 12 of 13 (the stale actor-reference count, see Found for other goals) |
| Native export | `pnpm --filter @fitlog/mobile exec expo export --platform ios --platform android --output-dir .expo/export-native` | exit 0, iOS and Android bundled |

`verify-push.mjs` is now part of `pnpm backend:test` (and so of CI); that command itself was not run.

## Inherited and used
| From | Claim | Held? |
|------|-------|-------|
| MB-7 | Every notice writes one generic push to `private.push_outbox`; the inbox is owner-only | yes (verify-inbox 6 of 6) |
| MB-7 | The account suite passes on its replay | **no**: one check expects 27 references to `private.actors`; there are 40 since the G18 to G20 migrations (none is PL-6's) |
| PL-2 | Edge functions deploy from `supabase/functions/`, monitoring is shared | yes |

## Mutation checks
`node scripts/backend/mutate-pl6.mjs <replay dir>`: 36 of 36 caught, every guard restored. Full output, with a green baseline per suite:
`docs/evidence/PL-6/mutations.txt`. It predates the last code commit: two of its entries (`sign-out-skips-the-release`,
`upkeep-not-mounted`) now belong to the S3 patch, leaving 34 in the script. Red runs: `docs/evidence/PL-6/red-*.txt`.

## Review findings
`security-reviewer` (after P1 to P5 and P3b; P3 and P3b were run from the worktree against `main`, because the harness
refuses git in the main checkout), `code-reviewer`, `tdd-guide`, all on sonnet. No critical. Fixed: the code reviewer's high
(one bad token failing a whole batch), the security medium on batches, the other on a sign-out the server never hears of (half: the wiring is in the S3 patch), and the
reviewers' lows on fan-out locking, lock order, `ttl`, counting unapplied reports, silent provider refusals, env examples,
and the test gaps. The fixes were not re-reviewed.

## Review findings left open
- low · `apps/mobile/src/features/settings/push-device.ts` · an Android sign-out while offline may not reach FCM either
  (`unregisterForNotificationsAsync` deletes the FCM token over the network). The server row then stays until the token is
  registered again, the sessions are ended from another device, or the provider reports it gone. Only generic copy could arrive.
- low · `supabase/functions/push-dispatch-v1/index.ts` · the configured path of the deployed function is not exercised,
  because it would call Expo. Its handler and RPC port are tested; the port also runs against the replay's API.
- low · `private.push_deliveries` · final rows are kept until the token or account goes; no retention job.
- low · delivery is at least once: a worker lost after sending can repeat one generic push.

- medium · `scripts/backend/verify-push.mjs` · now in `backend:test`, where its claims take every account's queued pushes on
  that stack; more than 100 older due rows would starve its own.
- low · `supabase/migrations/20261227090000_pl6_push.sql` · the `for key share` and token-first lock changes have no test or
  mutation (they need two concurrent transactions).
- low · `push_receipts_claim` has no mutation; the canary meal's date has a midnight edge; the first app red run was not saved
  (`red-app-review.txt` covers only the later one).
- medium until the patch is applied · `apps/mobile/src/features/auth/session-actions.ts` · an offline sign-out does not release
  the phone on the device side.

## Left undone, and why
- Nothing schedules `push-dispatch-v1` (the repo has no `pg_cron` or `worker-v1`). OW-16 calls it by hand.
- A tapped push opens the app, not the notice's destination (PRD §19.3 "opens the exact analysis"): neither box asks for it.
- A phone registers on the next app start or return after permission is granted, not at the moment of the grant.
- Server copy is English only (Hindi waits for G14.hi).
- The Expo API shapes were checked against its public docs page; the service was never called.

## Found for other goals
- `scripts/backend/verify-account.mjs`: the stale count of 27 actor references (above). None of the 40 is PL-6's, so
  `backend:test:replay:account` should fail on `main` too (inferred, not run there). The assertions after the count in that
  check do not run.
- `verify-gym` and `verify-freezes` print "Fixture cleanup needs attention" lines on a replay while still passing.

## For OW-16
0. Apply S3's patch first; without it the app never asks for a token.
1. Create the Google/Firebase project and give EAS its FCM key; add `google-services.json` to the build.
2. Build with `EXPO_PUBLIC_PUSH_ENABLED=1`; set the function secrets `PUSH_TRANSPORT=expo` and `EXPO_PUSH_ACCESS_TOKEN`
   **on the hosted project only, never in the local `supabase/functions/.env`**: the last `verify-push` check calls the
   deployed function, so a configured local stack would send to Expo.
3. Allow notifications in the app, return to it once, cause a notice (a data export), then `POST
   /functions/v1/push-dispatch-v1` with the service-role key.

## For the integrator
The shared stack needs `20261227090000_pl6_push.sql` applied, and probably a restart to serve `push-dispatch-v1`, before
`pnpm backend:test` can pass there.

## Requests for other lanes' files
**S3, one patch: `docs/evidence/PL-6/s3-request-UNAPPLIED.patch`** (`git apply` from the root; checked to apply at this tip,
and with it applied the two test files pass, 28 of 28):
- `apps/mobile/src/app/_layout.tsx`: mount `<PushUpkeep />` beside `<ReminderUpkeep />`;
- `apps/mobile/src/features/auth/session-actions.ts`: call `releasePushDevice()` on sign-out;
- `apps/mobile/src/ui/__tests__/root-layout-gate.test.tsx` (mount assertion), with the matching sign-out test in
  `push-device.test.tsx` and the two mutations.

Edits this branch does make outside its own new files:
- shared: `package.json` (`backend:test`, `backend:test:replay-pl6`), `apps/mobile/src/data/database.types.ts` (regenerated,
  8 added lines);
- S5's folder: only new files and tests under `apps/mobile/src/features/settings/`;
- env examples: `apps/mobile/.env.example`, `supabase/functions/.env.example`;
- S1's own: `supabase/config.toml` (`[functions.push-dispatch-v1] verify_jwt = true`), `scripts/backend/verify-account.mjs`
  (the two new tables in the list of tables that may reference profiles).

Migration name used: `20261227090000`.

## Decisions forced (for the tracker decision log)
- Push provider interface is the Expo push service (003 §3's candidate); adoption stays with OW-16.
- A token is tied to its sign-in in the database, so sign-out and account deletion remove it without the phone.
- Pushes expire after 24 hours, unsent or at the provider.
- Push tokens are not part of the personal export (a technical address).

## Traps hit
- `member_active()` already refuses an ended session, so no separate "session ended" refusal exists.
- `eslint` and `prettier` must be the repo's (`pnpm exec`); `npx prettier` formats differently.
