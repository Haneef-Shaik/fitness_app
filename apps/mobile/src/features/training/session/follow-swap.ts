import { useState } from 'react';
import type { SessionInstance } from '@fitlog/domain';

/** The exercise the logger opens on: the first still to be done, so never one that was swapped out. */
export const openingIndex = (instances: readonly SessionInstance[] | undefined): number =>
  Math.max(0, instances?.findIndex((i) => !i.skipped) ?? 0);

/**
 * Where the logger stands after exercises joined the workout on another screen (a swap on the library). It stays with the
 * exercise it was on; when that one was swapped out it moves to the substitute. Without this the member would be left on
 * the swapped-out exercise and log the substitute's sets under it. Moves and removals are placed by `indexAfter`.
 */
export function followSwap(
  before: readonly string[],
  index: number,
  after: readonly SessionInstance[],
  opening = openingIndex(after),
): number {
  if (after.every((i) => before.includes(i.id))) return index;
  // The workout arrived after the logger opened.
  if (!before.length) return opening;
  const at = after.findIndex((i) => i.id === before[index]);
  // Replaced in place (nothing had been performed): the substitute has the same position.
  if (at < 0) return Math.max(0, Math.min(index, after.length - 1));
  const next = after[at + 1];
  return after[at]!.skipped && next && !next.skipped && !before.includes(next.id) ? at + 1 : at;
}

/** Applies `followSwap` as the workout changes, during render, so no frame shows the swapped-out exercise. */
export function useFollowSwap(
  instances: readonly SessionInstance[] | undefined,
  index: number,
  setIndex: (index: number) => void,
  /** Where the logger opens a workout that arrives after it, as on a cold start. */
  opening?: () => number,
) {
  const [seen, setSeen] = useState(() => instances?.map((i) => i.id) ?? []);
  if (!instances) return;
  const ids = instances.map((i) => i.id);
  if (ids.length === seen.length && ids.every((id, at) => id === seen[at])) return;
  setSeen(ids);
  const next = followSwap(seen, index, instances, opening?.());
  if (next !== index) setIndex(next);
}
