import {
  isEmptyWorkout,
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

/** Two presses on Start this close together are one start, not a workout left empty and a new one. */
const SAME_START_MS = 5000;

/** Whether a start may take the place of the workout in progress: it was left empty, and this is not the press that opened it. */
export function replacedByStart(
  active: WorkoutSession,
  name: string,
  day: PlanDay | undefined,
  nowMs: number,
): boolean {
  if (!isEmptyWorkout(active)) return false;
  const age = nowMs - Date.parse(active.startedAt);
  // A day with exercises in it is never what opened an empty workout.
  const samePress =
    !day?.exercises.length && active.name === name && age >= 0 && age < SAME_START_MS;
  return !samePress;
}

const laterOf = (a: string, b: string) => (Date.parse(a) < Date.parse(b) ? b : a);

/** The workout as it stands once it is finished or discarded at `now`: no rest runs on, and an open pause ends with it. */
export function closedSession(
  session: WorkoutSession,
  status: 'completed' | 'discarded',
  now: string,
  notes: string,
) {
  // The phone's clock may have been put back since: the server takes no workout that ends before it started.
  const endedAt = laterOf(now, session.startedAt);
  return {
    ...session,
    endedAt,
    status,
    notes,
    restDeadline: null,
    revision: session.revision + 1,
    syncState: 'pending' as const,
    pauses: session.pauses.map((p) =>
      p.endedAt ? p : { ...p, endedAt: laterOf(endedAt, p.startedAt) },
    ),
  };
}
