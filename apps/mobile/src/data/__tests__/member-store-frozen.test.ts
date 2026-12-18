import { createMemberStore } from '../member-store';
import type { LocalCache } from '../types';
import { diskCache, profile, setInput, world } from './outbox-world';

/**
 * Pins the contract three speed-ups in the durable commit path rely on (MB-3.fast): the store replaces arrays and entities,
 * it never edits them in place. The row index skips a list that is the same array as last time, the session check skips a
 * set or exercise it already checked, and the row text cache reuses an entity's text. A store that edited a value after
 * handing it to the cache would be silently wrong in all three. Everything the store hands to `cache.write` is deep-frozen
 * here, so the first in-place edit anywhere in a full workout throws instead.
 */
function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value as object)) deepFreeze(inner);
  }
  return value;
}

describe('the store never edits what it has handed to the cache', () => {
  it('runs a whole workout, its corrections and a sync over frozen snapshots', async () => {
    const w = world();
    const inner = diskCache(w.disk);
    const frozen: LocalCache = {
      ...inner,
      write: (data, operations, drafts) =>
        inner.write(deepFreeze(data), deepFreeze(operations), deepFreeze(drafts)),
    };
    const store = createMemberStore(profile, frozen, w.server, w.uuid, {
      now: () => w.clock.now,
      random: () => 0,
    });
    await store.initialize();
    const { sessionId, instanceId } = await w.started(store);
    for (const reps of [8, 9, 10]) {
      w.clock.now += 2000;
      await store.logSet(sessionId, setInput(instanceId, { reps }), 90, w.uuid());
    }
    const [first, second] = store.getSnapshot().data.sessions[0]?.sets ?? [];
    if (!first || !second) throw new Error('the sets were not logged');
    await store.editSet(sessionId, { ...first, reps: 12, revision: first.revision + 1 });
    expect(store.getSnapshot().data.sessions[0]?.sets[0]?.reps).toBe(12);
    await store.adjustRest(sessionId, 60);
    await store.saveDraft('note', { text: 'a' });
    await store.mutateDraft('note', (current) => ({ ...(current as object), text: 'b' }));
    await store.finishWorkout(sessionId);
    await store.sync();
    // After the sync: the fake server does not model the undo window of set.restore, so these two stay local.
    await store.deleteSet(sessionId, second.id);
    await store.deleteSet(sessionId, second.id, true);
    await store.deleteWorkout(sessionId);
    await store.deleteWorkout(sessionId, true);
    const sets = store.getSnapshot().data.sessions[0]?.sets ?? [];
    expect(sets.filter((s) => !s.deletedAt)).toHaveLength(3);
    expect(w.disk.saved?.drafts.note).toEqual({ text: 'b' });
    await store.close();
  });
});
