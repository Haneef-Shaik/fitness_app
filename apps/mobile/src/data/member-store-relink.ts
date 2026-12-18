import { applyRelink, relinkProblem, type RelinkPayload, type RelinkProblem } from '@fitlog/domain';
import { parseSession } from './session-parse';
import type { MemberData } from './types';

/** Why a workout may not move to a day, found on the phone before anything is saved (the server decides again). */
export class RelinkRefusedError extends Error {
  readonly reason: RelinkProblem | 'not-completed' | 'not-found';
  constructor(reason: RelinkRefusedError['reason']) {
    super(`Relink refused: ${reason}`);
    this.name = 'RelinkRefusedError';
    this.reason = reason;
  }
}

/**
 * A finished workout moved to another planned day, on the member's phone first (PRD 6.3, 20.2): the old day released as deleting the
 * workout releases it, the new day completed, the workout on that day's programme and day. Returns the command's base revision and
 * payload. The server repeats every check; the revisions sent are the ones the member saw.
 */
export function relinkLocally(
  data: MemberData,
  sessionId: string,
  occurrenceId: string,
  today: string,
): { data: MemberData; baseRevision: number; payload: RelinkPayload } {
  const current = data.sessions.find((s) => s.id === sessionId);
  if (!current) throw new RelinkRefusedError('not-found');
  if (current.status !== 'completed' || current.deletedAt)
    throw new RelinkRefusedError('not-completed');
  const target = data.occurrences.find((o) => o.id === occurrenceId);
  if (!target) throw new RelinkRefusedError('not-found');
  const problem = relinkProblem(target, current.startedAt, current.id);
  if (problem) throw new RelinkRefusedError(problem);
  const moved = parseSession({
    ...current,
    occurrenceId: target.id,
    programmeId: target.programmeId,
    dayId: target.dayId,
    revision: current.revision + 1,
    syncState: 'pending',
  });
  return {
    data: {
      ...data,
      sessions: data.sessions.map((s) => (s.id === sessionId ? moved : s)),
      occurrences: applyRelink(data.occurrences, sessionId, occurrenceId, today),
    },
    baseRevision: current.revision,
    payload: { occurrenceId, occurrenceRevision: target.revision },
  };
}
