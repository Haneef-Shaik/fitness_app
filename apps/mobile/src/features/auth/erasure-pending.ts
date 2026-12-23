import type { KeyValueStore } from '@/data/onboarding';

/**
 * The refused accounts whose erasure this phone has not finished with (PL-11). After a refusal the sign-in is gone, so this
 * record is what lets a later start ask again, finish clearing, or tell the member. An account leaves it only once it is
 * both cleared and told (or is admitted again). One key, because the store cannot list keys. Every failure is soft: losing
 * the record only means a parked account's sets stay parked, or a notice is not shown.
 */
const KEY = 'fitlog.erasure-pending';
/** The newest entries are kept: the secure store holds a short value only, hence the one-letter fields. */
const LIMIT = 20;
const ACCOUNT = /^[0-9a-f-]{36}$/i;

export interface PendingErasure {
  readonly id: string;
  /** The server has confirmed the erasure: there is nothing left to ask. */
  readonly erased: boolean;
  /** Everything this phone kept for the account is deleted. */
  readonly cleared: boolean;
  /** The erased notice has been on screen. */
  readonly told: boolean;
}
export type ErasureFlags = Partial<Omit<PendingErasure, 'id'>>;

interface Stored {
  readonly i: string;
  readonly e?: 1;
  readonly c?: 1;
  readonly t?: 1;
}

const isStored = (value: unknown): value is Stored => {
  const id = (value as { i?: unknown } | null)?.i;
  return typeof id === 'string' && ACCOUNT.test(id);
};
const decode = ({ i, e, c, t }: Stored): PendingErasure => ({
  id: i,
  erased: e === 1,
  cleared: c === 1,
  told: t === 1,
});
const encode = ({ id, erased, cleared, told }: PendingErasure): Stored => ({
  i: id,
  ...(erased ? { e: 1 } : {}),
  ...(cleared ? { c: 1 } : {}),
  ...(told ? { t: 1 } : {}),
});
/** What is known only grows: a flag once set stays. */
const merged = (entry: PendingErasure, flags: ErasureFlags): PendingErasure => ({
  id: entry.id,
  erased: entry.erased || flags.erased === true,
  cleared: entry.cleared || flags.cleared === true,
  told: entry.told || flags.told === true,
});

export function createErasurePending(store: KeyValueStore) {
  /** Writes run one after another, so two never overwrite each other. */
  let queue: Promise<void> = Promise.resolve();

  /** Throws when the store cannot be read; a value that cannot be understood reads as empty. */
  async function read(): Promise<PendingErasure[]> {
    const text = (await store.getItem(KEY)) ?? '[]';
    try {
      const kept: unknown = JSON.parse(text);
      return Array.isArray(kept) ? kept.filter(isStored).map(decode) : [];
    } catch {
      return [];
    }
  }
  const list = (): Promise<PendingErasure[]> => read().catch(() => []);

  function change(next: (entries: PendingErasure[]) => PendingErasure[]): Promise<void> {
    queue = queue
      .then(async () => {
        // A read that fails writes nothing: writing from an empty list would drop every account on the record.
        const entries = next(await read())
          .filter((entry) => !(entry.cleared && entry.told))
          .slice(-LIMIT);
        await (entries.length
          ? store.setItem(KEY, JSON.stringify(entries.map(encode)))
          : store.removeItem(KEY));
      })
      .catch(() => undefined);
    return queue;
  }

  return {
    list,
    /** Records a refused account, keeping what is already known of it, as the newest entry. */
    add: (userId: string, flags: ErasureFlags = {}) =>
      change((entries) => {
        const known = entries.find((entry) => entry.id === userId) ?? {
          id: userId,
          erased: false,
          cleared: false,
          told: false,
        };
        return [...entries.filter((entry) => entry.id !== userId), merged(known, flags)];
      }),
    /** Adds to what is known of an account that is on the record; never puts one there. */
    update: (userId: string, flags: ErasureFlags) =>
      change((entries) =>
        entries.map((entry) => (entry.id === userId ? merged(entry, flags) : entry)),
      ),
    remove: (userId: string) => change((entries) => entries.filter((entry) => entry.id !== userId)),
  };
}
