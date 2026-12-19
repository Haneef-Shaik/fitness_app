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
