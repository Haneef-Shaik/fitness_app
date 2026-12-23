import { confirmedErased } from '@/data/erasure-signal';
import { deviceStore } from './device-store';
import { createErasurePending } from './erasure-pending';
import { firstRun, forgetAccount } from './session-actions';

const pending = createErasurePending(deviceStore);
/** The accounts a refusal is being handled for right now: a retry leaves them alone. */
const inHand = new Set<string>();

/** Deletes everything kept for an erased account. It is not marked cleared until that has worked. */
async function clearErased(userId: string): Promise<void> {
  const cleared = await forgetAccount(userId, { erased: true }).then(
    () => true,
    () => false,
  );
  if (cleared) await pending.update(userId, { cleared: true });
}

/**
 * Forgets a refused account and finds out whether it was erased (PL-11). `erased` is what the refusal itself said; when it
 * did not say, the server is asked while the account's sets are parked, and only its confirmation deletes them. It never
 * marks the member told: only the notice on screen does. The confirmation is written down before anything is cleared, and the
 * clearing runs after the parking has finished, never beside it. Fails soft: the refusal is already written, and what is
 * unfinished is taken up at the next start.
 */
export async function forgetRefused(userId: string, erased: boolean): Promise<boolean> {
  inHand.add(userId);
  try {
    const noted = pending.add(userId, erased ? { erased: true } : {});
    if (erased) {
      await noted;
      await clearErased(userId);
      return true;
    }
    const asked = noted.then(async () => {
      const gone = await confirmedErased(userId);
      // An update, not an add: an account already finished with is not put back to be told again.
      if (gone) await pending.update(userId, { erased: true });
      return gone;
    });
    await forgetAccount(userId, { erased: false }).catch(() => undefined);
    if (!(await asked)) return false;
    await clearErased(userId);
    return true;
  } finally {
    inHand.delete(userId);
  }
}

/** The erased notice for this account has been on screen. */
export const noteErasureTold = (userId: string): Promise<void> =>
  pending.update(userId, { erased: true, told: true });

/** The server answered for this account as an active one: whatever was on record about its erasure was wrong or is over. */
export const forgetErasureRecord = (userId: string): Promise<void> => pending.remove(userId);

/** An account already confirmed erased whose member has not been told. Needs no network. */
export async function untoldErasure(): Promise<string | null> {
  return (await pending.list()).find((entry) => entry.erased && !entry.told)?.id ?? null;
}

/**
 * Takes up what earlier refusals left unfinished: clears what is confirmed erased, and asks once about each account that
 * never got a confirmation. Returns one confirmed by this asking, so its member can be told. An account that is open
 * (`isOpen`) is never cleared on the record alone: the gate either admits it, which drops the record, or refuses it.
 */
export async function retryPendingErasures(
  isOpen: (userId: string) => boolean = () => false,
): Promise<string | null> {
  let gone: string | null = null;
  for (const { id, erased, cleared } of await pending.list()) {
    if (inHand.has(id)) continue;
    if (erased) {
      if (!cleared && !isOpen(id)) await clearErased(id);
      continue;
    }
    const refused = await firstRun.wasRefused(id).catch(() => null);
    if (refused === null) continue;
    // Admitted again since (the server said `home`): nothing to ask about, and nothing may be cleared.
    if (!refused) {
      await pending.remove(id);
      continue;
    }
    if (!(await confirmedErased(id))) continue;
    // A refusal found while this was being asked has the account in hand, or has already told its member.
    const now = (await pending.list()).find((entry) => entry.id === id);
    if (inHand.has(id) || !now || now.told) continue;
    await pending.update(id, { erased: true });
    await clearErased(id);
    gone = id;
  }
  return gone;
}
