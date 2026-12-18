import { CorrectionRefusedError } from '../correction';
import type { PerformedSet } from '@fitlog/domain';
import { setInput, world } from './outbox-world';

// MB-3.merge (PRD 20.3): two devices of one member. New sets merge; a same-set edit or delete and a finish need the current
// revision, and a conflict offers Keep server (discardLocal) or applying the local version as a reviewed new correction
// (applyAsCorrection). The fake server follows the rules of private.apply_set_commit (scripts/backend/verify-set-merge.mjs).

const otherDeviceSet = (
  id: string,
  instanceId: string,
  patch: Partial<PerformedSet> = {},
): PerformedSet => ({
  id,
  mutationId: id,
  instanceId,
  reps: 5,
  loadKg: 60,
  durationSeconds: null,
  distanceMetres: null,
  rpe: null,
  rir: null,
  type: 'working',
  notes: '',
  performedAt: '2026-12-05T10:00:30.000Z',
  revision: 1,
  deletedAt: null,
  ...patch,
});
const OTHER = '00000000-0000-4000-8000-0000000000f1';

async function twoDevices() {
  const w = world();
  const store = w.open();
  const { sessionId, instanceId } = await w.started(store);
  await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
  await store.sync();
  return { w, store, sessionId, instanceId };
}

describe('new sets from two devices merge', () => {
  it('a set logged offline lands beside the other device’s set, with no review, and the next load shows both', async () => {
    const { w, store, sessionId, instanceId } = await twoDevices();
    w.server.addSet(sessionId, otherDeviceSet(OTHER, instanceId));
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 12 }), 90, w.uuid());
    await store.logSet(sessionId, setInput(instanceId, { reps: 11 }), 90, w.uuid());
    await store.sync();
    expect(store.reviewItems()).toEqual([]);
    expect(store.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
    expect(w.server.sessions.get(sessionId)?.sets.map((s) => s.reps)).toEqual([8, 5, 12, 11]);
    expect(store.getSnapshot().data.sessions[0]?.sets.map((s) => s.reps)).toEqual([8, 5, 12, 11]);
    expect(store.getSnapshot().data.sessions[0]?.syncState).toBe('synced');
  });
  it('a set the server already holds under another operation id is a conflict, never a second set', async () => {
    const { w, store, sessionId, instanceId } = await twoDevices();
    w.server.addSet(sessionId, otherDeviceSet(OTHER, instanceId));
    w.server.failNext.push({
      code: '23505',
      message: 'duplicate key value violates unique constraint',
    });
    await store.logSet(sessionId, setInput(instanceId, { reps: 3 }), 90, w.uuid());
    await store.sync();
    expect(store.reviewItems().map((r) => r.status)).toEqual(['conflict']);
    expect(w.server.sessions.get(sessionId)?.sets).toHaveLength(2);
  });
});

describe('a stale finish: Keep server, or apply it as a reviewed new correction', () => {
  async function staleFinish() {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    d.w.clock.now += 5000;
    await d.store.finishWorkout(d.sessionId);
    await d.store.sync();
    return d;
  }
  it('is a conflict that waits for the member', async () => {
    const { w, store, sessionId } = await staleFinish();
    expect(store.reviewItems().map((r) => [r.kind, r.status])).toEqual([
      ['session.finish', 'conflict'],
    ]);
    expect(w.server.sessions.get(sessionId)?.status).toBe('in_progress');
    const sent = w.server.sent.length;
    await store.sync();
    expect(w.server.sent.length).toBe(sent);
  });
  it('applyAsCorrection writes it on the server’s revision under a new id, and the finish reaches the server', async () => {
    const { w, store, sessionId } = await staleFinish();
    const old = store.reviewItems()[0]!;
    await store.applyAsCorrection(old.id);
    expect(store.reviewItems()).toEqual([]);
    const ops = store.getSnapshot().operations;
    expect(ops.some((o) => o.id === old.id)).toBe(false);
    const sent = w.server.sent.at(-1)!;
    expect(sent.kind).toBe('session.finish');
    expect(sent.id).not.toBe(old.id);
    expect(sent.baseRevision).toBe(w.server.sessions.get(sessionId)!.revision - 1);
    expect(w.server.sessions.get(sessionId)?.status).toBe('completed');
    expect(w.server.sessions.get(sessionId)?.sets).toHaveLength(2);
    expect(store.getSnapshot().data.sessions[0]?.status).toBe('completed');
    expect(store.getSnapshot().data.sessions[0]?.syncState).toBe('synced');
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(2);
  });
  it('keeps the work queued behind it in order, on the new operation', async () => {
    const { w, store, sessionId } = await staleFinish();
    const [first] = store.getSnapshot().data.sessions[0]!.sets;
    w.clock.now += 1000;
    await store.editSet(sessionId, { ...first!, reps: 7 });
    const old = store.reviewItems()[0]!;
    await store.applyAsCorrection(old.id);
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sessions.get(sessionId)?.sets.find((s) => s.id === first!.id)?.reps).toBe(7);
    expect(w.server.sessions.get(sessionId)?.status).toBe('completed');
  });
  it('Keep server still drops it and what depends on it', async () => {
    const { w, store, sessionId } = await staleFinish();
    await store.discardLocal(store.reviewItems()[0]!.id);
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sessions.get(sessionId)?.status).toBe('in_progress');
    expect(store.getSnapshot().data.sessions[0]?.status).toBe('in_progress');
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(2);
  });
  it('is refused, and nothing changes, when the other device already finished the workout', async () => {
    const { w, store, sessionId } = await staleFinish();
    w.server.sessions.set(sessionId, { ...w.server.sessions.get(sessionId)!, status: 'completed' });
    const before = structuredClone(store.getSnapshot().operations);
    await expect(store.applyAsCorrection(store.reviewItems()[0]!.id)).rejects.toMatchObject({
      reason: 'workout-closed',
    });
    expect(store.getSnapshot().operations).toEqual(before);
    expect(store.reviewItems()).toHaveLength(1);
  });
});

describe('a same-set edit or delete with a stale revision', () => {
  async function staleEdit() {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    const mine = d.store.getSnapshot().data.sessions[0]!.sets[0]!;
    d.w.clock.now += 5000;
    await d.store.editSet(d.sessionId, { ...mine, reps: 10 });
    await d.store.sync();
    return { ...d, mine };
  }
  it('conflicts, and applyAsCorrection applies the local values on the server’s current set revision', async () => {
    const { w, store, sessionId, mine } = await staleEdit();
    const item = store.reviewItems()[0]!;
    expect([item.kind, item.status]).toEqual(['set.edit', 'conflict']);
    // The server changed the same set meanwhile: the correction must be written on that revision.
    const server = w.server.sessions.get(sessionId)!;
    w.server.sessions.set(sessionId, {
      ...server,
      revision: server.revision + 1,
      sets: server.sets.map((s) => (s.id === mine.id ? { ...s, reps: 9, revision: 3 } : s)),
    });
    await store.applyAsCorrection(item.id);
    expect(store.reviewItems()).toEqual([]);
    const after = w.server.sessions.get(sessionId)!.sets.find((s) => s.id === mine.id)!;
    expect([after.reps, after.revision]).toEqual([10, 4]);
    expect(store.getSnapshot().data.sessions[0]?.syncState).toBe('synced');
  });
  it('a later edit of the same set follows it, on the right set revision', async () => {
    const { w, store, sessionId, mine } = await staleEdit();
    w.clock.now += 1000;
    const local = store.getSnapshot().data.sessions[0]!.sets.find((s) => s.id === mine.id)!;
    await store.editSet(sessionId, { ...local, reps: 11 });
    await store.applyAsCorrection(store.reviewItems()[0]!.id);
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sessions.get(sessionId)!.sets.find((s) => s.id === mine.id)?.reps).toBe(11);
  });
  it('a delete is applied the same way', async () => {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    const mine = d.store.getSnapshot().data.sessions[0]!.sets[0]!;
    d.w.clock.now += 5000;
    await d.store.deleteSet(d.sessionId, mine.id);
    await d.store.sync();
    expect(d.store.reviewItems().map((r) => r.kind)).toEqual(['set.delete']);
    await d.store.applyAsCorrection(d.store.reviewItems()[0]!.id);
    expect(d.store.reviewItems()).toEqual([]);
    expect(
      d.w.server.sessions.get(d.sessionId)!.sets.find((s) => s.id === mine.id)?.deletedAt,
    ).not.toBeNull();
  });
  it('is Keep server only when the server deleted that set meanwhile', async () => {
    const { w, store, sessionId, mine } = await staleEdit();
    const server = w.server.sessions.get(sessionId)!;
    w.server.sessions.set(sessionId, {
      ...server,
      sets: server.sets.map((s) =>
        s.id === mine.id ? { ...s, deletedAt: '2026-12-05T10:01:00.000Z' } : s,
      ),
    });
    const before = structuredClone(store.getSnapshot().operations);
    const refused = store.applyAsCorrection(store.reviewItems()[0]!.id);
    await expect(refused).rejects.toBeInstanceOf(CorrectionRefusedError);
    await expect(refused).rejects.toMatchObject({ reason: 'set-state' });
    expect(store.getSnapshot().operations).toEqual(before);
    await store.discardLocal(store.reviewItems()[0]!.id);
    expect(store.reviewItems()).toEqual([]);
  });
  it('is Keep server only when the server no longer has the workout', async () => {
    const { w, store, sessionId } = await staleEdit();
    w.server.sessions.delete(sessionId);
    await expect(store.applyAsCorrection(store.reviewItems()[0]!.id)).rejects.toMatchObject({
      reason: 'workout-missing',
    });
  });
});

describe('applyAsCorrection is a reviewed decision, never automatic or open to anything', () => {
  it('refuses an operation that is not under review', async () => {
    const { store } = await twoDevices();
    await expect(store.applyAsCorrection('00000000-0000-4000-8000-00000000dead')).rejects.toThrow(
      'Nothing to review',
    );
    await expect(store.applyAsCorrection(store.getSnapshot().operations[0]!.id)).rejects.toThrow(
      'Nothing to review',
    );
  });
  it('refuses a conflict that a new base cannot repair (a second active workout)', async () => {
    const w = world();
    const store = w.open();
    await w.started(store);
    w.server.failNext.push({ code: '40001', message: 'Another workout is active' });
    await store.sync();
    const item = store.reviewItems()[0];
    expect(item?.kind).toBe('session.create');
    await expect(store.applyAsCorrection(item!.id)).rejects.toMatchObject({
      reason: 'unsupported',
    });
  });
  it('offline: nothing is rewritten, the member is shown offline and the item stays under review', async () => {
    const { w, store, sessionId, instanceId } = await twoDevices();
    w.server.addSet(sessionId, otherDeviceSet(OTHER, instanceId));
    await store.finishWorkout(sessionId);
    await store.sync();
    const before = structuredClone(store.getSnapshot().operations);
    (w.server.load as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('Network request failed'), {}),
    );
    await expect(store.applyAsCorrection(store.reviewItems()[0]!.id)).rejects.toThrow('Network');
    expect(store.getSnapshot().offline).toBe(true);
    expect(store.getSnapshot().operations).toEqual(before);
  });
  it('a sign-in that expired pauses sync and rewrites nothing', async () => {
    const { w, store, sessionId, instanceId } = await twoDevices();
    w.server.addSet(sessionId, otherDeviceSet(OTHER, instanceId));
    await store.finishWorkout(sessionId);
    await store.sync();
    const before = structuredClone(store.getSnapshot().operations);
    (w.server.load as jest.Mock).mockRejectedValueOnce(
      Object.assign(new Error('JWT expired'), { status: 401 }),
    );
    await expect(store.applyAsCorrection(store.reviewItems()[0]!.id)).rejects.toThrow('JWT');
    expect(store.getSnapshot().authPaused).toBe(true);
    expect(store.getSnapshot().operations).toEqual(before);
  });
});

describe('applyAsCorrection only repairs a stale base', () => {
  async function conflictedEdit(failure: { code: string; message: string }) {
    const d = await twoDevices();
    const mine = d.store.getSnapshot().data.sessions[0]!.sets[0]!;
    d.w.server.failNext.push(failure);
    await d.store.editSet(d.sessionId, { ...mine, reps: 10 });
    await d.store.sync();
    return d;
  }
  it.each([
    ['a rejection', { code: '22023', message: 'Cannot remove performed exercise' }],
    ['a reused operation id', { code: '22023', message: 'Operation ID reused' }],
    ['a second active workout', { code: '40001', message: 'Another workout is active' }],
  ])('%s is Keep server only, and nothing is rewritten', async (_name, failure) => {
    const { w, store } = await conflictedEdit(failure);
    const before = structuredClone(store.getSnapshot().operations);
    const sent = w.server.sent.length;
    await expect(store.applyAsCorrection(store.reviewItems()[0]!.id)).rejects.toMatchObject({
      reason: 'not-stale',
    });
    expect(store.getSnapshot().operations).toEqual(before);
    expect(w.server.sent.length).toBe(sent);
  });
  it('a second tap on the same item is refused: its old id is gone', async () => {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    await d.store.finishWorkout(d.sessionId);
    await d.store.sync();
    const id = d.store.reviewItems()[0]!.id;
    await d.store.applyAsCorrection(id);
    await expect(d.store.applyAsCorrection(id)).rejects.toThrow('Nothing to review');
  });
  it('the server moving on again before the correction arrives is a new conflict, reviewed again, with the local values kept', async () => {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    await d.store.finishWorkout(d.sessionId);
    await d.store.sync();
    const old = d.store.reviewItems()[0]!;
    d.w.server.failNext.push({ code: '40001', message: 'Workout changed; review conflict' });
    await d.store.applyAsCorrection(old.id);
    const again = d.store.reviewItems();
    expect(again).toHaveLength(1);
    expect(again[0]!.id).not.toBe(old.id);
    expect(d.store.getSnapshot().data.sessions[0]?.status).toBe('completed');
    await d.store.applyAsCorrection(again[0]!.id);
    expect(d.store.reviewItems()).toEqual([]);
    expect(d.w.server.sessions.get(d.sessionId)?.status).toBe('completed');
  });
  it('an item that was decided while the server copy was loading is not rewritten', async () => {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    await d.store.finishWorkout(d.sessionId);
    await d.store.sync();
    const id = d.store.reviewItems()[0]!.id;
    const real = (d.w.server.load as jest.Mock).getMockImplementation()!;
    let release: () => void = () => {};
    (d.w.server.load as jest.Mock).mockImplementationOnce(
      () => new Promise((resolve) => (release = () => resolve(real()))),
    );
    const applying = d.store.applyAsCorrection(id);
    await d.store.discardLocal(id); // Keep server wins the race
    release();
    await expect(applying).rejects.toThrow('Nothing to review');
    expect(d.store.reviewItems()).toEqual([]);
    expect(d.w.server.sessions.get(d.sessionId)?.status).toBe('in_progress');
  });
  it('the rewritten queue and the shifted revisions survive a relaunch', async () => {
    const d = await twoDevices();
    d.w.server.addSet(d.sessionId, otherDeviceSet(OTHER, d.instanceId));
    await d.store.finishWorkout(d.sessionId);
    await d.store.sync();
    d.w.server.failNext.push({}); // the corrected finish cannot be sent yet: it stays pending
    await d.store.applyAsCorrection(d.store.reviewItems()[0]!.id);
    const serverRevision = d.w.server.sessions.get(d.sessionId)!.revision;
    const relaunched = d.w.open();
    await relaunched.initialize({ awaitSync: false });
    const pending = relaunched.getSnapshot().operations.filter((o) => o.status === 'pending');
    expect(pending.map((o) => [o.kind, o.baseRevision])).toEqual([
      ['session.finish', serverRevision],
    ]);
    expect(relaunched.reviewItems()).toEqual([]);
    expect(relaunched.getSnapshot().data.sessions[0]?.revision).toBe(serverRevision + 1);
  });
});

describe('the device keeps working after a merge', () => {
  it('sets that merged, then a finish once the copy is reloaded: no review, the workout is completed on the server', async () => {
    const { w, store, sessionId, instanceId } = await twoDevices();
    w.server.addSet(sessionId, otherDeviceSet(OTHER, instanceId));
    await store.logSet(sessionId, setInput(instanceId, { reps: 12 }), 90, w.uuid());
    await store.sync();
    expect(store.reviewItems()).toEqual([]);
    w.clock.now += 5000;
    await store.finishWorkout(sessionId);
    await store.sync();
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.sessions.get(sessionId)?.status).toBe('completed');
    expect(w.server.sessions.get(sessionId)?.sets).toHaveLength(3);
  });
  it('a set id the server already holds is a conflict, and the local set is neither dropped nor doubled', async () => {
    const { w, store, sessionId, instanceId } = await twoDevices();
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 3 }), 90, w.uuid());
    const queued = store.getSnapshot().operations.at(-1)!;
    const setId = (queued.payload as { set: { id: string } }).set.id;
    w.server.addSet(sessionId, otherDeviceSet(setId, instanceId));
    await store.sync();
    expect(store.reviewItems().map((r) => [r.kind, r.status])).toEqual([
      ['set.commit', 'conflict'],
    ]);
    expect(store.getSnapshot().data.sessions[0]?.sets.filter((s) => s.id === setId)).toHaveLength(
      1,
    );
    expect(w.server.sessions.get(sessionId)?.sets.filter((s) => s.id === setId)).toHaveLength(1);
    await expect(store.applyAsCorrection(queued.id)).rejects.toMatchObject({
      reason: 'unsupported',
    });
  });
});
