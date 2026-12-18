import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Operation } from './models.ts';
import { rebaseReviewedOperation, type ServerWorkoutState } from './rebase.ts';

// MB-3.merge (PRD 20.3): a reviewed operation is written again on the server's revision; what is queued behind it follows.
const WORKOUT = '00000000-0000-4000-8000-0000000000a1';
const SET_A = '00000000-0000-4000-8000-0000000000b1';
const SET_B = '00000000-0000-4000-8000-0000000000b2';
const op = (
  id: string,
  kind: Operation['kind'],
  baseRevision: number,
  payload: Record<string, unknown>,
  dependencies: string[] = [],
  patch: Partial<Operation> = {},
): Operation => ({
  id,
  ownerId: '00000000-0000-4000-8000-000000000001',
  entityId: WORKOUT,
  kind,
  baseRevision,
  payload,
  createdAt: '2026-12-12T10:00:00.000Z',
  dependencies,
  attempts: 3,
  status: 'pending',
  error: null,
  ...patch,
});
const id = (n: number) => `00000000-0000-4000-8000-00000000${String(n).padStart(4, '0')}`;
const edit = (
  opId: string,
  base: number,
  setId: string,
  setRevision: number,
  reps: number,
  deps: string[] = [],
) =>
  op(
    opId,
    'set.edit',
    base,
    { set: { id: setId, reps, revision: setRevision + 1 }, setRevision },
    deps,
  );
const finish = (opId: string, base: number, deps: string[] = []) =>
  op(
    opId,
    'session.finish',
    base,
    { status: 'completed', endedAt: '2026-12-12T11:00:00.000Z', notes: '' },
    deps,
  );
const server = (patch: Partial<ServerWorkoutState> = {}): ServerWorkoutState => ({
  revision: 9,
  status: 'in_progress',
  deletedAt: null,
  sets: [
    { id: SET_A, revision: 4, deletedAt: null },
    { id: SET_B, revision: 1, deletedAt: null },
  ],
  ...patch,
});
const fresh = () => id(900);

test('a stale finish is written again on the server revision, with a new id, and its dependents follow', () => {
  const stale = finish(id(1), 3, [id(0)]);
  const next = op(
    id(2),
    'set.edit',
    4,
    { set: { id: SET_B, reps: 5, revision: 2 }, setRevision: 1 },
    [id(1)],
    {
      status: 'pending',
    },
  );
  const queue = [stale, next];
  const before = structuredClone(queue);
  const result = rebaseReviewedOperation(queue, id(1), server(), fresh);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(queue, before, 'the input is never modified');
  assert.equal(result.operationId, id(900));
  assert.equal(result.revisionShift, 6);
  assert.equal(result.set, null);
  const [moved, following] = result.operations;
  assert.equal(moved?.id, id(900));
  assert.equal(moved?.baseRevision, 9);
  assert.equal(moved?.status, 'pending');
  assert.equal(moved?.attempts, 0);
  assert.equal(moved?.error, null);
  assert.deepEqual(moved?.dependencies, [id(0)], 'its own dependencies stay');
  assert.deepEqual(moved?.payload, stale.payload, 'the member’s own values are kept');
  assert.equal(following?.baseRevision, 10, 'the next operation keeps its distance from it');
  assert.deepEqual(
    following?.dependencies,
    [id(900)],
    'it waits for the rewritten operation, not the old id',
  );
  assert.deepEqual(following?.payload, next.payload, 'another set is not renumbered');
});

test('a stale set edit takes the server’s revision of the set, and a later edit of the same set keeps its distance', () => {
  const queue = [edit(id(1), 2, SET_A, 1, 6), edit(id(2), 3, SET_A, 2, 7, [id(1)])];
  const result = rebaseReviewedOperation(queue, id(1), server(), fresh);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.set, { id: SET_A, revisionShift: 3 });
  const [first, second] = result.operations as [Operation, Operation];
  assert.deepEqual(first.payload, { set: { id: SET_A, reps: 6, revision: 5 }, setRevision: 4 });
  assert.equal(first.baseRevision, 9);
  assert.deepEqual(second.payload, { set: { id: SET_A, reps: 7, revision: 6 }, setRevision: 5 });
  assert.equal(second.baseRevision, 10);
});

test('a stale set delete is written on the server’s revision of that set', () => {
  const del = op(id(1), 'set.delete', 2, { setId: SET_A, setRevision: 1 });
  const deleted = rebaseReviewedOperation([del], id(1), server(), fresh);
  assert.equal(
    deleted.ok && (deleted.operations[0]?.payload as { setRevision: number }).setRevision,
    4,
  );
});

test('a restore is Keep server only (the server accepts one only within 10 seconds of the delete), but one queued behind a rebased edit of its set follows it', () => {
  const restore = op(id(1), 'set.restore', 2, { setId: SET_A, setRevision: 1 });
  assert.deepEqual(rebaseReviewedOperation([restore], id(1), server(), fresh), {
    ok: false,
    reason: 'unsupported',
  });
  const queue = [
    edit(id(1), 2, SET_A, 1, 6),
    op(id(2), 'set.delete', 3, { setId: SET_A, setRevision: 2 }, [id(1)]),
    op(id(3), 'set.restore', 4, { setId: SET_A, setRevision: 3 }, [id(2)]),
  ];
  const result = rebaseReviewedOperation(queue, id(1), server(), fresh);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(
    result.operations.map((o) => [
      o.baseRevision,
      (o.payload as { setRevision: number }).setRevision,
      o.dependencies,
    ]),
    [
      [9, 4, []],
      [10, 5, [id(900)]],
      [11, 6, [id(2)]],
    ],
    'the chain keeps its order, through more than one step',
  );
});

test('only the operations that depend on the reviewed one move, and only the same set is renumbered', () => {
  const queue = [
    edit(id(1), 2, SET_A, 1, 6),
    edit(id(2), 3, SET_B, 1, 7, [id(1)]),
    op(id(3), 'set.commit', 4, { set: { id: id(77) } }, [id(2)]),
    op(id(4), 'set.commit', 2, { set: { id: id(78) } }, []),
  ];
  const result = rebaseReviewedOperation(queue, id(1), server(), fresh);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  const [, other, commit, independent] = result.operations as [
    Operation,
    Operation,
    Operation,
    Operation,
  ];
  assert.equal(other.baseRevision, 10);
  assert.deepEqual(other.payload, queue[1]?.payload, 'another set keeps its own revision');
  assert.equal(commit.baseRevision, 11, 'a commit two steps behind follows');
  assert.deepEqual(commit.dependencies, [id(2)]);
  assert.deepEqual(independent, queue[3], 'an operation that does not depend on it stays');
});

test('a set conflict on the right workout revision moves the set only', () => {
  const queue = [edit(id(1), 9, SET_A, 1, 6)];
  const result = rebaseReviewedOperation(queue, id(1), server(), fresh);
  assert.equal(result.ok && result.revisionShift, 0);
  assert.equal(result.ok && result.operations[0]?.baseRevision, 9);
  assert.equal(result.ok && result.set?.revisionShift, 3);
  const bare = op(id(2), 'set.edit', 5, { set: { id: SET_A, reps: 4 }, setRevision: 1 });
  const bareResult = rebaseReviewedOperation([bare], id(2), server(), fresh);
  assert.deepEqual(bareResult.ok && bareResult.operations[0]?.payload, {
    set: { id: SET_A, reps: 4 },
    setRevision: 4,
  });
});

test('operations of another workout, and ones before the reviewed one, are not touched', () => {
  const before = finish(id(0), 1);
  const other = { ...finish(id(5), 1, [id(1)]), entityId: '00000000-0000-4000-8000-0000000000a2' };
  const unrelated = op(id(6), 'set.commit', 2, { set: { id: SET_B } }, []);
  const queue = [before, finish(id(1), 3), other, unrelated];
  const result = rebaseReviewedOperation(queue, id(1), server(), fresh);
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.deepEqual(result.operations[0], before);
  assert.deepEqual(
    result.operations[2],
    other,
    'a dependency on the old id elsewhere is not this workout’s queue',
  );
  assert.deepEqual(result.operations[3], unrelated);
});

test('a finished, discarded or deleted server workout cannot take a finish or a set correction', () => {
  for (const patch of [
    { status: 'completed' as const },
    { status: 'discarded' as const },
    { deletedAt: '2026-12-12T10:00:00.000Z' },
  ])
    assert.deepEqual(
      rebaseReviewedOperation([finish(id(1), 3)], id(1), server(patch), fresh),
      { ok: false, reason: 'workout-closed' },
      JSON.stringify(patch),
    );
  assert.deepEqual(
    rebaseReviewedOperation(
      [edit(id(1), 3, SET_A, 1, 5)],
      id(1),
      server({ status: 'discarded' }),
      fresh,
    ),
    { ok: false, reason: 'workout-closed' },
  );
  assert.deepEqual(
    rebaseReviewedOperation(
      [edit(id(1), 3, SET_A, 1, 5)],
      id(1),
      server({ deletedAt: '2026-12-12T10:00:00.000Z' }),
      fresh,
    ),
    { ok: false, reason: 'workout-closed' },
  );
  // A completed workout still takes a set correction (history corrections, PRD 8.1).
  assert.equal(
    rebaseReviewedOperation(
      [edit(id(1), 3, SET_A, 1, 5)],
      id(1),
      server({ status: 'completed' }),
      fresh,
    ).ok,
    true,
  );
});

test('a set the server no longer holds, or already holds in the wanted state, is Keep server only', () => {
  assert.deepEqual(
    rebaseReviewedOperation(
      [edit(id(1), 3, '00000000-0000-4000-8000-0000000000b9', 1, 5)],
      id(1),
      server(),
      fresh,
    ),
    { ok: false, reason: 'set-missing' },
  );
  const deletedSet = server({
    sets: [{ id: SET_A, revision: 5, deletedAt: '2026-12-12T10:00:00.000Z' }],
  });
  assert.deepEqual(
    rebaseReviewedOperation([edit(id(1), 3, SET_A, 1, 5)], id(1), deletedSet, fresh),
    { ok: false, reason: 'set-state' },
  );
  assert.deepEqual(
    rebaseReviewedOperation(
      [op(id(1), 'set.delete', 3, { setId: SET_A, setRevision: 1 })],
      id(1),
      deletedSet,
      fresh,
    ),
    { ok: false, reason: 'set-state' },
  );
});

test('other operations, an unknown id and a set operation with no set are not rebased', () => {
  const create = op(id(1), 'session.create', 0, { session: {} });
  const commit = op(id(2), 'set.commit', 3, { set: { id: SET_A } });
  const malformed = op(id(3), 'set.delete', 3, {});
  for (const target of [create, commit, malformed])
    assert.deepEqual(
      rebaseReviewedOperation([create, commit, malformed], target.id, server(), fresh),
      { ok: false, reason: 'unsupported' },
      target.kind,
    );
  assert.deepEqual(rebaseReviewedOperation([create], id(77), server(), fresh), {
    ok: false,
    reason: 'unsupported',
  });
});

test('a workout the server does not have is Keep server only', () => {
  assert.deepEqual(rebaseReviewedOperation([finish(id(1), 3)], id(1), null, fresh), {
    ok: false,
    reason: 'workout-missing',
  });
});

test('a session.update is rebased like a finish', () => {
  const update = op(id(1), 'session.update', 3, { session: { instances: [], pauses: [] } });
  const result = rebaseReviewedOperation([update], id(1), server(), fresh);
  assert.equal(result.ok && result.operations[0]?.baseRevision, 9);
});
