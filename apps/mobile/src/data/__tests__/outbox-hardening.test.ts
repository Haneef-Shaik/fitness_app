import { createMemberStore } from '../member-store';
import { ownerBoundTransport } from '../owner-guard';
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

describe('an edit ends the tap before it', () => {
  it('editing a set and logging the first values again inside the window is a real set', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const set = store.getSnapshot().data.sessions[0]?.sets[0];
    if (!set) throw new Error('no set');
    await store.editSet(sessionId, { ...set, reps: 9 });
    w.clock.now += 200;
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.sets.filter((x) => !x.deletedAt)).toHaveLength(2);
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
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    w.server.bump(sessionId); // another device moved the workout on
    const set = store.getSnapshot().data.sessions[0]?.sets[0];
    await store.editSet(sessionId, { ...set!, reps: 9 });
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 6 }), 90, w.uuid());
    await store.sync();
    const [item] = store.reviewItems();
    expect(item?.kind).toBe('set.edit');
    expect(item?.status).toBe('conflict');
    const base = store.getSnapshot().operations.find((o) => o.id === item?.id)?.baseRevision;
    // Offline when the member decides: the reload after the discard cannot repair anything.
    const offline = w.open(dead);
    await offline.initialize({ awaitSync: false });
    await offline.discardLocal(item?.id ?? '');
    const session = offline.getSnapshot().data.sessions[0];
    expect(session?.sets).toHaveLength(1);
    expect(session?.revision).toBe(base);
    w.clock.now += 5000;
    await offline.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const queued = offline.getSnapshot().operations.filter((o) => o.status !== 'synced');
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

describe('a cache failure after a successful send', () => {
  const failing = () => {
    const w = world();
    const cache = diskCache(w.disk);
    const store = createMemberStore(profile, cache, w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => 0,
    });
    return { w, cache, store };
  };
  it('is not a send failure: no attempt is counted, the member is not shown offline, and the error is a storage error', async () => {
    const { w, cache, store } = failing();
    await store.startWorkout('Scratch');
    (cache.write as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await store.sync();
    expect(w.server.sent).toHaveLength(1);
    const [operation] = store.getSnapshot().operations;
    expect(operation?.attempts).toBe(0);
    expect(operation?.status).toBe('pending');
    expect(store.getSnapshot().offline).toBe(false);
    expect(store.getSnapshot().error).toBe('disk full');
  });
  it('does not send the operation again: the next sync only records what the server already accepted', async () => {
    const { w, cache, store } = failing();
    await store.startWorkout('Scratch');
    (cache.write as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await store.sync();
    await store.sync();
    expect(w.server.sent).toHaveLength(1);
    expect(store.getSnapshot().operations[0]?.status).toBe('synced');
    expect(store.getSnapshot().error).toBeNull();
    expect(store.getSnapshot().offline).toBe(false);
  });
  it('stops the pass, so the reload does not run over a cache that just failed', async () => {
    const { w, cache, store } = failing();
    const { sessionId } = await w.started(store);
    (cache.write as jest.Mock).mockRejectedValueOnce(new Error('disk full'));
    await store.sync();
    // Only the first operation was sent; the one behind it waits for the record of the first.
    expect(w.server.sent).toHaveLength(1);
    expect(w.server.load).not.toHaveBeenCalled();
    await store.sync();
    expect(w.server.sent).toHaveLength(2);
    expect(store.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
    expect(store.getSnapshot().data.sessions.find((s) => s.id === sessionId)).toBeDefined();
  });
  it('a real send failure still counts an attempt and shows offline', async () => {
    const { w, store } = failing();
    await store.startWorkout('Scratch');
    w.server.failNext.push({ message: 'Network request failed' });
    await store.sync();
    expect(store.getSnapshot().operations[0]?.attempts).toBe(1);
    expect(store.getSnapshot().offline).toBe(true);
  });
});

describe('a queue that asks who is signed in', () => {
  it('is refused when the transport cannot say: it fails closed, with the code that pauses a queue', async () => {
    const w = world();
    const store = createMemberStore(
      profile,
      diskCache(w.disk),
      { load: w.server.load, send: w.server.send },
      w.uuid,
    );
    await expect(store.assertSignedIn()).rejects.toMatchObject({ code: 'ACCOUNT_CHANGED' });
  });
  it('is let through when the transport confirms the owner', async () => {
    const w = world();
    const store = createMemberStore(
      profile,
      diskCache(w.disk),
      { load: w.server.load, send: w.server.send, assertOwner: async () => {} },
      w.uuid,
    );
    await expect(store.assertSignedIn()).resolves.toBeUndefined();
  });
});

describe('a cache failure around a sync is never shown as offline', () => {
  const failing = () => {
    const w = world();
    const cache = diskCache(w.disk);
    const store = createMemberStore(profile, cache, w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => 0,
    });
    return { w, cache, store, write: cache.write as jest.Mock };
  };
  it('while recording that a send failed: a storage error, nothing counted, and the next sync sends it again', async () => {
    const { w, store, write } = failing();
    await store.startWorkout('Scratch');
    w.server.failNext.push({ message: 'Network request failed' });
    write.mockRejectedValueOnce(new Error('disk full'));
    await store.sync();
    expect(store.getSnapshot().offline).toBe(false);
    expect(store.getSnapshot().error).toBe('disk full');
    expect(store.getSnapshot().operations[0]?.attempts).toBe(0);
    await store.sync();
    expect(store.getSnapshot().operations[0]?.status).toBe('synced');
    expect(store.getSnapshot().error).toBeNull();
  });
  it('while saving the server copy after a good load: a storage error, not offline', async () => {
    const { store, write } = failing();
    await store.startWorkout('Scratch');
    const fast = write.getMockImplementation() as (...args: unknown[]) => Promise<void>;
    write.mockImplementationOnce(fast); // the record that the send was accepted
    write.mockRejectedValueOnce(new Error('disk full')); // the merge of the server copy
    await store.sync();
    expect(store.getSnapshot().offline).toBe(false);
    expect(store.getSnapshot().error).toBe('disk full');
    expect(store.getSnapshot().operations[0]?.status).toBe('synced');
  });
});

describe('the account changes while the server copy loads', () => {
  it('pauses the sync and keeps the queue: not offline, nothing dropped, nothing merged', async () => {
    const w = world();
    let user: string | null = profile.id;
    const transport = ownerBoundTransport(profile.id, {
      userId: async () => user,
      load: async () => {
        user = 'another-user';
        return w.server.load();
      },
      send: w.server.send,
    });
    const store = w.open(transport);
    await store.startWorkout('Scratch');
    user = profile.id;
    // The send passes (the owner is signed in); the reload then finds a different account signed in.
    await store.sync();
    const snapshot = store.getSnapshot();
    expect(snapshot.authPaused).toBe(true);
    expect(snapshot.offline).toBe(false);
    expect(snapshot.operations).toHaveLength(1);
    expect(snapshot.data.sessions).toHaveLength(1);
  });
});

describe('a set logged in a workout in the middle of the list', () => {
  it('keeps the workout where it is, so the rows behind it keep their place', async () => {
    const w = world();
    const store = w.open();
    const first = await w.started(store);
    await store.logSet(first.sessionId, setInput(first.instanceId), 90, w.uuid());
    await store.finishWorkout(first.sessionId);
    const second = await w.started(store);
    const order = () => store.getSnapshot().data.sessions.map((s) => s.id);
    expect(order()).toEqual([first.sessionId, second.sessionId]);
    const set = store.getSnapshot().data.sessions[0]?.sets[0];
    if (!set) throw new Error('no set');
    await store.editSet(first.sessionId, { ...set, reps: 10 });
    expect(order()).toEqual([first.sessionId, second.sessionId]);
  });
});
