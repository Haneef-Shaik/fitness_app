import { createMemberStore } from '../member-store';
import { diskCache, exercise, profile, setInput, world } from './outbox-world';
import type { LocalCache } from '../types';

/**
 * The order of things around a durable commit (MB-3.fast, AC14). `logSet` resolves, and listeners (the logger's screen, the
 * sync centre) are told, only after the cache acknowledged the write; listeners are told in the order they subscribed, and
 * commits are told in the order they were made. The harness's figure is the time to that acknowledgement, so a shortcut that
 * told listeners earlier (or resolved earlier) would flatter the number and break the guarantee.
 */
const commitOps = (store: { getSnapshot: () => { operations: { kind: string }[] } }) =>
  store.getSnapshot().operations.filter((o) => o.kind === 'set.commit').length;

describe('what happens, in order, around a durable commit', () => {
  it('writes to the cache first, then tells every listener, then resolves logSet', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const events: string[] = [];
    const cache = diskCache(w.disk);
    const write = cache.write;
    const watched = createMemberStore(
      profile,
      {
        ...cache,
        write: jest.fn(async (...args: Parameters<LocalCache['write']>) => {
          events.push('cache write started');
          await write(...args);
          events.push('cache write acknowledged');
        }),
      },
      w.server,
      w.uuid,
      { now: () => w.clock.now, random: () => 0 },
    );
    await watched.initialize();
    events.length = 0;
    const unsubscribe = watched.subscribe(() => events.push('listener'));
    const done = watched
      .logSet(sessionId, setInput(instanceId), 90, w.uuid())
      .then(() => events.push('logSet resolved'));
    await done;
    unsubscribe();
    expect(events).toEqual([
      'cache write started',
      'cache write acknowledged',
      'listener',
      'logSet resolved',
    ]);
    void store;
  });

  it('a listener that runs sees the commit already on disk and already in the snapshot', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const seen: { onDisk: number; inSnapshot: number }[] = [];
    store.subscribe(() =>
      seen.push({
        onDisk: w.disk.saved?.operations.filter((o) => o.kind === 'set.commit').length ?? 0,
        inSnapshot: commitOps(store),
      }),
    );
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(seen.at(-1)).toEqual({ onDisk: 1, inSnapshot: 1 });
    expect(seen.every((s) => s.onDisk === s.inSnapshot)).toBe(true);
  });

  it('tells listeners in the order they subscribed, and not again after one unsubscribes', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const calls: string[] = [];
    store.subscribe(() => calls.push('first'));
    const dropSecond = store.subscribe(() => calls.push('second'));
    store.subscribe(() => calls.push('third'));
    await store.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(calls).toEqual(['first', 'second', 'third']);
    dropSecond();
    calls.length = 0;
    w.clock.now += 5000;
    await store.logSet(sessionId, setInput(instanceId, { reps: 9 }), 90, w.uuid());
    expect(calls).toEqual(['first', 'third']);
  });

  it('commits made together are written, told and resolved in the order they were made, each seeing its own count', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const told: number[] = [];
    store.subscribe(() => told.push(commitOps(store)));
    const resolved: number[] = [];
    await Promise.all(
      [10, 11, 12].map((reps, n) =>
        store
          .logSet(sessionId, setInput(instanceId, { reps }), 90, w.uuid())
          .then(() => resolved.push(n)),
      ),
    );
    expect(told).toEqual([1, 2, 3]);
    expect(resolved).toEqual([0, 1, 2]);
    expect(w.disk.saved?.data.sessions[0]?.sets.map((s) => s.reps)).toEqual([10, 11, 12]);
  });

  it('a write that fails tells nobody, changes nothing the member sees, and rejects the commit', async () => {
    const w = world();
    const store = w.open();
    const { sessionId, instanceId } = await w.started(store);
    const cache = diskCache(w.disk);
    let failing = false;
    const flaky = createMemberStore(
      profile,
      {
        ...cache,
        write: jest.fn(async (...args: Parameters<LocalCache['write']>) => {
          if (failing) throw new Error('disk full');
          await cache.write(...args);
        }),
      },
      w.server,
      w.uuid,
      { now: () => w.clock.now, random: () => 0 },
    );
    await flaky.initialize();
    const told = jest.fn();
    flaky.subscribe(told);
    failing = true;
    await expect(flaky.logSet(sessionId, setInput(instanceId), 90, w.uuid())).rejects.toThrow(
      'disk full',
    );
    expect(told).not.toHaveBeenCalled();
    expect(commitOps(flaky)).toBe(0);
    expect(w.disk.saved?.operations.some((o) => o.kind === 'set.commit')).toBe(false);
    failing = false;
    w.clock.now += 5000;
    await flaky.logSet(sessionId, setInput(instanceId), 90, w.uuid());
    expect(told).toHaveBeenCalledTimes(1);
    void exercise;
    void store;
  });
});
