import { localDate, timezone } from './models.ts';
import { addDays, localDateAt } from './calculations.ts';

/** Resolve a wall clock time in an IANA zone, refusing a nonexistent local date/time. */
export function instantAtLocalTime(date: string, zone: string, hour = 12, minute = 0): string {
  localDate.parse(date); timezone.parse(zone);
  if (!Number.isInteger(hour) || hour < 0 || hour > 23 || !Number.isInteger(minute) || minute < 0 || minute > 59) throw new Error('Invalid local time');
  const target = Date.parse(`${date}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00Z`);
  const formatter = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  let guess = target;
  for (let i = 0; i < 4; i++) {
    const p = Object.fromEntries(formatter.formatToParts(guess).map((v) => [v.type, v.value]));
    const rendered = Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`);
    if (rendered === target) return new Date(guess).toISOString();
    guess += target - rendered;
  }
  throw new Error('This local time does not exist. Choose another time.');
}
/** The first instant whose local date in `zone` is `date` (local dates never go backwards, so a binary search finds it). */
function firstInstantOf(date: string, zone: string): number {
  // Every zone's offset lies within ±15 hours of UTC, so the day's first instant is inside this window.
  const midnightUtc = Date.parse(`${date}T00:00:00Z`);
  let low = midnightUtc - 15 * 3_600_000;
  let high = midnightUtc + 15 * 3_600_000;
  while (high - low > 1000) {
    const middle = low + Math.floor((high - low) / 2000) * 1000;
    if (localDateAt(new Date(middle), zone) < date) low = middle; else high = middle;
  }
  return high;
}

/**
 * A local day as UTC instants, start-inclusive and next-day-exclusive (PRD 4.2). DST days are 23 or 25 hours, and a day
 * whose midnight does not exist starts at its first existing instant, and a date the zone skipped entirely is refused. SQL
 * mirrors this in private.local_day_bounds.
 */
export function localDayRange(date: string, zone: string): { start: string; end: string } {
  localDate.parse(date); timezone.parse(zone);
  const start = firstInstantOf(date, zone);
  // A date the zone skipped (Samoa jumped from 29 to 31 December 2011) has no instants; its "range" would be empty.
  if (localDateAt(new Date(start), zone) !== date) throw new Error(`The date ${date} never happened in ${zone}`);
  // The end is the first instant of the next date that exists, so the day before a skipped date keeps its full length.
  return { start: new Date(start).toISOString(), end: new Date(firstInstantOf(addDays(date, 1), zone)).toISOString() };
}

export function instantForDiaryDate(date: string, zone: string, draftTime: string): string {
  return localDateAt(draftTime, zone) === date ? draftTime : instantAtLocalTime(date, zone);
}
