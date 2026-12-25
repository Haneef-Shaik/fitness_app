import { isEmptyWorkout, offerFor, type Occurrence, type WorkoutSession } from '@fitlog/domain';

export type Offered = Occurrence & { offer: 'today' | 'missed' };

/**
 * The occurrences a workout of this plan day, started `at`, may count toward (PRD 6.3, AC38): today's and missed ones,
 * newest first, from seven calendar days back; never one a workout holds, a cancelled one or one in the future. The
 * rule is the domain's `offerFor`; this only narrows it to the plan day, because the store links a session to an
 * occurrence of the programme and day it starts from.
 */
export function startOffers(
  occurrences: readonly Occurrence[],
  programmeId: string,
  dayId: string,
  at: string,
): Offered[] {
  return offerFor(
    occurrences.filter((o) => o.programmeId === programmeId && o.dayId === dayId),
    at,
  );
}

/** Starting from an exact occurrence preselects it; every other start counts toward nothing until the member picks one. */
export const defaultChoice = (occurrenceId: string | null): string => occurrenceId ?? 'unscheduled';

/** The workout in progress, if any: there is at most one (PRD 7.1). A deleted one is not it, nor one left with nothing in it. */
export function activeWorkout(sessions: readonly WorkoutSession[]): WorkoutSession | null {
  return (
    sessions.find((s) => s.status === 'in_progress' && !s.deletedAt && !isEmptyWorkout(s)) ?? null
  );
}
