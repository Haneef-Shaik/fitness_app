// G19.cold: what has been removed from the phone's copies since the app started. A save for an answer that was asked for before a
// removal (a read in flight when the member signed out or left a gym) checks this and writes nothing, so it cannot put back what
// was removed. A save already in the store's write queue needs no check: the removal is queued behind it and runs after.

let count = 0;
/** The count at the last removal: of everything an account keeps (its session ended), or of one part of it. */
const removedAt = new Map<string, number>();
const keyOf = (userId: string, part?: string) =>
  part === undefined ? userId : `${userId}:${part.toLowerCase()}`;

/** Taken when a read is sent; handed to the save of its answer. */
export function removalMark(): number {
  return count;
}

/** Without `part`, the session ended or was refused. A part is `links`, `cards` or one gym's id. */
export function noteRemoval(userId: string, part?: string): void {
  count += 1;
  removedAt.set(keyOf(userId, part), count);
}

/** Whether everything, or one of `parts`, was removed after `mark` was taken. */
export function removedSince(mark: number, userId: string, ...parts: string[]): boolean {
  const last = (key: string) => (removedAt.get(key) ?? 0) > mark;
  return last(userId) || parts.some((part) => last(keyOf(userId, part)));
}
