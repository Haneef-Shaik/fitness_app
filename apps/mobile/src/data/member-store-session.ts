import {
  localDateAt,
  proposeProgression,
  type Occurrence,
  type PlanDay,
  type Programme,
  type WorkoutSession,
} from '@fitlog/domain';
import { parseSession } from './session-parse';
import type { Profile } from './types';

/** A workout that has just been started: in progress at revision 1, linked to the plan day and occurrence it was started from. */
export function newWorkoutSession(
  id: string,
  profile: Profile,
  name: string,
  now: string,
  uuid: () => string,
  day?: PlanDay,
  programme?: Programme,
  occurrence?: Occurrence,
  history: readonly WorkoutSession[] = [],
): WorkoutSession {
  return parseSession({
    id,
    ownerId: profile.id,
    name,
    programmeId: programme?.id ?? null,
    dayId: day?.id ?? null,
    occurrenceId: occurrence?.id ?? null,
    startedAt: now,
    endedAt: null,
    timezone: profile.timezone,
    localDate: localDateAt(now, profile.timezone),
    status: 'in_progress',
    revision: 1,
    instances:
      day?.exercises.map((p) => {
        // AP-3: an exercise with a rule opens with its target and reason, worked out here once from the history.
        const progression = proposeProgression(history, p, p.exercise, now);
        return {
          id: uuid(),
          exercise: p.exercise,
          prescription: p,
          skipped: false,
          ...(progression ? { progression } : {}),
        };
      }) ?? [],
    sets: [],
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'pending',
  });
}
