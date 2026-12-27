import {
  addDays,
  effectiveStatus,
  isLiveWorkout,
  weekStart,
  type Occurrence,
  type Programme,
  type WorkoutSession,
} from '@fitlog/domain';
import { trainedIn } from '../logger/logger-model';
import { dayTitle } from '../programmes/focus';

/**
 * What became of one line of the week: `due` is today's, still to do; `extra` is a workout no planned day of this plan asked for;
 * `moved` is one done this week for a planned day of another; `free` is a day with none of them.
 */
export type WeekState =
  | 'done'
  | 'active'
  | 'due'
  | 'missed'
  | 'upcoming'
  | 'extra'
  | 'moved'
  | 'free';

export interface WeekRow {
  readonly key: string;
  readonly date: string;
  readonly state: WeekState;
  /** What it trains, in plain words, else its name; empty on a free day, or when the day has left the plan. */
  readonly title: string;
  readonly occurrenceId: string | null;
  readonly sessionId: string | null;
}

const DAYS = 7;

/** A finished workout is named by what was logged, not by all it planned. */
const titleOf = (s: WorkoutSession) => dayTitle(s.name, trainedIn(s)).title;

/** A day still held by a workout that was deleted or thrown away on this phone is open to the member, as it will be once sent. */
function asLeft(o: Occurrence, sessions: readonly WorkoutSession[]): Occurrence {
  const holder = o.sessionId === null ? undefined : sessions.find((s) => s.id === o.sessionId);
  return holder && !isLiveWorkout(holder) ? { ...o, status: 'pending', sessionId: null } : o;
}

function stateOf(o: Occurrence, today: string): WeekState {
  const status = effectiveStatus(o, today);
  if (status === 'completed') return 'done';
  if (o.sessionId !== null) return 'active';
  if (status === 'missed') return 'missed';
  return o.date === today ? 'due' : 'upcoming';
}

/**
 * A week as a checklist, Monday first: the one `today` is in unless another is asked for. Each day has its planned workouts, then
 * the others done that day. A planned day is ticked only by the workout that was started for it (PRD 6.3). Rows come from the
 * calendar, not the plan's weekdays, so a moved workout is where it was moved to and nothing reads as missed from before the plan
 * began. With no plan, the rows are the workouts done.
 */
export function planWeek(
  plan: Programme | null,
  occurrences: readonly Occurrence[],
  sessions: readonly WorkoutSession[],
  today: string,
  inWeekOf: string = today,
): WeekRow[] {
  const from = weekStart(inWeekOf);
  const dates = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const ofPlan = occurrences.filter((o) => o.programmeId === plan?.id && o.status !== 'cancelled');
  const planned = ofPlan.filter((o) => dates.includes(o.date)).map((o) => asLeft(o, sessions));
  const held = new Set(planned.map((o) => o.sessionId));
  const asked = new Set(ofPlan.map((o) => o.sessionId));
  const unplanned = sessions.filter(
    (s) => s.status === 'completed' && s.deletedAt === null && !held.has(s.id),
  );
  const plannedRow = (o: Occurrence): WeekRow => {
    const day = plan?.days.find((d) => d.id === o.dayId);
    const holder = sessions.find((s) => s.id === o.sessionId);
    return {
      key: o.id,
      date: o.date,
      state: stateOf(o, today),
      title:
        holder?.status === 'completed'
          ? titleOf(holder)
          : day
            ? dayTitle(day.name, day.exercises).title
            : '',
      occurrenceId: o.id,
      sessionId: o.sessionId,
    };
  };
  return dates.flatMap((date) => {
    const rows = [
      ...planned
        .filter((o) => o.date === date)
        .sort((a, b) => a.id.localeCompare(b.id))
        .map(plannedRow),
      ...unplanned
        .filter((s) => s.localDate === date)
        .map(
          (s): WeekRow => ({
            key: s.id,
            date,
            state: asked.has(s.id) ? 'moved' : 'extra',
            title: titleOf(s),
            occurrenceId: null,
            sessionId: s.id,
          }),
        ),
    ];
    return rows.length > 0
      ? rows
      : [
          {
            key: date,
            date,
            state: 'free' as const,
            title: '',
            occurrenceId: null,
            sessionId: null,
          },
        ];
  });
}

/** Planned workouts of the week, and how many are done. An extra workout is neither. */
export function weekTally(rows: readonly WeekRow[]): { done: number; planned: number } {
  return {
    done: rows.filter((r) => r.state === 'done').length,
    planned: rows.filter((r) => r.occurrenceId !== null).length,
  };
}

export interface WeekDay {
  readonly date: string;
  /** What the day is shown as: work still to do comes before work done, so a tick never hides a workout that is left. */
  readonly state: WeekState;
  readonly rows: readonly WeekRow[];
}

const FIRST: readonly WeekState[] = [
  'active',
  'due',
  'missed',
  'upcoming',
  'done',
  'moved',
  'extra',
  'free',
];

/** The rows by day, one mark for each. */
export function weekDays(rows: readonly WeekRow[]): WeekDay[] {
  return [...new Set(rows.map((r) => r.date))].map((date) => {
    const own = rows.filter((r) => r.date === date);
    return { date, state: FIRST.find((s) => own.some((r) => r.state === s))!, rows: own };
  });
}
