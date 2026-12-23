import type { KeyValueStore } from '@/data/onboarding';

/**
 * The refused accounts whose erasure the server has not yet confirmed to this phone (PL-11). After a refusal the sign-in is
 * gone, so this list is what lets a later start ask again. One key, because the store cannot list keys. Every failure is
 * soft: losing the list only means a parked account's sets stay parked.
 */
const KEY = 'fitlog.erasure-pending';
/** The newest entries are kept; the secure store holds a short value only. */
const LIMIT = 20;
const ACCOUNT = /^[0-9a-f-]{36}$/i;

export function createErasurePending(store: KeyValueStore) {
  /** Writes run one after another, so two never overwrite each other. */
  let queue: Promise<void> = Promise.resolve();

  async function list(): Promise<string[]> {
    try {
      const kept: unknown = JSON.parse((await store.getItem(KEY)) ?? '[]');
      return Array.isArray(kept)
        ? kept.filter((id): id is string => typeof id === 'string' && ACCOUNT.test(id))
        : [];
    } catch {
      return [];
    }
  }

  function change(next: (ids: string[]) => string[]): Promise<void> {
    queue = queue
      .then(async () => {
        const ids = next(await list()).slice(-LIMIT);
        await (ids.length ? store.setItem(KEY, JSON.stringify(ids)) : store.removeItem(KEY));
      })
      .catch(() => undefined);
    return queue;
  }

  return {
    list,
    add: (userId: string) => change((ids) => [...ids.filter((id) => id !== userId), userId]),
    remove: (userId: string) => change((ids) => ids.filter((id) => id !== userId)),
  };
}
