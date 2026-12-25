import {
  addDays,
  instantAtLocalTime,
  localDateAt,
  sessionSummary,
  timeCorrectionProblem,
  type Occurrence,
  type WorkoutSession,
} from '@fitlog/domain';
import { formatDate, formatTime, t, tf } from '@/lib/i18n';

/** The change of a finished workout's times as the member types it: a day, and two clock times on the workout's own clock. */
export interface TimesDraft {
  /** The local day it started, YYYY-MM-DD. */
  date: string;
  start: string;
  end: string;
}
export interface Times {
  startedAt: string;
  endedAt: string;
}

const CLOCK = /^(\d{1,2})[:.](\d{2})\s*(am|pm)?$/i;

/** "18:30", "6.30 pm" or "6:30PM" as hours and minutes; null for anything that is not a time. */
export function parseClock(text: string): { hour: number; minute: number } | null {
  const match = CLOCK.exec(text.trim());
  if (!match) return null;
  const typed = Number(match[1]);
  const minute = Number(match[2]);
  const half = match[3]?.toLowerCase();
  if (minute > 59 || (half ? typed < 1 || typed > 12 : typed > 23)) return null;
  return { hour: half ? (typed % 12) + (half === 'pm' ? 12 : 0) : typed, minute };
}

const clockAt = (iso: string, timeZone: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso));

export const timesOf = (workout: WorkoutSession): TimesDraft => ({
  date: localDateAt(new Date(workout.startedAt), workout.timezone),
  start: clockAt(workout.startedAt, workout.timezone),
  end: clockAt(workout.endedAt ?? workout.startedAt, workout.timezone),
});

/** The form shows whole minutes, so a time left as it was keeps the seconds it was stored with. */
const keepSeconds = (read: string, stored: string | null) =>
  stored && Math.floor(Date.parse(stored) / 60_000) === Date.parse(read) / 60_000 ? stored : read;

/**
 * How long a workout may be for an end typed earlier than its start to mean the next day. A longer one is far more likely
 * "7:15" typed for 7:15 pm, which is always more than twelve hours off.
 */
const OVERNIGHT_MAX_MS = 12 * 3_600_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/**
 * The two instants the draft names. An end left as it was stays as many days after the start as it was; one typed earlier
 * than the start is the next day when that makes a workout of a believable length. `order`: the end is not after the start.
 * `skipped`: the clocks go forward over that time on that day. Null while a time cannot be read.
 */
export function readTimes(
  draft: TimesDraft,
  workout: WorkoutSession,
): Times | 'order' | 'skipped' | null {
  const start = parseClock(draft.start);
  const end = parseClock(draft.end);
  if (!start || !end) return null;
  const at = (date: string, clock: { hour: number; minute: number }, stored: string | null) => {
    try {
      const read = instantAtLocalTime(date, workout.timezone, clock.hour, clock.minute);
      return keepSeconds(read, stored);
    } catch {
      return null;
    }
  };
  const startedAt = at(draft.date, start, workout.startedAt);
  if (!startedAt) return 'skipped';
  const length = (endedAt: string) => Date.parse(endedAt) - Date.parse(startedAt);
  const was = timesOf(workout);
  const wasEnd = localDateAt(new Date(workout.endedAt ?? workout.startedAt), workout.timezone);
  if (draft.end === was.end) {
    const kept = at(addDays(draft.date, daysBetween(was.date, wasEnd)), end, workout.endedAt);
    // Not when moving the start past midnight would turn a short night into a whole extra day.
    const longest = Math.max(
      OVERNIGHT_MAX_MS,
      Date.parse(workout.endedAt ?? workout.startedAt) - Date.parse(workout.startedAt),
    );
    if (kept && length(kept) > 0 && length(kept) <= longest) return { startedAt, endedAt: kept };
  }
  const sameDay = at(draft.date, end, workout.endedAt);
  if (sameDay && length(sameDay) > 0) return { startedAt, endedAt: sameDay };
  const nextDay = at(addDays(draft.date, 1), end, workout.endedAt);
  if (nextDay && length(nextDay) <= OVERNIGHT_MAX_MS) return { startedAt, endedAt: nextDay };
  return sameDay && nextDay ? 'order' : 'skipped';
}

/** The length the workout will show, in whole minutes: its pauses do not count. */
export const timesMinutes = (workout: WorkoutSession, times: Times): number =>
  Math.round(sessionSummary({ ...workout, ...times }).durationSeconds / 60);

/** Why the times cannot be saved, in words, or null. The domain decides; this only says it. */
export function timesProblem(
  workout: WorkoutSession,
  times: Times,
  now: string,
  occurrence: Occurrence | null,
): string | null {
  if (!timeCorrectionProblem(workout, times, now, occurrence)) return null;
  if (Date.parse(times.endedAt) > Date.parse(now)) return t('trainTimeFuture');
  const paused = workout.pauses.find(
    (p) =>
      Date.parse(p.startedAt) < Date.parse(times.startedAt) ||
      p.endedAt === null ||
      Date.parse(p.endedAt) > Date.parse(times.endedAt),
  );
  if (paused?.endedAt)
    return tf('trainTimePaused', {
      start: formatTime(paused.startedAt, workout.timezone),
      end: formatTime(paused.endedAt, workout.timezone),
    });
  return occurrence
    ? tf('trainTimePlanned', { date: formatDate(occurrence.date) })
    : t('trainTimeBad');
}
