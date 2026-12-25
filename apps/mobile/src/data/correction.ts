import type { Operation, RebaseRefusal, RebaseResult, WorkoutSession } from '@fitlog/domain';
import type { MemberData } from './types';

/**
 * Raised by `store.applyAsCorrection` when the server's current version cannot take the local one as a new correction (PRD 20.3):
 * the member's only choice is Keep server. `reason` says why, for the screen's sentence (never shown as the message).
 */
export type CorrectionRefusal = RebaseRefusal | 'not-stale' | 'workout-used';
export class CorrectionRefusedError extends Error {
  readonly reason: CorrectionRefusal;
  constructor(reason: CorrectionRefusal) {
    super(`Keep server only: ${reason}`);
    this.name = 'CorrectionRefusedError';
    this.reason = reason;
  }
}

/**
 * True when the server refused the operation because its base was stale: the workout's revision or the set's own changed. Only that
 * is repaired by writing the operation again on the server's revision. A rejection (invalid values, not allowed), a reused id or a
 * second active workout would fail the same way again, so the member's only choice for those is Keep server.
 */
export const refusedForStaleBase = (operation: Pick<Operation, 'status' | 'error'>) =>
  operation.status === 'conflict' && /Workout changed|Set changed/.test(operation.error ?? '');

/**
 * True for the discard of a workout that was empty on this phone and has an exercise on the server: another device used it.
 * The member never chose to throw that work away (a start discards an empty workout by itself), so it cannot be applied.
 */
export const discardsUsedWorkout = (
  operation: Pick<Operation, 'kind' | 'payload'>,
  mine: Pick<WorkoutSession, 'instances'> | undefined,
  server: Pick<WorkoutSession, 'instances'> | null,
) =>
  operation.kind === 'session.finish' &&
  (operation.payload as { status?: unknown }).status === 'discarded' &&
  mine?.instances.length === 0 &&
  (server?.instances.length ?? 0) > 0;

type Rebased = Extract<RebaseResult, { ok: true }>;

/**
 * The local copy of the workout after its reviewed operation was written again on the server's revision: the workout's revision
 * and the set's revision move by the same distance, so the next local command is written against the revision the chain now ends on.
 * The member's own values stay as they are. Returns a new object; nothing is modified.
 */
export function shiftLocalWorkout(
  data: MemberData,
  entityId: string,
  { revisionShift, set }: Pick<Rebased, 'revisionShift' | 'set'>,
): MemberData {
  return {
    ...data,
    sessions: data.sessions.map((session) =>
      session.id !== entityId
        ? session
        : {
            ...session,
            revision: session.revision + revisionShift,
            sets: set
              ? session.sets.map((s) =>
                  s.id === set.id ? { ...s, revision: s.revision + set.revisionShift } : s,
                )
              : session.sets,
          },
    ),
  };
}
