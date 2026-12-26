import {
  addDays,
  effectiveStatus,
  isArchivedDay,
  weekStart,
  type Occurrence,
  type PlanDay,
  type Programme,
} from '@fitlog/domain';
import { t } from '@/lib/i18n';

// The plan a member is on, whether its days are on their calendar, and what comes next. One place for Today, Train, the plan
// page and the schedule, so they never disagree. Nothing here changes a record.

/** The plan in use, if any (PRD 6.2: one current plan). */
export const currentPlan = (programmes: readonly Programme[]): Programme | null =>
  programmes.find((p) => p.current && !p.archived) ?? null;

/** A day still open to be done on `from` or later. */
const isAhead = (o: Occurrence, from: string) =>
  o.date >= from && o.sessionId === null && effectiveStatus(o, from) === 'pending';

/**
 * The plan the member is following: the one in use, else the one whose workout comes next on their calendar. A plan could be
 * scheduled without being marked in use, and that member still trains by it.
 */
export function followedPlan(
  programmes: readonly Programme[],
  occurrences: readonly Occurrence[],
  from: string,
): Programme | null {
  const current = currentPlan(programmes);
  if (current) return current;
  const live = new Map(programmes.filter((p) => !p.archived).map((p) => [p.id, p]));
  const first = occurrences
    .filter((o) => live.has(o.programmeId) && isAhead(o, from))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))[0];
  return first ? live.get(first.programmeId)! : null;
}

export type PlanCalendar = 'scheduled' | 'unscheduled' | 'needs_days' | 'needs_exercises';

/** Whether a plan has a day ahead on the calendar and, if not, what it needs first. */
export function planCalendar(
  programme: Programme,
  occurrences: readonly Occurrence[],
  today: string,
): PlanCalendar {
  const filled = programme.days.filter((d) => !isArchivedDay(d) && d.exercises.length > 0);
  if (filled.length === 0) return 'needs_exercises';
  if (!filled.some((d) => d.weekdays.length > 0)) return 'needs_days';
  return occurrences.some(
    (o) => o.programmeId === programme.id && o.status !== 'cancelled' && o.date >= today,
  )
    ? 'scheduled'
    : 'unscheduled';
}

export interface NextPlanned {
  occurrence: Occurrence;
  programme: Programme;
  day: PlanDay;
}

/** The earliest open day of the plan being followed, on `from` or later. */
export function nextPlanned(
  programmes: readonly Programme[],
  occurrences: readonly Occurrence[],
  from: string,
): NextPlanned | null {
  const programme = followedPlan(programmes, occurrences, from);
  if (!programme) return null;
  const days = new Map(programme.days.filter((d) => !isArchivedDay(d)).map((d) => [d.id, d]));
  const open = occurrences
    .filter((o) => o.programmeId === programme.id && isAhead(o, from) && days.has(o.dayId))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))[0];
  return open ? { occurrence: open, programme, day: days.get(open.dayId)! } : null;
}

/** What Today may offer: the plan in use only, so a plan the member moved on from is not the first thing they see. */
export function plannedForToday(
  programmes: readonly Programme[],
  occurrences: readonly Occurrence[],
): readonly Occurrence[] {
  const programme = currentPlan(programmes);
  return programme ? occurrences.filter((o) => o.programmeId === programme.id) : occurrences;
}

/** Plans not in use that still have open days ahead: they stay on the calendar until they are archived. */
export function leftoverPlans(
  programmes: readonly Programme[],
  occurrences: readonly Occurrence[],
  today: string,
): Programme[] {
  const ahead = new Set(
    occurrences
      .filter((o) => o.date >= today && o.status === 'pending' && o.sessionId === null)
      .map((o) => o.programmeId),
  );
  return programmes.filter((p) => !p.current && !p.archived && ahead.has(p.id));
}

export interface PlannedWeek {
  /** The Monday the week starts on. */
  readonly start: string;
  readonly when: 'this' | 'next' | 'later';
  readonly rows: readonly Occurrence[];
}

/** Planned days, already in date order, as Monday-first weeks counted from the one `today` is in. */
export function plannedWeeks(rows: readonly Occurrence[], today: string): PlannedWeek[] {
  const current = weekStart(today);
  const starts = [...new Set(rows.map((o) => weekStart(o.date)))];
  return starts.map((start) => ({
    start,
    when: start === current ? 'this' : start === addDays(current, 7) ? 'next' : 'later',
    rows: rows.filter((o) => weekStart(o.date) === start),
  }));
}

const PARTS = [
  { from: 4, to: 12, key: 'workoutMorning' },
  { from: 12, to: 17, key: 'workoutAfternoon' },
  { from: 17, to: 21, key: 'workoutEvening' },
] as const;

/** The name of a workout started without a plan: the time of day it began, in the member's own zone. */
export function scratchName(at: Date, timezone: string): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      hourCycle: 'h23',
      timeZone: timezone,
    }).format(at),
  );
  const part = PARTS.find((p) => hour >= p.from && hour < p.to);
  return t(part ? part.key : 'workoutNight');
}
