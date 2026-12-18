import {
  completedLate,
  relinkPreview,
  relinkProblem,
  relinkReasonOf,
  type Occurrence,
  type Operation,
  type RelinkPreview,
  type RelinkReason,
  type WorkoutSession,
} from '@fitlog/domain';
import type { MemberData } from '@/data/types';
import { formatDate, t, tf } from '@/lib/i18n';
import type { CopyKey } from '@/lib/i18n';

/** One planned day the workout may move to, with what the move does to the weeks around it. */
export interface RelinkChoice {
  occurrence: Occurrence;
  dayName: string;
  preview: RelinkPreview;
}

/** The name of the plan day an occurrence is of; a day removed from the programme still reads as itself when it can, else as removed. */
export function dayNameOf(data: MemberData, occurrence: Occurrence): string {
  const programme = data.programmes.find((p) => p.id === occurrence.programmeId);
  return programme?.days.find((d) => d.id === occurrence.dayId)?.name ?? t('relinkRemovedDay');
}

/**
 * The planned days a finished workout may move to, newest first, each with its preview: free, not cancelled and within the seven-day
 * window of the workout's own date (the same rule the server applies). Days that already have a workout are counted, not offered.
 */
export function relinkChoices(
  data: MemberData,
  workout: WorkoutSession,
  today: string,
): { choices: RelinkChoice[]; heldCount: number } {
  const free: Occurrence[] = [];
  let heldCount = 0;
  for (const o of data.occurrences) {
    const problem = relinkProblem(o, workout.startedAt, workout.id);
    if (problem === null) free.push(o);
    else if (problem === 'occupied') heldCount += 1;
  }
  const choices = free
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
    .map((occurrence) => ({
      occurrence,
      dayName: dayNameOf(data, occurrence),
      preview: relinkPreview(data.occurrences, workout.id, occurrence.id, today),
    }));
  return { choices, heldCount };
}

/** The workout's move that has not finished: the newest session.relink still pending, or waiting for the member's review. */
export function openRelink(operations: readonly Operation[], workoutId: string): Operation | null {
  return (
    operations
      .filter(
        (o) => o.kind === 'session.relink' && o.entityId === workoutId && o.status !== 'synced',
      )
      .at(-1) ?? null
  );
}

/** The day a queued move names. */
export function relinkTarget(data: MemberData, operation: Operation): Occurrence | null {
  const id = (operation.payload as { occurrenceId?: unknown }).occurrenceId;
  return typeof id === 'string' ? (data.occurrences.find((o) => o.id === id) ?? null) : null;
}

/** "{pct}% ({done} of {due} days)" or "nothing due yet". */
export function adherenceText(value: { completed: number; due: number; percent: number } | null) {
  return value === null
    ? t('relinkAdherenceNone')
    : tf('relinkAdherence', {
        percent: String(Math.round(value.percent)),
        done: String(value.completed),
        due: String(value.due),
      });
}

/** One line per affected week: the week and its adherence before and after the move. */
export function weekLines(preview: RelinkPreview): string[] {
  const weeks = [preview.from, preview.to].filter((w) => w !== null);
  const seen = new Set<string>();
  return weeks
    .filter((w) => (seen.has(w.week.from) ? false : Boolean(seen.add(w.week.from))))
    .map((w) =>
      tf('relinkWeekLine', {
        from: formatDate(w.week.from, 'dayMonth'),
        to: formatDate(w.week.to, 'dayMonth'),
        before: adherenceText(w.before),
        after: adherenceText(w.after),
      }),
    );
}

/** The sentences about the two days: the old one released, the new one counted (late when the workout is on a later date). */
export function dayChangeLines(
  data: MemberData,
  workout: WorkoutSession,
  choice: RelinkChoice,
  today: string,
): string[] {
  const lines: string[] = [];
  const current = data.occurrences.find((o) => o.sessionId === workout.id);
  if (current) {
    const goesPending = current.date >= today;
    lines.push(
      tf(goesPending ? 'relinkOldPending' : 'relinkOldMissed', {
        day: dayNameOf(data, current),
        date: formatDate(current.date, 'weekdayDayMonth'),
      }),
    );
  }
  const late = completedLate({ ...choice.occurrence, status: 'completed' }, workout.localDate);
  lines.push(
    tf(late ? 'relinkNewDoneLate' : 'relinkNewDone', {
      day: choice.dayName,
      date: formatDate(choice.occurrence.date, 'weekdayDayMonth'),
    }),
  );
  return lines;
}

/** The words for why the server refused a move; every reason has its own. */
export const REJECTED_COPY: Record<RelinkReason, CopyKey> = {
  occupied: 'relinkConflictBody',
  changed: 'relinkChangedBody',
  cancelled: 'relinkRejectedCancelled',
  'outside-window': 'relinkRejectedWindow',
  same: 'relinkRejectedSame',
  'not-completed': 'relinkRejectedNotCompleted',
  'not-found': 'relinkRejectedGone',
  unknown: 'relinkRejectedUnknown',
};
export const reasonOf = (operation: Operation) => relinkReasonOf(operation.error);
