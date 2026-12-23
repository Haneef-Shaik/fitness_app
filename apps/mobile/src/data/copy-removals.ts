// G19.cold: what has been removed from the phone's copies since the app started. A save for an answer that was asked for before a
// removal (a read in flight when the member signed out or left a gym) checks this and writes nothing, so it cannot put back what
// was removed. A save already in the store's write queue needs no check: the removal is queued behind it and runs after.

let count = 0;
/** The count at the last removal of an account's copies, or of one gym's. */
const removedAt = new Map<string, number>();
const keyOf = (userId: string, gymId?: string) =>
  gymId === undefined ? userId : `${userId}:${gymId.toLowerCase()}`;

/** Taken when a read is sent; handed to the save of its answer. */
export function removalMark(): number {
  return count;
}

export function noteRemoval(userId: string, gymId?: string): void {
  count += 1;
  removedAt.set(keyOf(userId, gymId), count);
}

/** Whether the account's copies (or, with `gymId`, that gym's) were removed after `mark` was taken. */
export function removedSince(mark: number, userId: string, gymId?: string): boolean {
  const last = (key: string) => (removedAt.get(key) ?? 0) > mark;
  return last(userId) || (gymId !== undefined && last(keyOf(userId, gymId)));
}
