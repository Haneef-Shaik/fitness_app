import { deviceStore } from '@/features/auth/device-store';

// AP-6: whose downloaded records are on this phone, and whose still have to be removed. A session can end without a word about
// the account (so nothing is cleared then), the app can be killed during a sign-out, and a write can fail: this record is what
// lets the next sign-in or the next start finish the clearing (PRD 20.1.1, account switch). Every failure is soft.

const KEY = 'fitlog.offline-copies';
const ACCOUNT = /^[0-9a-f-]{36}$/i;
/** The secure store holds a short value only. */
const LIMIT = 10;

interface Kept {
  readonly holder: string | null;
  readonly owed: readonly string[];
}
const EMPTY: Kept = { holder: null, owed: [] };
const isAccount = (value: unknown): value is string =>
  typeof value === 'string' && ACCOUNT.test(value);

/** Fails when the store cannot be read, so a change never writes over a record it did not see. */
async function read(): Promise<Kept> {
  const raw = await deviceStore.getItem(KEY);
  try {
    const stored = JSON.parse(raw ?? 'null') as Partial<Kept> | null;
    return {
      holder: isAccount(stored?.holder) ? stored.holder : null,
      owed: Array.isArray(stored?.owed) ? stored.owed.filter(isAccount) : [],
    };
  } catch {
    return EMPTY;
  }
}

/** One change at a time, so two made at once are both kept. */
let queue: Promise<unknown> = Promise.resolve();
function change(next: (now: Kept) => Kept): Promise<Kept> {
  const run = queue.then(async () => {
    const value = next(await read());
    const kept = { holder: value.holder, owed: value.owed.slice(-LIMIT) };
    await deviceStore.setItem(KEY, JSON.stringify(kept)).catch(() => undefined);
    return kept;
  });
  queue = run.catch(() => undefined);
  return run.catch(() => EMPTY);
}

const without = (list: readonly string[], userId: string) => list.filter((id) => id !== userId);
const adding = (list: readonly string[], userId: string) => [...without(list, userId), userId];

/** `userId` is signed in: returns the other accounts whose downloads now have to go. */
export async function noteHolder(userId: string): Promise<readonly string[]> {
  const kept = await change(({ holder, owed }) => ({
    holder: userId,
    owed: without(holder && holder !== userId ? adding(owed, holder) : owed, userId),
  }));
  return kept.owed;
}

/** The member signed `userId` out: its downloads are owed until `settleOwed`. */
export async function noteOwed(userId: string): Promise<void> {
  await change(({ holder, owed }) => ({ holder, owed: adding(owed, userId) }));
}

export async function settleOwed(userId: string): Promise<void> {
  await change(({ holder, owed }) => ({ holder, owed: without(owed, userId) }));
}

const current = () => queue.then(read).catch(() => EMPTY);

export const owedAccounts = async (): Promise<readonly string[]> => (await current()).owed;

/** The account last signed in on this phone, however its session ended. */
export const lastHolder = async (): Promise<string | null> => (await current()).holder;
