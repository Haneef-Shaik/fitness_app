/**
 * The member stores that are closing, by account. A refused account's cache is cleared (D17) only after its open store has
 * written what it still had and closed, or a late write would put the data back.
 */
const closing = new Map<string, Promise<unknown>>();

export function trackClose(userId: string, closed: Promise<unknown>): void {
  // Chained, not replaced: two stores of one account can be closing at once, and the wipe waits for both.
  const settled = Promise.all([closing.get(userId), closed.catch(() => undefined)]).then(
    () => undefined,
  );
  closing.set(userId, settled);
  void settled.then(() => {
    if (closing.get(userId) === settled) closing.delete(userId);
  });
}

export async function afterStoreClosed(userId: string): Promise<void> {
  await closing.get(userId);
}

/** The rewrites of each account's cache file that are still running, chained. */
const rewriting = new Map<string, Promise<unknown>>();

/**
 * One rewrite of an account's cache at a time (G19.cold): dropping the copies reads the file and writes it back, and must not
 * run across a park or an erasure, or it would write back what that had just removed.
 */
export function rewriteInTurn<T>(userId: string, rewrite: () => Promise<T>): Promise<T> {
  const run = (rewriting.get(userId) ?? Promise.resolve()).then(rewrite);
  const tail = run.catch(() => undefined);
  rewriting.set(userId, tail);
  void tail.then(() => {
    if (rewriting.get(userId) === tail) rewriting.delete(userId);
  });
  return run;
}

/** Resolves once the rewrites already queued for the account are done: a store opened now reads what they left (AP-6). */
export async function afterRewrites(userId: string): Promise<void> {
  await rewriting.get(userId);
}
