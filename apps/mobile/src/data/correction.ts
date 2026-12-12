import type { RebaseRefusal, RebaseResult } from '@fitlog/domain';
import type { MemberData } from './types';

/**
 * Raised by `store.applyAsCorrection` when the server's current version cannot take the local one as a new correction (PRD 20.3):
 * the member's only choice is Keep server. `reason` says why, for the screen's sentence (never shown as the message).
 */
export class CorrectionRefusedError extends Error {
  readonly reason: RebaseRefusal;
  constructor(reason: RebaseRefusal) {
    super(`Keep server only: ${reason}`);
    this.name = 'CorrectionRefusedError';
    this.reason = reason;
  }
}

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
