# Review API of the member store (for SC-1: the sync centre, Keep mine and Keep server)

Everything here is in `apps/mobile/src/data/member-store.ts` (signatures quoted from the code) and `packages/domain/src/logging.ts`.
Read it instead of the store. Each claim names the test that proves it. A screen needs no other part of the store for this box.

## 1. Surface

```ts
// useMember() gives { store, profile, ...snapshot }
interface MemberSnapshot {
  data: MemberData; operations: Operation[]; drafts: Record<string, unknown>;
  ready: boolean; syncing: boolean;
  error: string | null;      // a storage error ("disk full"), cleared by the next successful write; never a network state
  offline: boolean;          // the last sync could not reach the server
  authPaused: boolean;       // sync stopped on an expired or changed sign-in; nothing dropped
}
interface ReviewItem {
  id: string;                // the operation id: pass it to discardLocal and retryOperation
  entityId: string;          // the workout (or programme) the operation belongs to: WorkoutSession.id
  kind: Operation['kind'];   // 'set.commit', 'session.finish', 'session.create', ...
  status: 'conflict' | 'rejected';
  error: string | null;      // the server's message, English, for logs; map it from `status` and `kind` for the screen
  createdAt: string;
}
store.reviewItems(): ReviewItem[]                       // synchronous, from the snapshot; oldest first
store.discardLocal(operationId: string): Promise<void>  // Keep server
store.retryOperation(operationId: string): Promise<void>// the only "Keep mine" the store has today (see 4)
store.sync(options?: { respectBackoff?: boolean }): Promise<void>  // never rejects; the timer passes respectBackoff
store.nextInstance(sessionId: string, loggedInstanceId: string): string | null // superset suggestion, not review
```

`WorkoutSession.syncState` is `'pending' | 'synced' | 'conflict'`. It follows the operations of that workout: any `conflict` or
`rejected` operation makes it `'conflict'`, otherwise any unsynced operation makes it `'pending'`, otherwise `'synced'`.
Use it for the badge on a workout; use `reviewItems()` for the list.

Re-render: `useMember()` re-renders on every snapshot change, and `reviewItems()` reads the current snapshot, so call it in render.

## 2. States of an operation (`Operation.status`)

| status     | meaning                                                                                              | in `reviewItems()` | blocks the ones behind it on the same workout |
| ---------- | ---------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------- |
| `pending`  | queued, or failed with a retryable error and waiting for backoff                                     | no                 | yes, until synced                             |
| `syncing`  | only ever seen in an old cache; turned into `pending` on open                                        | no                 | n/a                                           |
| `synced`   | the server accepted it (or replayed the original outcome)                                            | no                 | no                                            |
| `conflict` | the server said the base is stale or the id was reused with other input or another workout is active | **yes**            | **yes**                                       |
| `rejected` | the server refused it for good (invalid values, not allowed)                                         | **yes**            | **yes**                                       |

What blocks what: every new operation on a workout depends on the last unsynced operation of that same workout
(`op()` sets `dependencies`). The sender skips an operation whose dependency is not `synced`. So one `conflict` or `rejected`
operation holds every later operation on that workout, including `session.finish`. Finish still works for the member (it is
durable locally, test "start, log and finish all succeed locally, say offline, and survive a relaunch"), but it does not reach the server until the review is decided.
Other workouts and other entities are not blocked. The screen must say so: **Finish is not blocked, its sync is**.

The sender never sends a `conflict` or `rejected` operation again by itself.

## 3. Which errors become which class (`classifyOperationFailure`, fixture `packages/domain/fixtures/live-logging.v1.json`)

Order of the rules, first match wins:

| Evidence                                                                                     | Class      | Operation ends as                                                                   |
| -------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------- |
| code `ACCOUNT_CHANGED`                                                                       | `auth`     | stays `pending`; `authPaused` true; nothing counted                                 |
| HTTP 401, or PGRST301/302/303                                                                | `auth`     | same                                                                                |
| message starts with `Operation ID reused` (either wording)                                   | `conflict` | `conflict`                                                                          |
| message matches `dependency pending`                                                         | `retry`    | `pending`, backoff                                                                  |
| code 40001 (stale base, "Another workout is active", "Workout is no longer active") or 23505 | `conflict` | `conflict`                                                                          |
| code 42501, P0001, any 22xxx, any other 23xxx                                                | `rejected` | `rejected`                                                                          |
| any other HTTP 4xx except 408 and 429                                                        | `rejected` | `rejected`                                                                          |
| everything else (network, 5xx, 408, 429)                                                     | `retry`    | `pending`, `attempts` +1, backoff 2 s doubling to 300 s with jitter, `offline` true |

A cache failure after a successful send is not a send failure: nothing is counted, `offline` stays false, `error` carries the
storage message, and the next sync only records what the server already accepted (tests "a cache failure after a successful send").

## 4. What each decision does, and what it cannot do

**Keep server: `discardLocal(id)`.** Drops that operation and every operation that depends on it (the closure, so everything queued
behind it on that workout), removes the sets those operations added, puts the workout back to the revision the first dropped
command was written against, then runs `sync()`, which reloads the server copy. If the dropped operations included
`session.create`, the local workout disappears. Throws `Error('Nothing to review')` for an id that is not a `conflict` or
`rejected` operation. Works offline for the local part; the reload waits for the network (test "puts the workout back to the
revision the dropped command was written against").
Caveat: dropped `set.edit`, `set.delete` and `session.finish` effects are not undone locally until the reload merges; show the
workout as loading until `syncing` is false after a discard.

**Keep mine: `retryOperation(id)`.** Marks the operation `pending` again (clears its error and backoff) and runs `sync()`, which
sends it unchanged. It succeeds only when the cause has gone:

- `session.create` refused with "Another workout is active": works after the other workout is finished on the other device and
  the member taps Keep mine.
- a `rejected` operation whose cause was outside the operation (for example an account that was not active): works after that is fixed.
- **a stale base (`Workout changed; review conflict`) and a reused id with different input fail again with the same class.** The
  operation carries its old `baseRevision` and its old id, and the store has no rebase. So for those two the screen can offer
  **Keep server only**; offering Keep mine would send the member round in a circle. If the product needs Keep mine for a stale
  base, the store needs a new `keepMine(id)` that reloads, then rewrites the operation chain onto the server's revision. That is
  not built, and no test exists for it. Decide with the owner before the screen promises it.
  Throws `Error('Nothing to review')` for an id that is not under review.

Neither call is automatic: the store never discards or resends a reviewed operation by itself (tests in the group "conflicts go to
review and are never dropped": "work behind a conflicted operation waits for its review", "keep server removes the conflicted operation
and what depends on it, then the server copy wins", "retry puts a reviewed operation back in the queue and it is sent again").

## 5. Worked examples, one per state

All values are those the tests use (`apps/mobile/src/data/__tests__/outbox-faults.test.ts`, `outbox-hardening.test.ts`).

**pending (offline logging).** The member logs a set with no network.

```ts
await store.logSet(sessionId, setInput, 90);
store.getSnapshot().operations.at(-1)?.status; // 'pending'
store.getSnapshot().data.sessions[0]?.syncState; // 'pending'
store.reviewItems(); // []
```

Show "waiting to sync". Nothing to decide.

**conflict (another device moved the workout on).** Device B changed the workout; device A logged two sets offline, then synced.

```ts
await store.sync();
store.reviewItems();
// [{ id: '<set 1 op>', entityId: sessionId, kind: 'set.commit', status: 'conflict',
//    error: 'Workout changed; review conflict', createdAt: '...' }]
store.getSnapshot().data.sessions[0]?.syncState; // 'conflict'
// the second set's operation is still 'pending' behind it, and a later session.finish would wait too
```

Show one row per item (group by `entityId`; the items behind the first are not listed, only the first is the decision).
Offer Keep server: `await store.discardLocal(item.id)` removes both sets from the workout and reloads. Do not offer Keep mine for this one (4).

**rejected (the server will never accept it).** A set with values the server refuses.

```ts
// the server answers { code: '22023', message: 'Required set values missing' }
store.reviewItems(); // [{ ..., kind: 'set.commit', status: 'rejected', error: 'Required set values missing' }]
```

Show "this set could not be saved". Keep server drops it; Keep mine would be refused the same way unless the cause was external.

**conflict that Keep mine can fix (second active workout).** Device A and B each started a workout offline; B synced first.

```ts
store.reviewItems(); // [{ ..., kind: 'session.create', status: 'conflict', error: 'Another workout is active' }]
// the member finishes the other workout, then:
await store.retryOperation(item.id); // pending again, sent at once; item leaves the list when it syncs
```

**synced (cleared).** After the decision and a successful sync:

```ts
store.reviewItems(); // []
store.getSnapshot().data.sessions[0]?.syncState; // 'synced'
```

The item disappears by itself; there is nothing to dismiss.

**authPaused.** Another account signed in on the phone while work was queued.

```ts
store.getSnapshot().authPaused; // true
store.getSnapshot().operations[0]?.status; // 'pending', attempts 0, nothing lost
```

Show "sign in as <name> to finish syncing". `reviewItems()` stays empty: this is not a decision. It clears when the right account signs in (test `member-session.test.ts`).

**offline.** `offline` true after a failed send or load. It is a network state; `error` is only for storage. Both can be shown at once.

## 6. For the screen

- Entry points: the sync centre (`apps/mobile/src/features/settings/SyncScreen.tsx`) and a badge from `session.syncState === 'conflict'`.
- User text goes through `t()`; the `error` strings are for logs. Pick the sentence from `kind` and `status`, and from section 3 for the cause.
- Sign-out already refuses while operations are unsynced (`SettingsScreen`); with an item under review, that message should send the member to the list.
- Tests to copy: `outbox-faults.test.ts` (group "conflicts go to review and are never dropped") and `outbox-hardening.test.ts` (group "keeping the server version"). The server side of "Another workout is active" is the check "AC29: two devices start offline workouts: the first accepted is active, the second is refused and can be sent once the first is finished" in `scripts/backend/verify-logging.mjs`.
