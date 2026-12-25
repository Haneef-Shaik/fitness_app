import {
  addDays,
  instantAtLocalTime,
  localDateAt,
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

/** The two instants the draft names. The end is the first such time after the start, so it may be past midnight. */
export function readTimes(draft: TimesDraft, workout: WorkoutSession): Times | null {
  const start = parseClock(draft.start);
  const end = parseClock(draft.end);
  if (!start || !end) return null;
  const at = (date: string, clock: { hour: number; minute: number }, stored: string | null) =>
    keepSeconds(instantAtLocalTime(date, workout.timezone, clock.hour, clock.minute), stored);
  try {
    const startedAt = at(draft.date, start, workout.startedAt);
    const sameDay = at(draft.date, end, workout.endedAt);
    return {
      startedAt,
      endedAt:
        Date.parse(sameDay) > Date.parse(startedAt)
          ? sameDay
          : at(addDays(draft.date, 1), end, workout.endedAt),
    };
  } catch {
    // A clock time the zone skips that day (daylight saving).
    return null;
  }
}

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
