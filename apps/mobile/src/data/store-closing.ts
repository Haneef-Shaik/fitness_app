/**
 * The member stores that are closing, by account. A refused account's cache is cleared (D17) only after its open store has
 * written what it still had and closed, or a late write would put the data back.
 */
const closing = new Map<string, Promise<unknown>>();

export function trackClose(userId: string, closed: Promise<unknown>): void {
  const settled = closed.catch(() => undefined);
  closing.set(userId, settled);
  void settled.then(() => {
    if (closing.get(userId) === settled) closing.delete(userId);
  });
}

export async function afterStoreClosed(userId: string): Promise<void> {
  await closing.get(userId);
}
