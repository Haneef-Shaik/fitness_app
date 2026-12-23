import { confirmedErased } from '@/data/erasure-signal';
import { forgetAccount } from './session-actions';

/**
 * Forgets a refused account and finds out whether it was erased (PL-11). `erased` is what the refusal itself said; when it
 * did not say, the server is asked while the account's sets are parked, and only its confirmation deletes them. The clearing
 * runs after the parking has finished, never beside it. Fails soft like the parking: the refusal is already written.
 */
export async function forgetRefused(userId: string, erased: boolean): Promise<boolean> {
  const forget = (gone: boolean) => forgetAccount(userId, { erased: gone }).catch(() => undefined);
  if (erased) {
    await forget(true);
    return true;
  }
  const asked = confirmedErased(userId);
  await forget(false);
  if (!(await asked)) return false;
  await forget(true);
  return true;
}
