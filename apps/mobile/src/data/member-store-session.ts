import {
  localDateAt,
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
      day?.exercises.map((p) => ({
        id: uuid(),
        exercise: p.exercise,
        prescription: p,
        skipped: false,
      })) ?? [],
    sets: [],
    notes: '',
    pauses: [],
    restDeadline: null,
    deletedAt: null,
    syncState: 'pending',
  });
}
