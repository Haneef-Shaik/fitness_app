import type { Occurrence, Operation, WorkoutSession } from '@fitlog/domain';
import type { MemberData } from './types';

/** The operation and everything queued behind it (directly or through other dependants). */
export function withDependants(operations: readonly Operation[], rootId: string): Set<string> {
  const dropped = new Set([rootId]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const o of operations)
      if (!dropped.has(o.id) && o.dependencies.some((d) => dropped.has(d))) {
        dropped.add(o.id);
        grew = true;
      }
  }
  return dropped;
}

/**
 * The server's copy laid over the phone's: a workout or programme with work still waiting in the queue keeps the phone's
 * version, and a workout's running rest deadline (memory only on the server) stays as it was.
 */
export function overlayRemote(
  remote: MemberData,
  local: MemberData,
  unsynced: ReadonlySet<string>,
): MemberData {
  return {
    ...remote,
    sessions: [
      ...remote.sessions
        .filter((s) => !unsynced.has(s.id))
        .map((s) => ({
          ...s,
          restDeadline: local.sessions.find((old) => old.id === s.id)?.restDeadline ?? null,
        })),
      ...local.sessions.filter((s) => unsynced.has(s.id)),
    ],
    programmes: [
      ...remote.programmes.filter((p) => !unsynced.has(p.id)),
      ...local.programmes.filter((p) => unsynced.has(p.id)),
    ],
  };
}

/** The future pending occurrences of a programme (or one of its days) become cancelled, each on a new revision. */
export function cancelFuturePending(
  occurrences: readonly Occurrence[],
  programmeId: string,
  today: string,
  dayId?: string,
): Occurrence[] {
  return occurrences.map((o) =>
    o.programmeId === programmeId &&
    (dayId === undefined || o.dayId === dayId) &&
    o.status === 'pending' &&
    o.date >= today
      ? { ...o, status: 'cancelled' as const, revision: o.revision + 1 }
      : o,
  );
}

/** The workouts after the member keeps the server's version: the dropped commands' sets and starts are taken back out. */
export function sessionsAfterDiscard(
  sessions: readonly WorkoutSession[],
  gone: readonly Operation[],
  entityId: string,
): WorkoutSession[] {
  const droppedSets = new Set(gone.filter((o) => o.kind === 'set.commit').map((o) => o.id));
  const startsHere = gone.some((o) => o.kind === 'session.create');
  return sessions
    .filter((s) => !(startsHere && s.id === entityId))
    .map((s) =>
      s.id === entityId
        ? {
            ...s,
            sets: s.sets.filter((set) => !droppedSets.has(set.mutationId)),
            // Back to the revision the first dropped command was written against, so the next one is not stale.
            revision: Math.min(
              s.revision,
              ...gone.filter((o) => o.entityId === s.id).map((o) => o.baseRevision),
            ),
          }
        : s,
    );
}
