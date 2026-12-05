import { createMemberStore } from '../member-store';
import { diskCache, exercise, profile, setInput, world } from './outbox-world';

/**
 * Cases found by the MB-3 review: the rest controls on the store, rest surviving a sync and a relaunch, double-tap edges,
 * the errors a set command can end in, what discarding a conflicted command leaves behind, and closing twice.
 */
const T0 = Date.parse('2026-12-05T10:00:00Z');
const at = (seconds: number) => new Date(T0 + seconds * 1000).toISOString();

describe('the rest timer on the store', () => {
  it('a committed set starts the rest at exactly the prescribed seconds', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(at(90));
  });
  it('+15 and -15 move the deadline and skip clears it; each survives a relaunch', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.adjustRest(sessionId, 15);
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(at(105));
    await store.adjustRest(sessionId, -15);
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(at(90));
    const back = w.open();
    await back.initialize({ awaitSync: false });
    expect(back.getSnapshot().data.sessions[0]?.restDeadline).toBe(at(90));
    await back.adjustRest(sessionId, null);
    expect(back.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
    const again = w.open();
    await again.initialize({ awaitSync: false });
    expect(again.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
  });
  it('adjusting an unknown session changes nothing', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.adjustRest(w.uuid(), 15);
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(at(90));
  });
  it('a sync in the middle of a rest does not wipe the timer', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 10_000;
    await store.sync();
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(at(90));
  });
});

describe('double tap edges', () => {
  it('the same values in another workout inside the window are a real set', async () => {
    const w = world();
    const store = w.open();
    const first = await w.started(store);
    await store.logSet(first.sessionId, setInput(first.instanceId), 90, w.uuid());
    await store.finishWorkout(first.sessionId);
    const second = await w.started(store);
    await store.logSet(second.sessionId, setInput(second.instanceId), 90, w.uuid());
    const sessions = store.getSnapshot().data.sessions;
    expect(sessions.find((s) => s.id === second.sessionId)?.sets).toHaveLength(1);
  });
  it('a tap whose write failed is not remembered: the retry logs the set', async () => {
    const w = world();
    const cache = diskCache(w.disk);
    const store = createMemberStore(profile, cache, w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => 0,
    });
    const { sessionId, instanceId } = await w.started(store);
    (cache.write as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await expect(store.logSet(sessionId, setInput(instanceId), 90, w.uuid())).rejects.toThrow(
      'disk full',
    );
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
  });
  it('the window runs from the acknowledgement, so a slow write does not let the second half of a tap through', async () => {
    const w = world();
    const cache = diskCache(w.disk);
    const store = createMemberStore(profile, cache, w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => 0,
    });
    const { sessionId, instanceId } = await w.started(store);
    const write = cache.write as jest.Mock;
    const fast = write.getMockImplementation() as (...args: unknown[]) => Promise<void>;
    // The next write takes 800 ms: the member is told it is saved 800 ms after the tap.
    write.mockImplementationOnce(async (...args: unknown[]) => {
      w.clock.now += 800;
      await fast(...args);
    });
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 300; // 1100 ms after the tap, 300 ms after the acknowledgement
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
  });
  it('deleting a set and logging the same values at once is a real set', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const set = store.getSnapshot().data.sessions[0]?.sets[0];
    await store.deleteSet(sessionId, set?.id ?? '');
    w.clock.now += 200;
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.sets.filter((s) => !s.deletedAt)).toHaveLength(1);
  });
});

describe('a set command that cannot be accepted', () => {
  it('on a finished workout it is refused and writes nothing', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.finishWorkout(sessionId);
    const writes = w.disk.writes;
    await expect(store.logSet(sessionId, setInput(instanceId, { reps: 9 }), 90)).rejects.toThrow(
      'Workout is not active',
    );
    expect(w.disk.writes).toBe(writes);
  });
  it('for an exercise that is not in the workout it is refused', async () => {
    const w = world();
    const store = w.open();
    const { sessionId } = await w.started(store);
    await expect(store.logSet(sessionId, setInput(w.uuid()), 90)).rejects.toThrow(
      'Exercise not found',
    );
  });
  it('with values the exercise cannot take, or a bad rest, it is refused and writes nothing', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const writes = w.disk.writes;
    expect(exercise.type).toBe('resistance');
    await expect(
      store.logSet(sessionId, setInput(instanceId, { reps: null }), 90),
    ).rejects.toThrow();
    await expect(store.logSet(sessionId, setInput(instanceId), -1)).rejects.toThrow('Invalid rest');
    await expect(store.logSet(sessionId, setInput(instanceId), 1.5)).rejects.toThrow();
    expect(w.disk.writes).toBe(writes);
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
  });
});

describe('keeping the server version', () => {
  const dead = {
    load: async () => {
      throw new Error('Network request failed');
    },
    send: async () => {
      throw new Error('Network request failed');
    },
  };
  it('puts the workout back to the revision the dropped command was written against, so the next set is not stale', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.bump(sessionId);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 9 }), 90, w.uuid());
    await store.sync();
    const [item] = store.reviewItems();
    expect(item?.status).toBe('conflict');
    const base = store.getSnapshot().operations.find((o) => o.id === item?.id)?.baseRevision;
    // Offline when the member decides: the reload after the discard cannot repair anything.
    const offline = w.open(dead);
    await offline.initialize({ awaitSync: false });
    await offline.discardLocal(item?.id ?? '');
    const session = offline.getSnapshot().data.sessions[0];
    expect(session?.sets).toHaveLength(0);
    expect(session?.revision).toBe(base);
    w.clock.now += 5000;
    await offline.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const queued = offline.getSnapshot().operations.filter((o) => o.kind === 'set.commit');
    expect(queued).toHaveLength(1);
    expect(queued[0]?.baseRevision).toBe(base);
  });
});

describe('closing', () => {
  it('twice closes the cache once and the second call waits for the first', async () => {
    const w = world();
    const store = w.open();
    await store.initialize({ awaitSync: false });
    const [first, second] = [store.close(), store.close()];
    expect(second).toBe(first);
    await Promise.all([first, second]);
  });
  it('a store opened without waiting for sync still syncs in the background', async () => {
    const w = world();
    const store = w.open();
    await store.startWorkout('Scratch');
    const back = w.open();
    await back.initialize({ awaitSync: false });
    await back.sync();
    expect(w.server.sent.length).toBeGreaterThan(0);
  });
});
