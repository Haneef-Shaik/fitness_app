import type { Occurrence, WorkoutSession } from './models.ts';

// A planned day is held and completed by the server when its workout arrives, and the phone learns of it only with its next copy.
// Until then the phone has a finished workout and a day that still reads as open, so Today would offer the same workout again.

export type SettleOccurrence = Pick<Occurrence, 'id' | 'status' | 'sessionId'>;
export type SettleSession = Pick<WorkoutSession, 'id' | 'occurrenceId' | 'status' | 'deletedAt'>;

/** Whether a workout still counts: neither deleted nor thrown away. */
export const isLiveWorkout = (s: Pick<WorkoutSession, 'status' | 'deletedAt'>): boolean =>
  s.deletedAt === null && s.status !== 'discarded';

/**
 * The planned days with the workouts on this phone filled in. An open day is held by the live workout that was started for it
 * (PRD 6.3: never one that merely shares the date), and completed once that workout is. Whether the workout has been sent makes no
 * difference: the day may not have come back yet. Nor does a start the server refused, which waits for the member's review: the
 * work was done, and offering the day again would ask for it twice. It only ever fills in. A day held on the server stays held until the server lets
 * it go, because starting it again would be refused, and a workout that already holds a day takes no second one. The same array
 * comes back when nothing changes.
 */
export function settleOccurrences<T extends SettleOccurrence>(
  occurrences: readonly T[],
  sessions: readonly SettleSession[],
): readonly T[] {
  const dayOf = new Map(
    occurrences.filter((o) => o.sessionId !== null).map((o) => [o.sessionId, o.id]),
  );
  const claims = new Map(
    sessions
      .filter((s) => s.occurrenceId !== null && isLiveWorkout(s))
      .filter((s) => (dayOf.get(s.id) ?? s.occurrenceId) === s.occurrenceId)
      .map((s) => [s.occurrenceId, s]),
  );
  const settled = occurrences.map((o) => settle(o, claims.get(o.id)));
  return settled.some((o, i) => o !== occurrences[i]) ? settled : occurrences;
}

function settle<T extends SettleOccurrence>(o: T, claim: SettleSession | undefined): T {
  if (!claim || o.status === 'cancelled' || o.status === 'completed') return o;
  if (o.sessionId !== null && o.sessionId !== claim.id) return o;
  const status = claim.status === 'completed' ? 'completed' : 'pending';
  return o.sessionId === claim.id && o.status === status
    ? o
    : { ...o, status, sessionId: claim.id };
}
