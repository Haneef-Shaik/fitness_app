import { OPERATION_REUSED_MESSAGE } from '@fitlog/domain';
import { createMemberStore } from '../member-store';
import { exercise, profile, setInput, world } from './outbox-world';

/**
 * MB-3 fault tests (AC14, AC29 member part, AC32 member part; PRD 7.2, 20.2, 20.3).
 * The disk below outlives every store built over it, so "open()" after a write is a relaunch after a kill: nothing is closed
 * or flushed in between, and only what the cache acknowledged is there.
 */
describe('a double tap makes one set', () => {
  it('two taps in the same instant, each with its own mutation id, make one set and one operation', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await Promise.all([
      store.logSet(sessionId, setInput(instanceId), 90, w.uuid()),
      store.logSet(sessionId, setInput(instanceId), 90, w.uuid()),
    ]);
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
    expect(store.getSnapshot().operations.filter((o) => o.kind === 'set.commit')).toHaveLength(1);
  });
  it('a second tap that arrives after the first was acknowledged, inside the window, is still the same tap', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 400;
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
  });
  it('the same values after the window are a real second set, and other values are never held back', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 1000;
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.logSet(sessionId, setInput(instanceId, { reps: 9 }), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(3);
  });
  it('a retried command with the same mutation id is acknowledged once, even long after', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const mutation = w.uuid();
    await store.logSet(sessionId, setInput(instanceId), 90, mutation);
    w.clock.now += 60_000;
    await store.logSet(sessionId, setInput(instanceId), 90, mutation);
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
  });
  it('a double tap does not restart the rest timer', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const first = store.getSnapshot().data.sessions[0]?.restDeadline;
    w.clock.now += 300;
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(first);
  });
});

describe('a kill right after local feedback', () => {
  it('leaves the set, its queued operation and the rest deadline there on relaunch, and sends nothing until sync', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    // The kill: no close(), no sync. Whatever the cache acknowledged is all there is.
    const back = w.open({
      load: async () => {
        throw new Error('Offline');
      },
      send: async () => {
        throw new Error('Offline');
      },
    });
    await back.initialize();
    const session = back.getSnapshot().data.sessions[0];
    expect(session?.sets).toHaveLength(1);
    expect(session?.restDeadline).not.toBeNull();
    expect(back.getSnapshot().operations.map((o) => [o.kind, o.status])).toEqual([
      ['session.create', 'pending'],
      ['session.update', 'pending'],
      ['set.commit', 'pending'],
    ]);
  });
  it('a failed durable write is not acknowledged, and a relaunch does not find the set', async () => {
    const w = world();
    const failing = w.open();
    const { sessionId, instanceId } = await w.started(failing);
    const failure = new Error('Storage full');
    const write = w.disk.saved; // snapshot of what is durable now
    const cache = {
      read: async () => (write ? structuredClone(write) : null),
      write: async () => {
        throw failure;
      },
      close: async () => {},
      park: async () => 0,
      restoreParked: async () => 0,
      clear: async () => {},
    };
    const broken = createMemberStore(profile, cache, w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => 0,
    });
    await broken.initialize();
    await expect(broken.logSet(sessionId, setInput(instanceId), 90, w.uuid())).rejects.toThrow(
      'Storage full',
    );
    expect(broken.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
    const back = w.open();
    await back.initialize();
    expect(back.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
  });
  it('the queued set is sent once after the relaunch and marked synced', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    const back = w.open();
    await back.initialize();
    expect(w.server.sent.map((o) => o.kind)).toEqual([
      'session.create',
      'session.update',
      'set.commit',
    ]);
    expect(w.server.setRows.size).toBe(1);
    expect(back.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
  });
});

describe('a replay returns the original outcome', () => {
  it('a response lost after the server applied the set: the resend ends with one set and a synced operation', async () => {
    const w = world();
    const store = w.open({
      ...w.server,
      send: jest.fn(async () => {
        throw new Error('Network request failed');
      }),
      load: async () => {
        throw new Error('Offline');
      },
    });
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    // The server applies session.create, session.update and set.commit but the answers never arrive.
    for (const op of store.getSnapshot().operations) await w.server.send(op).catch(() => {});
    expect(w.server.setRows.size).toBe(1);
    const back = w.open();
    await back.initialize();
    // Resent after a relaunch: the stored outcome comes back, nothing is applied twice.
    expect(w.server.setRows.size).toBe(1);
    expect(w.server.applied).toHaveLength(3);
    expect(back.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
  });
  it('the response is lost on the first try and arrives on the second: still one applied operation', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.failNext.push({ afterApplying: true, message: 'Network request failed' });
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('pending');
    expect(w.server.setRows.size).toBe(1);
    w.clock.now += 10 * 60_000;
    await store.sync();
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('synced');
    expect(w.server.setRows.size).toBe(1);
    expect(
      w.server.applied.filter((id) => id === store.getSnapshot().operations.at(-1)?.id),
    ).toHaveLength(1);
  });
});

describe('conflicts go to review and are never dropped', () => {
  it('changed input under a used operation id is a conflict that keeps the local set', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.server.failNext.push({ code: '22023', message: OPERATION_REUSED_MESSAGE });
    await store.sync();
    const op = store.getSnapshot().operations.at(-1);
    expect(op?.status).toBe('conflict');
    expect(op?.error).toContain('reused');
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(1);
    expect(store.getSnapshot().data.sessions[0]?.syncState).toBe('conflict');
    expect(store.reviewItems().map((r) => r.id)).toEqual([op?.id]);
  });
  it('a new set merges into a workout another device moved on: no conflict, the set reaches the server (PRD 20.3)', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.bump(sessionId); // another device moved the session on
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('synced');
    expect(store.reviewItems()).toEqual([]);
    expect(w.server.setRows.size).toBe(1);
  });
  it('a stale revision on a finish is a conflict, and the server copy does not overwrite the local state', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    w.server.bump(sessionId); // another device moved the session on
    await store.finishWorkout(sessionId);
    await store.sync();
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('conflict');
    expect(store.getSnapshot().data.sessions[0]?.status).toBe('completed');
    expect(store.getSnapshot().data.sessions[0]?.syncState).toBe('conflict');
    expect(w.server.sessions.get(sessionId)?.status).toBe('in_progress');
  });
  it('work behind a conflicted operation waits for its review', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.failNext.push({ code: '40001', message: 'Workout changed; review conflict' });
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    w.clock.now += 1000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 5 }), 90, w.uuid());
    await store.saveDraft('note', 'unrelated');
    const sent = w.server.sent.length;
    await store.sync();
    expect(w.server.sent.length).toBe(sent);
    expect(
      store
        .getSnapshot()
        .operations.map((o) => o.status)
        .slice(-2),
    ).toEqual(['conflict', 'pending']);
  });
  it('keep server removes the conflicted operation and what depends on it, then the server copy wins', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.failNext.push({ code: '40001', message: 'Workout changed; review conflict' });
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    const conflicted = store.getSnapshot().operations.at(-1)!;
    w.clock.now += 1000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 5 }), 90, w.uuid());
    await store.discardLocal(conflicted.id);
    expect(store.getSnapshot().operations.filter((o) => o.status !== 'synced')).toHaveLength(0);
    expect(store.reviewItems()).toHaveLength(0);
    expect(store.getSnapshot().data.sessions[0]?.sets).toHaveLength(0);
    expect(store.getSnapshot().data.sessions[0]?.syncState).toBe('synced');
  });
  it('retry puts a reviewed operation back in the queue and it is sent again', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.failNext.push({ code: '40001', message: 'Another workout is active' });
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    const conflicted = store.getSnapshot().operations.at(-1)!;
    await store.retryOperation(conflicted.id);
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('synced');
  });
  it('a permanently invalid operation needs attention and is not retried', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    await store.sync();
    w.server.failNext.push({ code: '22023', message: 'Required set values missing' });
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    const sent = w.server.sent.length;
    w.clock.now += 3600_000;
    await store.sync();
    expect(w.server.sent.length).toBe(sent);
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('rejected');
    expect(store.reviewItems()).toHaveLength(1);
  });
});

describe('sync pauses and backs off instead of dropping work', () => {
  it('an expired session pauses sync, keeps every operation pending and does not count an attempt', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    w.server.failNext.push({ code: 'PGRST301', message: 'JWT expired', status: 401 });
    await store.sync();
    expect(store.getSnapshot().authPaused).toBe(true);
    expect(
      store.getSnapshot().operations.every((o) => o.status === 'pending' && o.attempts === 0),
    ).toBe(true);
    expect(w.server.sent).toHaveLength(1);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    await store.sync();
    expect(store.getSnapshot().operations.at(-1)?.status).toBe('synced');
    expect(store.getSnapshot().authPaused).toBe(false);
  });
  it('a transient failure waits 2 s, then longer, before the same operation is sent again', async () => {
    const w = world();
    const store = w.open();
    await store.startWorkout('Scratch');
    w.server.failNext.push(
      { message: 'Network request failed' },
      { message: 'Network request failed' },
    );
    await store.sync();
    expect(w.server.sent).toHaveLength(1);
    expect(store.getSnapshot().operations[0]?.attempts).toBe(1);
    await store.sync({ respectBackoff: true });
    expect(w.server.sent).toHaveLength(1); // still inside the delay
    w.clock.now += 1000; // the first wait is 2 s with jitter, and random() = 0 gives half of it
    await store.sync({ respectBackoff: true });
    expect(w.server.sent).toHaveLength(2);
    expect(store.getSnapshot().operations[0]?.attempts).toBe(2);
    w.clock.now += 1000; // the second wait is 4 s with jitter, half of it at random() = 0
    await store.sync({ respectBackoff: true });
    expect(w.server.sent).toHaveLength(2);
    w.clock.now += 1000;
    await store.sync({ respectBackoff: true });
    expect(w.server.sent).toHaveLength(3);
    expect(store.getSnapshot().operations[0]?.status).toBe('synced');
  });
  it('a member asking for a sync (Sync now, back in the app) is not held back by the backoff', async () => {
    const w = world();
    const store = w.open();
    await store.startWorkout('Scratch');
    w.server.failNext.push({ message: 'Network request failed' });
    await store.sync();
    expect(w.server.sent).toHaveLength(1);
    await store.sync({ respectBackoff: true }); // the timer: inside the wait, nothing is sent
    expect(w.server.sent).toHaveLength(1);
    await store.sync(); // the member asked: sent at once
    expect(w.server.sent).toHaveLength(2);
    expect(store.getSnapshot().operations[0]?.status).toBe('synced');
  });
  it('Sync now during a sync that kept the backoff still sends, once that one ends (SC-1.perf)', async () => {
    const w = world();
    const store = w.open();
    await store.startWorkout('Scratch');
    w.server.failNext.push({ message: 'Network request failed' });
    await store.sync();
    expect(w.server.sent).toHaveLength(1);
    const automatic = store.sync({ respectBackoff: true }); // what a press starts: in flight, inside the wait
    const asked = store.sync(); // the member taps Sync now meanwhile
    await Promise.all([automatic, asked]);
    expect(w.server.sent).toHaveLength(2);
    expect(store.getSnapshot().operations[0]?.status).toBe('synced');
  });
});

describe('logging works with the backend down (AC32 member part)', () => {
  const down = () => ({
    load: jest.fn(async () => {
      throw new Error('Network request failed');
    }),
    send: jest.fn(async () => {
      throw new Error('Network request failed');
    }),
  });
  it('start, log and finish all succeed locally, say offline, and survive a relaunch', async () => {
    const w = world();
    const dead = down();
    const store = w.open(dead);
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 6 }), 90, w.uuid());
    await store.finishWorkout(sessionId);
    await store.sync();
    expect(store.getSnapshot().offline).toBe(true);
    const session = store.getSnapshot().data.sessions[0];
    expect(session?.status).toBe('completed');
    expect(session?.sets).toHaveLength(2);
    const back = w.open(dead);
    await back.initialize();
    expect(back.getSnapshot().data.sessions[0]?.sets).toHaveLength(2);
    expect(back.getSnapshot().data.sessions[0]?.status).toBe('completed');
    expect(back.getSnapshot().operations.filter((o) => o.status === 'pending')).toHaveLength(5);
  });
  it('when the backend returns everything is sent in order, once each, and the queue empties', async () => {
    const w = world();
    const store = w.open(down());
    const { sessionId, instanceId } = await w.started(store);
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 6 }), 90, w.uuid());
    await store.finishWorkout(sessionId);
    const back = w.open();
    await back.initialize();
    expect(w.server.sent.map((o) => o.kind)).toEqual([
      'session.create',
      'session.update',
      'set.commit',
      'set.commit',
      'session.finish',
    ]);
    expect(new Set(w.server.sent.map((o) => o.id)).size).toBe(5);
    expect(w.server.setRows.size).toBe(2);
    expect(back.getSnapshot().operations.every((o) => o.status === 'synced')).toBe(true);
    expect(back.getSnapshot().offline).toBe(false);
  });
  it('a load that fails does not erase local sessions that are not synced yet', async () => {
    const w = world();
    const store = w.open(down());
    await w.started(store);
    await store.sync();
    expect(store.getSnapshot().data.sessions).toHaveLength(1);
  });
});

describe('supersets in the store', () => {
  it('suggests the next exercise and rests only after the round', async () => {
    const w = world();
    const store = w.open();
    const sessionId = await store.startWorkout('Arms');
    const [a, b] = [w.uuid(), w.uuid()];
    const prescription = (restSeconds: number) => ({
      id: w.uuid(),
      exercise,
      sets: 2,
      repsMin: 5,
      repsMax: 8,
      loadKg: null,
      durationSeconds: null,
      distanceMetres: null,
      restSeconds,
      supersetId: '00000000-0000-4000-8000-0000000000aa',
    });
    await store.updateWorkout(sessionId, (s) => ({
      ...s,
      instances: [
        { id: a, exercise, prescription: prescription(90), skipped: false },
        { id: b, exercise, prescription: prescription(120), skipped: false },
      ],
    }));
    // Warm-ups are on top of the plan: with two of them, both exercises still get their two sets.
    for (let n = 0; n < 2; n += 1) {
      await store.logSet(sessionId, setInput(a, { type: 'warmup' }), 90, w.uuid());
      w.clock.now += 2000;
    }
    await store.logSet(sessionId, setInput(a), 90, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBeNull();
    expect(store.nextInstance(sessionId, a)).toBe(b);
    w.clock.now += 2000;
    await store.logSet(sessionId, setInput(b), 120, w.uuid());
    expect(store.getSnapshot().data.sessions[0]?.restDeadline).toBe(
      new Date(w.clock.now + 120_000).toISOString(),
    );
    expect(store.nextInstance(sessionId, b)).toBe(a);
  });
});
