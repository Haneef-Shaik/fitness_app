import { firstRun } from '@/features/auth/session-actions';
import { openCache } from './cache';
import { noteRemoval } from './copy-removals';
import { CARD_KEY_PREFIX } from './gym-card-cache';
import { LINKED_KEY } from './gym-linked-cache';
import { afterStoreClosed, rewriteInTurn } from './store-closing';

// G19.cold: what a start may open from this phone before the server answers is the recent admission (first-run.ts), the saved
// profile, and the kept gym links and cards. All of it goes when the account's session ends, however it ends. Sets, check-ins and
// every other draft stay in the account's own encrypted store: a sign-out never loses unsent work.

const isCopy = (key: string) =>
  key === '__profile' || key === LINKED_KEY || key.startsWith(CARD_KEY_PREFIX);

/** `isBack` is asked once the old store has closed: an account signed in again meanwhile has a new store writing its own. */
export async function dropPhoneCopies(
  userId: string,
  isBack: () => boolean = () => false,
): Promise<void> {
  // First, and before anything is awaited: saves already under way write nothing from here on.
  noteRemoval(userId);
  // The admission goes first and alone: without it the next start asks the server before it opens anything.
  await firstRun.unconfirm(userId).catch(() => undefined);
  await afterStoreClosed(userId);
  await rewriteInTurn(userId, async () => {
    if (isBack()) return;
    const cache = await openCache(userId);
    try {
      const saved = await cache.read();
      if (!saved) return;
      const kept = Object.entries(saved.drafts).filter(([key]) => !isCopy(key));
      if (kept.length === Object.keys(saved.drafts).length) return;
      await cache.write(saved.data, saved.operations, Object.fromEntries(kept));
    } finally {
      await cache.close().catch(() => undefined);
    }
  });
}
