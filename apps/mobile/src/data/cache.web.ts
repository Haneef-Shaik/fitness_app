import { emptyMemberData, type LocalCache, type MemberData } from './types';
import type { Operation } from '@fitlog/domain';
import { QUEUE_KEYS, joinQueue, unsentEntries, type QueueEntry } from './queued-work';

function request<T>(req: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Storage transaction aborted'));
  });
}

export async function openCache(ownerId: string): Promise<LocalCache> {
  const req = indexedDB.open(`fitlog-member-v1-${ownerId}`, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('data');
    req.result.createObjectStore('keys');
  };
  const db = await request(req);
  const get = async <T>(store: string, key: string) =>
    request<T | undefined>(db.transaction(store).objectStore(store).get(key));
  let key = await get<CryptoKey>('keys', 'encryption');
  if (!key) {
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
      'decrypt',
    ]);
    const tx = db.transaction('keys', 'readwrite');
    const done = complete(tx);
    tx.objectStore('keys').put(key, 'encryption');
    await done;
  }
  const encryptionKey = key;
  type Sealed = { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
  type Saved = { data: MemberData; operations: Operation[]; drafts: Record<string, unknown> };
  /** The gym queues a refusal set aside, by draft key. */
  type Queues = Record<string, QueueEntry[]>;
  async function seal(value: unknown): Promise<Sealed> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const bytes = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      encryptionKey,
      new TextEncoder().encode(JSON.stringify(value)),
    );
    return { iv, bytes };
  }
  async function unseal<T>(saved: Sealed): Promise<T> {
    const bytes = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: saved.iv },
      encryptionKey,
      saved.bytes,
    );
    return JSON.parse(new TextDecoder().decode(bytes)) as T;
  }
  async function read(): Promise<Saved | null> {
    const saved = await get<Sealed>('data', 'cache');
    return saved ? unseal<Saved>(saved) : null;
  }
  async function write(
    data: MemberData,
    operations: Operation[],
    drafts: Record<string, unknown>,
  ): Promise<void> {
    const sealed = await seal({ data, operations, drafts });
    const tx = db.transaction('data', 'readwrite');
    const done = complete(tx);
    tx.objectStore('data').put(sealed, 'cache');
    await done;
  }
  return {
    read,
    write,
    async close() {
      db.close();
    },
    async clear() {
      const tx = db.transaction('data', 'readwrite');
      const done = complete(tx);
      // The whole store: the parked operations are in it too.
      tx.objectStore('data').clear();
      await done;
    },
    async park() {
      const saved = await read();
      const operations = saved?.operations ?? [];
      const earlier = await get<Sealed>('data', 'parked');
      // A second refusal finds the cache already moved: what is parked stays, and only what is new is added to it.
      const kept = earlier ? await unseal<Operation[]>(earlier) : [];
      const known = new Set(kept.map((o) => o.id));
      const parked = [...kept, ...operations.filter((o) => !known.has(o.id))];
      const sealed = parked.length > 0 ? await seal(parked) : null;
      const earlierQueues = await get<Sealed>('data', 'parked-queues');
      const queues: Queues = earlierQueues ? await unseal<Queues>(earlierQueues) : {};
      let queued = 0;
      for (const key of QUEUE_KEYS) {
        const waiting = unsentEntries(key, saved?.drafts[key]);
        if (waiting.length === 0) continue;
        queues[key] = joinQueue(queues[key], waiting);
        queued += waiting.length;
      }
      const sealedQueues = Object.keys(queues).length > 0 ? await seal(queues) : null;
      const tx = db.transaction('data', 'readwrite');
      const done = complete(tx);
      if (sealed) tx.objectStore('data').put(sealed, 'parked');
      if (sealedQueues) tx.objectStore('data').put(sealedQueues, 'parked-queues');
      tx.objectStore('data').delete('cache');
      await done;
      return operations.length + queued;
    },
    async restoreParked() {
      const sealed = await get<Sealed>('data', 'parked');
      const sealedQueues = await get<Sealed>('data', 'parked-queues');
      if (!sealed && !sealedQueues) return 0;
      const parked = sealed ? await unseal<Operation[]>(sealed) : [];
      const queues = sealedQueues ? await unseal<Queues>(sealedQueues) : {};
      const current = await read();
      const known = new Set((current?.operations ?? []).map((o) => o.id));
      const drafts = { ...current?.drafts };
      for (const [key, entries] of Object.entries(queues))
        drafts[key] = joinQueue(entries, drafts[key]);
      await write(
        current?.data ?? emptyMemberData(),
        [...(current?.operations ?? []), ...parked.filter((o) => !known.has(o.id))],
        drafts,
      );
      const tx = db.transaction('data', 'readwrite');
      const done = complete(tx);
      tx.objectStore('data').delete('parked');
      tx.objectStore('data').delete('parked-queues');
      await done;
      return parked.length + Object.values(queues).reduce((n, entries) => n + entries.length, 0);
    },
  };
}
