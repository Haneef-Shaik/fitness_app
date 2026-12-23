import { confirmedErased } from '@/data/erasure-signal';
import { deviceStore } from './device-store';
import { createErasurePending } from './erasure-pending';
import { firstRun, forgetAccount } from './session-actions';

const pending = createErasurePending(deviceStore);
/** The accounts a refusal is being handled for right now: a retry leaves them alone. */
const inHand = new Set<string>();

/** Deletes everything kept for an erased account. It stays on the pending list until that has worked. */
async function clearErased(userId: string): Promise<void> {
  const cleared = await forgetAccount(userId, { erased: true }).then(
    () => true,
    () => false,
  );
  if (cleared) await pending.remove(userId);
}

/**
 * Forgets a refused account and finds out whether it was erased (PL-11). `erased` is what the refusal itself said; when it
 * did not say, the server is asked while the account's sets are parked, and only its confirmation deletes them. The clearing
 * runs after the parking has finished, never beside it. Fails soft: the refusal is already written, and an account with no
 * confirmation is asked about again at the next start.
 */
export async function forgetRefused(userId: string, erased: boolean): Promise<boolean> {
  inHand.add(userId);
  try {
    const noted = pending.add(userId);
    if (erased) {
      await noted;
      await clearErased(userId);
      return true;
    }
    const asked = noted.then(() => confirmedErased(userId));
    await forgetAccount(userId, { erased: false }).catch(() => undefined);
    if (!(await asked)) return false;
    await clearErased(userId);
    return true;
  } finally {
    inHand.delete(userId);
  }
}

/**
 * Asks again, once, about each refused account that never got a confirmation. Returns one now confirmed erased (and
 * cleared), so the member can be told.
 */
export async function retryPendingErasures(): Promise<string | null> {
  let gone: string | null = null;
  for (const userId of await pending.list()) {
    if (inHand.has(userId)) continue;
    const refused = await firstRun.wasRefused(userId).catch(() => null);
    if (refused === null) continue;
    // Admitted again since (the server said `home`): nothing to ask about, and nothing may be cleared.
    if (!refused) {
      await pending.remove(userId);
      continue;
    }
    if (!(await confirmedErased(userId))) continue;
    await clearErased(userId);
    gone = userId;
  }
  return gone;
}
