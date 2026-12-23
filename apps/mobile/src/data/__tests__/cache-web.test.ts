import { webcrypto } from 'node:crypto';
import type { Operation } from '@fitlog/domain';
import { openCache } from '../cache.web';
import { emptyMemberData } from '../types';

/**
 * QA-3 (D17): the web cache parks and restores unsent operations the way the native one does. IndexedDB is a small in-memory
 * stand-in with the calls the cache uses (open, transaction, get, put, delete, clear), and the encryption is Node's WebCrypto.
 */
type Store = Map<string, unknown>;
const databases = new Map<string, Map<string, Store>>();

function fakeIndexedDb() {
  return {
    open(name: string) {
      const req: Record<string, unknown> = {};
      queueMicrotask(() => {
        let stores = databases.get(name);
        const created = !stores;
        stores ??= new Map<string, Store>();
        databases.set(name, stores);
        const db = {
          createObjectStore: (store: string) => void stores.set(store, new Map()),
          close: () => {},
          transaction(store: string) {
            const data = stores.get(store)!;
            const tx: Record<string, unknown> = {
              objectStore: () => ({
                get: (key: string) => answer(data.get(key)),
                put: (value: unknown, key: string) => void data.set(key, value),
                delete: (key: string) => void data.delete(key),
                clear: () => data.clear(),
              }),
            };
            queueMicrotask(() => queueMicrotask(() => (tx.oncomplete as () => void)?.()));
            return tx;
          },
        };
        req.result = db;
        if (created) (req.onupgradeneeded as () => void)?.();
        (req.onsuccess as () => void)?.();
      });
      return req;
    },
  };
}
function answer(value: unknown) {
  const req: Record<string, unknown> = { result: value };
  queueMicrotask(() => (req.onsuccess as () => void)?.());
  return req;
}

const OWNER = '00000000-0000-4000-8000-000000000001';
const op = (id: string): Operation =>
  ({
    id,
    kind: 'set.commit',
    entityId: id,
    payload: {},
    status: 'pending',
  }) as unknown as Operation;

beforeEach(() => {
  databases.clear();
  Object.defineProperty(globalThis, 'indexedDB', { value: fakeIndexedDb(), configurable: true });
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
});

const withOperations = async (ids: string[]) => {
  const cache = await openCache(OWNER);
  await cache.write(emptyMemberData(), ids.map(op), {});
  return cache;
};
const ids = async (cache: Awaited<ReturnType<typeof openCache>>) =>
  ((await cache.read())?.operations ?? []).map((o) => o.id).sort();

describe('web cache: parking unsent operations (D17)', () => {
  it('parks the unsent operations, empties the cache and restores them once', async () => {
    const cache = await withOperations(['a', 'b']);
    expect(await cache.park()).toBe(2);
    expect(await cache.read()).toBeNull();
    expect(await cache.restoreParked()).toBe(2);
    expect(await ids(cache)).toEqual(['a', 'b']);
    expect(await cache.restoreParked()).toBe(0);
    expect(await ids(cache)).toEqual(['a', 'b']);
  });

  it('a second refusal, with the cache already empty, keeps what was parked', async () => {
    const cache = await withOperations(['a', 'b']);
    await cache.park();
    expect(await cache.park()).toBe(0);
    expect(await cache.restoreParked()).toBe(2);
    expect(await ids(cache)).toEqual(['a', 'b']);
  });

  it('a later refusal adds its new operations to the parked ones, each once', async () => {
    const cache = await withOperations(['a']);
    await cache.park();
    await cache.write(emptyMemberData(), [op('a'), op('c')], {});
    await cache.park();
    expect(await cache.restoreParked()).toBe(2);
    expect(await ids(cache)).toEqual(['a', 'c']);
  });

  it('restoring does not duplicate an operation the cache already holds', async () => {
    const cache = await withOperations(['a']);
    await cache.park();
    await cache.write(emptyMemberData(), [op('a'), op('b')], {});
    await cache.restoreParked();
    expect(await ids(cache)).toEqual(['a', 'b']);
  });

  it('parking with nothing to park and nothing parked leaves nothing to restore', async () => {
    const cache = await openCache(OWNER);
    expect(await cache.park()).toBe(0);
    expect(await cache.restoreParked()).toBe(0);
  });

  it('clear removes the parked operations too (erasure)', async () => {
    const cache = await withOperations(['a']);
    await cache.park();
    await cache.clear();
    expect(await cache.restoreParked()).toBe(0);
    expect(await cache.read()).toBeNull();
  });
});

// AP-6: the queued gym work is unsent work too (the native cache's tests say why).
describe('web cache: parking unsent gym work (D17)', () => {
  const entry = (id: string, status: string) => ({ id, status });
  const drafts = {
    'gym-outbox:v1': [entry('p1', 'pending'), entry('p2', 'confirmed')],
    'gym-checkin:v1': [entry('c1', 'needs_attention'), entry('c2', 'synced')],
    'gym-roster:v1:g': { rows: [] },
  };
  const waiting = {
    'gym-outbox:v1': [entry('p1', 'pending')],
    'gym-checkin:v1': [entry('c1', 'needs_attention')],
  };
  const filled = async () => {
    const cache = await openCache(OWNER);
    await cache.write(emptyMemberData(), [], drafts);
    return cache;
  };

  it('parks what was not sent and restores it once, a second refusal in between included', async () => {
    const cache = await filled();
    expect(await cache.park()).toBe(2);
    expect(await cache.read()).toBeNull();
    await cache.park();
    expect(await cache.restoreParked()).toBe(2);
    expect((await cache.read())?.drafts).toEqual(waiting);
    expect(await cache.restoreParked()).toBe(0);
  });

  it('a later refusal adds what is newly queued to what an earlier one parked, each entry once', async () => {
    const cache = await filled();
    await cache.park();
    await cache.write(emptyMemberData(), [], { 'gym-outbox:v1': [entry('p3', 'pending')] });
    await cache.park();
    await cache.restoreParked();
    expect((await cache.read())?.drafts['gym-outbox:v1']).toEqual([
      entry('p1', 'pending'),
      entry('p3', 'pending'),
    ]);
  });

  it('restoring joins a queue that is already there, each entry once', async () => {
    const cache = await filled();
    await cache.park();
    await cache.write(emptyMemberData(), [], {
      'gym-outbox:v1': [entry('p1', 'rejected'), entry('p3', 'pending')],
    });
    await cache.restoreParked();
    expect((await cache.read())?.drafts['gym-outbox:v1']).toEqual([
      entry('p1', 'rejected'),
      entry('p3', 'pending'),
    ]);
  });

  it("another account never reads or restores the first account's parked gym work", async () => {
    await (await filled()).park();
    const second = await openCache('00000000-0000-4000-8000-0000000000bb');
    expect(await second.restoreParked()).toBe(0);
    expect(await second.read()).toBeNull();
  });

  it('clear removes the parked gym work too (erasure)', async () => {
    const cache = await filled();
    await cache.park();
    await cache.clear();
    expect(await cache.restoreParked()).toBe(0);
    expect(await cache.read()).toBeNull();
  });
});
